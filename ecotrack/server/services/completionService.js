import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import Collector from '../models/Collector.js';
import { env } from '../config/env.js';
import { httpError } from '../utils/helpers.js';
import { parseCapture } from '../utils/capture.js';
import { haversineMeters } from '../utils/geo.js';
import { storeImage } from './storage.js';
import { evaluateCapture, consumeToken, BLOCKING_FLAGS } from './captureService.js';
import { transitionIncident, syncReports, bumpPriority, computePriorityScore } from './workflow.js';
import { notifyUser, notifyAdmins } from '../utils/notify.js';
import { emitTo, emitIncidentUpdate, emitQueueUpdate } from './socket.js';

export async function complete({ collector, reportId, incidentId, file, body = {}, now = new Date() }) {
  let report = null;
  let inc = null;

  if (incidentId) {
    inc = await Incident.findById(incidentId);
    if (!inc) throw httpError(404, 'Incident not found');
    report = inc.reports?.[0] ? await WasteReport.findById(inc.reports[0]) : null;
  } else {
    report = await WasteReport.findById(reportId);
    if (!report) throw httpError(404, 'Task not found');
    if (report.incident) inc = await Incident.findById(report.incident);
  }

  if (!inc) {
    if (!report || String(report.assignedCollector) !== String(collector.id)) {
      throw httpError(403, 'Task is not assigned to you');
    }
    if (report.taskStatus !== 'In Progress') throw httpError(400, 'Start the collection before uploading proof');
    if (!file) throw httpError(400, 'A proof photo is required');
    const parsed = parseCapture(body);
    const { flags } = await evaluateCapture({ userId: collector.id, role: 'collector', capture: parsed, sha256: file.sha256, now });
    parsed.flags = flags;
    parsed.verified = parsed.verified && !flags.some((f) => BLOCKING_FLAGS.has(f));
    const photo = { ...(await storeImage(file, 'completion')), sha256: file.sha256, ...file.meta };
    report.completion = { photo, capture: parsed, notes: body.notes, completedAt: now, by: collector.id };
    report.status = 'Completed';
    report.taskStatus = 'Completed';
    report.statusHistory.push({ status: 'Completed', note: 'Proof uploaded', by: collector.id });
    await report.save();
    await Collector.findOneAndUpdate({ user: collector.id }, { $inc: { completedCount: 1 } });
    return { incident: null, task: report, replayed: false };
  }

  if (String(inc.assignedCollector) !== String(collector.id)) {
    throw httpError(403, 'Task is not assigned to you');
  }

  if (body.clientRequestId && inc.completion?.clientRequestId === body.clientRequestId) {
    return { incident: inc, task: report || (await WasteReport.findById(inc.reports?.[0])), replayed: true };
  }

  if (inc.status !== 'In Progress') {
    if (['Pending Verification', 'Completed'].includes(inc.status)) {
      throw httpError(409, 'Task has already been completed', 'ALREADY_COMPLETED');
    }
    throw httpError(400, 'Start the collection before uploading proof', 'INVALID_TRANSITION');
  }
  if (inc.taskStatus !== 'In Progress') {
    throw httpError(400, 'Start the collection before uploading proof', 'INVALID_TRANSITION');
  }

  if (!file) throw httpError(400, 'A proof photo is required');
  const parsed = parseCapture(body);
  if (!inc.geoMissing && parsed.source !== 'live-camera') {
    throw httpError(400, 'Live camera capture is required');
  }

  let geofence;
  if (inc.geoMissing || !inc.geo?.coordinates?.length) {
    geofence = { checked: false, passed: true, reason: 'incident-has-no-gps' };
  } else {
    if (parsed.lat === null || parsed.lng === null) {
      throw httpError(422, 'GPS location is required to complete this task', 'GEOFENCE_NO_GPS');
    }
    if (parsed.accuracy !== null && parsed.accuracy > env.GEOFENCE_MAX_ACCURACY_M) {
      throw httpError(422, 'GPS accuracy is too low', 'GPS_ACCURACY_LOW', {
        accuracy: parsed.accuracy,
        maxAccuracy: env.GEOFENCE_MAX_ACCURACY_M,
      });
    }
    const d = haversineMeters({ lat: parsed.lat, lng: parsed.lng }, inc.geo);
    const radius = env.COMPLETION_GEOFENCE_METERS + Math.min(parsed.accuracy || 0, env.GEOFENCE_ACCURACY_BONUS_M);
    if (d > radius) {
      throw httpError(422, `Too far from incident (${Math.round(d)}m > ${Math.round(radius)}m)`, 'GEOFENCE_FAILED', {
        distanceM: Math.round(d),
        radiusM: Math.round(radius),
      });
    }
    geofence = { checked: true, passed: true, distanceM: Math.round(d), radiusM: Math.round(radius) };
  }

  const offlineQueued = body.offlineQueued === 'true';
  const tokRes = await consumeToken({
    raw: body.captureToken,
    userId: collector.id,
    purpose: 'completion',
    targetId: report?._id || inc.reports?.[0],
    capturedAt: parsed.capturedAt,
    offlineQueued,
    now,
  });
  const { flags } = await evaluateCapture({ userId: collector.id, role: 'collector', capture: parsed, sha256: file.sha256, now, offlineQueued });
  if (!geofence.checked) flags.push('geofence-skipped');
  parsed.flags = [...new Set([...flags, ...tokRes.flags])];
  parsed.trust = tokRes.trust;
  if (tokRes.tokenId) parsed.tokenId = tokRes.tokenId;
  parsed.verified = parsed.verified && !parsed.flags.some((f) => BLOCKING_FLAGS.has(f)) && tokRes.attested;

  const photo = { ...(await storeImage(file, 'completion')), sha256: file.sha256, ...file.meta };
  const dueAt = new Date(now.getTime() + env.VERIFY_WINDOW_HOURS * 3600000);
  const completionObj = {
    photo,
    capture: parsed,
    notes: body.notes,
    completedAt: now,
    by: collector.id,
    clientRequestId: body.clientRequestId || undefined,
    geofence,
  };
  const note = parsed.verified
    ? 'Proof uploaded (live camera + GPS, within geofence)'
    : 'Proof uploaded (unverified capture, within geofence)';

  const updatedInc = await transitionIncident(inc._id, {
    from: ['In Progress'],
    extraFilter: { assignedCollector: collector.id },
    to: 'Pending Verification',
    set: {
      taskStatus: 'Completed',
      completion: completionObj,
      'verification.dueAt': dueAt,
      'sla.resolvedAt': now,
    },
    note,
    by: collector.id,
  });

  await syncReports(updatedInc._id, {
    fromStatuses: ['In Progress'],
    to: 'Pending Verification',
    set: {
      taskStatus: 'Completed',
      completion: completionObj,
      'verification.dueAt': dueAt,
    },
    note,
    by: collector.id,
  });

  const reps = await WasteReport.find({ incident: updatedInc._id, status: 'Pending Verification' }).select('citizen complaintId').lean();
  const notified = new Set();
  for (const rep of reps) {
    const cid = String(rep.citizen);
    if (notified.has(cid)) continue;
    notified.add(cid);
    await notifyUser(cid, {
      type: 'verification_requested',
      title: 'Please verify collection',
      message: `${rep.complaintId} was collected. Confirm or reopen within ${env.VERIFY_WINDOW_HOURS} h`,
      link: `/citizen/complaints/${rep._id}`,
    });
  }
  await notifyAdmins({
    type: 'collection_completed',
    title: 'Collection completed',
    message: `${updatedInc.code} finished by ${collector.name} (pending verification)`,
    link: '/admin/incidents',
  });
  if (report) emitTo('role:admin', 'report:update', { id: report.id });
  emitIncidentUpdate(updatedInc);

  const task = reportId ? await WasteReport.findById(reportId) : await WasteReport.findById(updatedInc.reports?.[0]);
  return { incident: updatedInc, task, replayed: false };
}

export async function finalize(incidentId, resolution = 'confirmed', now = new Date()) {
  const updatedInc = await transitionIncident(incidentId, {
    from: ['Pending Verification'],
    to: 'Completed',
    set: {
      'verification.resolution': resolution,
      'verification.resolvedAt': now,
    },
    note: `Verification ${resolution}`,
  });

  await syncReports(updatedInc._id, {
    fromStatuses: ['Pending Verification'],
    to: 'Completed',
    set: {
      'verification.resolution': resolution,
      'verification.resolvedAt': now,
    },
    note: `Verification ${resolution}`,
  });

  if (updatedInc.assignedCollector) {
    await Collector.updateOne({ user: updatedInc.assignedCollector }, { $inc: { completedCount: 1 } });
    await notifyUser(updatedInc.assignedCollector, {
      type: 'collection_completed',
      title: 'Collection verified',
      message: `${updatedInc.code} was finalized (${resolution})`,
      link: '/collector',
    });
  }

  const reps = await WasteReport.find({ incident: updatedInc._id, status: 'Completed' }).select('citizen complaintId').lean();
  const notified = new Set();
  for (const rep of reps) {
    const cid = String(rep.citizen);
    if (notified.has(cid)) continue;
    notified.add(cid);
    await notifyUser(cid, {
      type: 'collection_completed',
      title: 'Collection completed',
      message: `${rep.complaintId} is now marked Completed`,
      link: `/citizen/complaints/${rep._id}`,
    });
  }

  return updatedInc;
}

export async function verifyReport({ reportId, citizenId, action, reason, file, now = new Date() }) {
  if (!['confirm', 'reopen'].includes(action)) {
    throw httpError(422, 'action must be confirm or reopen');
  }
  if (action === 'reopen') {
    const trimmed = typeof reason === 'string' ? reason.trim() : '';
    if (trimmed.length < 10 || trimmed.length > 500) {
      throw httpError(422, 'Reopen reason must be between 10 and 500 characters');
    }
  }

  const r = await WasteReport.findById(reportId);
  if (!r) throw httpError(404, 'Complaint not found');
  if (String(r.citizen) !== String(citizenId)) {
    throw httpError(403, 'You do not have access to this complaint');
  }
  if (r.status !== 'Pending Verification') {
    throw httpError(409, 'Report is not pending verification', 'NOT_PENDING_VERIFICATION');
  }

  const inc = await Incident.findById(r.incident);
  if (!inc) throw httpError(404, 'Incident not found');
  if (inc.status !== 'Pending Verification') {
    throw httpError(409, 'Incident is not pending verification', 'NOT_PENDING_VERIFICATION');
  }
  if (!inc.reporters.some((id) => String(id) === String(citizenId))) {
    throw httpError(403, 'You are not a reporter of this incident');
  }
  if (inc.verification?.dueAt && now > new Date(inc.verification.dueAt)) {
    throw httpError(409, 'Verification window has closed', 'VERIFICATION_WINDOW_CLOSED');
  }

  if (action === 'confirm') {
    const upd = await Incident.findOneAndUpdate(
      { _id: inc._id, status: 'Pending Verification' },
      { $addToSet: { 'verification.confirmedBy': citizenId } },
      { new: true },
    );
    if (!upd) throw httpError(409, 'Incident is not pending verification', 'NOT_PENDING_VERIFICATION');
    const confirmedSet = new Set((upd.verification?.confirmedBy || []).map(String));
    const allConfirmed = (upd.reporters || []).every((repId) => confirmedSet.has(String(repId)));
    if (allConfirmed) {
      await finalize(upd._id, 'confirmed', now);
    }
    return WasteReport.findById(r._id);
  }

  // Reopen
  const trimmedReason = reason.trim();
  const reopenPhoto = file ? { ...(await storeImage(file, 'reopen')), sha256: file.sha256, ...file.meta } : undefined;
  const oldCompletion = inc.completion
    ? {
        ...(typeof inc.completion.toObject === 'function' ? inc.completion.toObject() : inc.completion),
        reopenedAt: now,
        reopenReason: trimmedReason,
      }
    : undefined;

  const nextPriority = bumpPriority(inc.priority);
  const nextDueAt = new Date(now.getTime() + env.SLA_REOPEN_HOURS * 3600000);
  const prevCollector = inc.assignedCollector;
  const nextReopenCount = (inc.reopenCount || 0) + 1;

  const updatedInc = await transitionIncident(inc._id, {
    from: ['Pending Verification'],
    extraFilter: { 'verification.dueAt': { $gte: now } },
    to: 'Reopened',
    set: {
      priority: nextPriority,
      assignedCollector: null,
      'verification.resolution': 'reopened',
      'verification.resolvedAt': now,
      'verification.reopenReason': trimmedReason,
      'verification.reopenedBy': citizenId,
      ...(reopenPhoto ? { 'verification.reopenPhoto': reopenPhoto } : {}),
      'sla.startAt': now,
      'sla.dueAt': nextDueAt,
      'sla.escalationLevel': 0,
      needsAdminReview: nextReopenCount > env.MAX_REOPENS,
    },
    unset: { taskStatus: '', completion: '', 'sla.resolvedAt': '', 'sla.breachedAt': '' },
    inc: { reopenCount: 1, 'sla.cycle': 1 },
    push: oldCompletion ? { completionHistory: oldCompletion } : {},
    note: `Reopened by citizen: ${trimmedReason}`,
    by: citizenId,
  });

  await Incident.updateOne(
    { _id: updatedInc._id },
    { $set: { priorityScore: computePriorityScore(updatedInc, now) } },
  );

  const reportUpdate = {
    $set: {
      status: 'Reopened',
      priority: nextPriority,
      assignedCollector: null,
      'verification.resolution': 'reopened',
      'verification.resolvedAt': now,
    },
    $unset: { taskStatus: '', completion: '' },
    $inc: { reopenCount: 1 },
    $push: {
      statusHistory: { status: 'Reopened', note: `Reopened by citizen: ${trimmedReason}`, by: citizenId, at: now },
      ...(oldCompletion ? { completionHistory: oldCompletion } : {}),
    },
  };
  await WasteReport.updateMany({ incident: updatedInc._id, status: 'Pending Verification' }, reportUpdate);

  await notifyAdmins({
    type: 'incident_reopened',
    title: `Incident ${updatedInc.code} reopened`,
    message: `Citizen reopened: ${trimmedReason}`,
    link: '/admin/incidents',
  });
  if (prevCollector) {
    emitQueueUpdate(prevCollector, 'unassigned', updatedInc._id);
    await notifyUser(prevCollector, {
      type: 'incident_reopened',
      title: `Incident ${updatedInc.code} reopened`,
      message: `Citizen reopened: ${trimmedReason}`,
      link: '/collector',
    });
  }

  return WasteReport.findById(r._id);
}
