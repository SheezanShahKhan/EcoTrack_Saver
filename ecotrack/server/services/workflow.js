import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { httpError } from '../utils/helpers.js';
import { notifyUser, notifyAdmins } from '../utils/notify.js';
import { emitIncidentUpdate, emitQueueUpdate } from './socket.js';

export const bumpPriority = (p) => (p === 'Low' ? 'Medium' : 'High');

export function slaHours(priority) {
  if (priority === 'High') return env.SLA_HOURS_HIGH;
  if (priority === 'Low') return env.SLA_HOURS_LOW;
  return env.SLA_HOURS_MEDIUM;
}

export function computePriorityScore(inc, now = new Date()) {
  const base = { Low: 10, Medium: 20, High: 30 }[inc.priority] || 20;
  const rc = inc.reportCount || 1;
  const rep = inc.reporterCount || 1;
  const reopen = inc.reopenCount || 0;
  let frac = 0;
  if (inc.sla?.startAt && inc.sla?.dueAt) {
    const start = new Date(inc.sla.startAt).getTime();
    const due = new Date(inc.sla.dueAt).getTime();
    if (due > start) frac = Math.max(0, Math.min(2, (now.getTime() - start) / (due - start)));
  }
  return Math.round((base + Math.min(rc - 1, 5) * 3 + Math.min(rep - 1, 5) * 2 + reopen * 15 + 15 * frac) * 100) / 100;
}

export async function transitionIncident(id, { from, to, set = {}, unset = {}, extraFilter = {}, inc = {}, push = {}, note, by }) {
  const update = {
    $set: { status: to, ...set },
    $push: { statusHistory: { status: to, note, by, at: new Date() }, ...push },
  };
  if (Object.keys(unset).length) update.$unset = unset;
  if (Object.keys(inc).length) update.$inc = inc;

  const doc = await Incident.findOneAndUpdate(
    { _id: id, status: { $in: from }, ...extraFilter },
    update,
    { new: true },
  );
  if (!doc) {
    const existing = await Incident.findById(id).select('status taskStatus').lean();
    if (!existing) throw httpError(404, 'Incident not found');
    throw httpError(409, `Cannot move from ${existing.status} to ${to}`, 'INVALID_TRANSITION');
  }
  return doc;
}

export async function syncReports(incidentId, { fromStatuses, to, set = {}, unset = {}, note, by }) {
  const update = {
    $set: { status: to, ...set },
    $push: { statusHistory: { status: to, note, by, at: new Date() } },
  };
  if (Object.keys(unset).length) update.$unset = unset;
  return WasteReport.updateMany({ incident: incidentId, status: { $in: fromStatuses } }, update);
}

export async function reviewIncident(incidentId, { decision, reason, priority, by, legacyStatusCode = false }) {
  const map = { review: 'Under Review', approve: 'Approved', reject: 'Rejected' };
  const to = map[decision];
  if (!to) throw httpError(422, 'decision must be review, approve or reject');
  if (decision === 'reject' && !reason?.trim()) throw httpError(422, 'Give a reason for rejecting');

  const existing = await Incident.findById(incidentId);
  if (!existing) throw httpError(404, 'Incident not found');

  const allowedFrom = decision === 'reject'
    ? ['Pending', 'Under Review', 'Approved', 'Assigned', 'Reopened']
    : ['Pending', 'Under Review'];
  if (!allowedFrom.includes(existing.status)) {
    throw httpError(
      legacyStatusCode ? 400 : 409,
      `A ${existing.status.toLowerCase()} complaint can no longer be reviewed`,
      'INVALID_TRANSITION',
    );
  }

  const set = {};
  const unset = {};
  if (['Low', 'Medium', 'High'].includes(priority)) {
    set.priority = priority;
    set.priorityScore = computePriorityScore({ ...existing.toObject(), priority });
    if (existing.sla?.startAt) {
      set['sla.dueAt'] = new Date(new Date(existing.sla.startAt).getTime() + slaHours(priority) * 3600000);
    }
  }
  if (decision === 'reject') {
    set.assignedCollector = null;
    unset.taskStatus = '';
  }

  const updated = await transitionIncident(incidentId, {
    from: allowedFrom,
    to,
    set,
    unset,
    note: reason || undefined,
    by,
  });

  const reportSet = decision === 'reject' ? { rejectionReason: reason, assignedCollector: null } : {};
  if (['Low', 'Medium', 'High'].includes(priority)) reportSet.priority = priority;
  await syncReports(updated._id, {
    fromStatuses: allowedFrom,
    to,
    set: reportSet,
    unset: decision === 'reject' ? { taskStatus: '' } : {},
    note: reason || undefined,
    by,
  });

  if (decision !== 'review') {
    const reports = await WasteReport.find({ incident: updated._id, status: to }).select('citizen complaintId').lean();
    for (const rep of reports) {
      await notifyUser(rep.citizen, {
        type: decision === 'approve' ? 'complaint_approved' : 'complaint_rejected',
        title: decision === 'approve' ? 'Complaint approved' : 'Complaint rejected',
        message: decision === 'approve'
          ? `${rep.complaintId} was verified and will be scheduled for collection`
          : `${rep.complaintId} was rejected: ${reason}`,
        link: `/citizen/complaints/${rep._id}`,
      });
    }
  }
  return updated;
}

export async function reviewReport(reportId, { decision, reason, priority, by }) {
  const r = await WasteReport.findById(reportId);
  if (!r) throw httpError(404, 'Complaint not found');
  if (!['Pending', 'Under Review'].includes(r.status)) {
    throw httpError(400, `A ${r.status.toLowerCase()} complaint can no longer be reviewed`, 'INVALID_TRANSITION');
  }
  const map = { review: 'Under Review', approve: 'Approved', reject: 'Rejected' };
  if (!map[decision]) throw httpError(422, 'decision must be review, approve or reject');
  if (decision === 'reject' && !reason?.trim()) throw httpError(422, 'Give a reason for rejecting');

  if (r.incident) {
    if (decision === 'reject') {
      const upd = await WasteReport.findOneAndUpdate(
        { _id: r._id, status: { $in: ['Pending', 'Under Review'] } },
        {
          $set: { status: 'Rejected', rejectionReason: reason, assignedCollector: null },
          $unset: { taskStatus: '' },
          $push: { statusHistory: { status: 'Rejected', note: reason, by, at: new Date() } },
        },
        { new: true },
      );
      if (!upd) throw httpError(400, 'Complaint can no longer be reviewed', 'INVALID_TRANSITION');

      const inc = await Incident.findByIdAndUpdate(
        r.incident,
        { $pull: { reports: r._id } },
        { new: true },
      );
      if (inc) {
        const remaining = await WasteReport.find({ _id: { $in: inc.reports }, status: { $ne: 'Rejected' } }).lean();
        if (remaining.length === 0) {
          await transitionIncident(inc._id, {
            from: ['Pending', 'Under Review', 'Approved', 'Assigned', 'Reopened'],
            to: 'Rejected',
            set: { assignedCollector: null },
            unset: { taskStatus: '' },
            note: reason,
            by,
          }).catch(() => {});
        } else {
          const reporters = [...new Set(remaining.map((x) => String(x.citizen)))];
          const verifiedCount = remaining.filter((x) => x.capture?.verified).length;
          const withGeo = remaining.filter((x) => x.geo?.coordinates?.length === 2);
          const setFields = {
            reportCount: remaining.length,
            reporterCount: reporters.length,
            reporters,
            verifiedReportCount: verifiedCount,
          };
          if (withGeo.length) {
            const lng = withGeo.reduce((s, x) => s + x.geo.coordinates[0], 0) / withGeo.length;
            const lat = withGeo.reduce((s, x) => s + x.geo.coordinates[1], 0) / withGeo.length;
            setFields['geo.coordinates'] = [lng, lat];
          }
          await Incident.updateOne({ _id: inc._id }, { $set: setFields });
        }
      }
      await notifyUser(r.citizen, {
        type: 'complaint_rejected',
        title: 'Complaint rejected',
        message: `${r.complaintId} was rejected: ${reason}`,
        link: `/citizen/complaints/${r.id}`,
      });
      return upd;
    }

    await reviewIncident(r.incident, { decision, reason, priority, by, legacyStatusCode: true });
    return WasteReport.findById(r._id);
  }

  // Legacy report without incident
  if (['Low', 'Medium', 'High'].includes(priority)) r.priority = priority;
  r.status = map[decision];
  if (decision === 'reject') { r.rejectionReason = reason; r.assignedCollector = null; r.taskStatus = undefined; }
  r.statusHistory.push({ status: r.status, note: reason || undefined, by });
  await r.save();
  if (decision !== 'review') {
    await notifyUser(r.citizen, {
      type: decision === 'approve' ? 'complaint_approved' : 'complaint_rejected',
      title: decision === 'approve' ? 'Complaint approved' : 'Complaint rejected',
      message: decision === 'approve' ? `${r.complaintId} was verified and will be scheduled for collection` : `${r.complaintId} was rejected: ${reason}`,
      link: `/citizen/complaints/${r.id}`,
    });
  }
  return r;
}

export async function assignIncident(incidentId, { collectorId, by, legacyStatusCode = false }) {
  const c = await User.findOne({ _id: collectorId, role: 'collector', isActive: true });
  if (!c) throw httpError(404, 'Active collector not found');

  const existing = await Incident.findById(incidentId).select('status taskStatus assignedCollector').lean();
  if (!existing) throw httpError(404, 'Incident not found');
  if (!['Approved', 'Assigned', 'Reopened'].includes(existing.status) || existing.taskStatus === 'In Progress') {
    throw httpError(
      legacyStatusCode ? 400 : 409,
      'Only approved complaints that have not started can be assigned',
      'INVALID_TRANSITION',
    );
  }

  const updated = await transitionIncident(incidentId, {
    from: ['Approved', 'Assigned', 'Reopened'],
    extraFilter: { taskStatus: { $ne: 'In Progress' } },
    to: 'Assigned',
    set: { assignedCollector: c._id, taskStatus: 'Assigned' },
    note: `Assigned to ${c.name}`,
    by,
  });

  await syncReports(updated._id, {
    fromStatuses: ['Approved', 'Assigned', 'Reopened'],
    to: 'Assigned',
    set: { assignedCollector: c._id, taskStatus: 'Assigned' },
    note: `Assigned to ${c.name}`,
    by,
  });

  const primaryReportId = updated.reports?.[0];
  emitIncidentUpdate(updated);
  emitQueueUpdate(c.id, 'assigned', updated._id);
  if (existing.assignedCollector && String(existing.assignedCollector) !== String(c.id)) {
    emitQueueUpdate(existing.assignedCollector, 'unassigned', updated._id);
  }
  await notifyUser(c.id, {
    type: 'collector_assigned',
    title: 'New collection task',
    message: `${updated.code} (${updated.category}) was assigned to you`,
    link: primaryReportId ? `/collector/tasks/${primaryReportId}` : '/collector',
  });

  const reports = await WasteReport.find({ incident: updated._id, status: 'Assigned' }).select('citizen complaintId').lean();
  const notifiedCitizens = new Set();
  for (const rep of reports) {
    const cid = String(rep.citizen);
    if (notifiedCitizens.has(cid)) continue;
    notifiedCitizens.add(cid);
    await notifyUser(cid, {
      type: 'collector_assigned',
      title: 'Collector assigned',
      message: `${c.name} will collect ${rep.complaintId}`,
      link: `/citizen/complaints/${rep._id}`,
    });
  }

  return { incident: updated, previousCollector: existing.assignedCollector };
}

export async function assignReport(reportId, { collectorId, by }) {
  const r = await WasteReport.findById(reportId);
  if (!r) throw httpError(404, 'Complaint not found');
  if (r.incident) {
    await assignIncident(r.incident, { collectorId, by, legacyStatusCode: true });
    return WasteReport.findById(r._id);
  }
  if (!['Approved', 'Assigned'].includes(r.status) || r.taskStatus === 'In Progress') {
    throw httpError(400, 'Only approved complaints that have not started can be assigned', 'INVALID_TRANSITION');
  }
  const c = await User.findOne({ _id: collectorId, role: 'collector', isActive: true });
  if (!c) throw httpError(404, 'Active collector not found');
  r.assignedCollector = c.id; r.status = 'Assigned'; r.taskStatus = 'Assigned';
  r.statusHistory.push({ status: 'Assigned', note: `Assigned to ${c.name}`, by });
  await r.save();
  await notifyUser(c.id, { type: 'collector_assigned', title: 'New collection task', message: `${r.complaintId} (${r.category}) was assigned to you`, link: `/collector/tasks/${r.id}` });
  await notifyUser(r.citizen, { type: 'collector_assigned', title: 'Collector assigned', message: `${c.name} will collect ${r.complaintId}`, link: `/citizen/complaints/${r.id}` });
  return r;
}

export async function collectorUpdateStatus(reportId, { collector, next }) {
  const r = await WasteReport.findOne({ _id: reportId, assignedCollector: collector.id });
  if (!r) throw httpError(404, 'Task not found or not assigned to you');
  const allowed = { Assigned: ['Accepted', 'In Progress'], Accepted: ['In Progress'] };
  if (!allowed[r.taskStatus]?.includes(next)) {
    throw httpError(400, `Cannot move a task from "${r.taskStatus}" to "${next}"`, 'INVALID_TRANSITION');
  }

  if (r.incident) {
    if (next === 'Accepted') {
      const inc = await Incident.findOneAndUpdate(
        { _id: r.incident, assignedCollector: collector.id, status: 'Assigned', taskStatus: 'Assigned' },
        { $set: { taskStatus: 'Accepted' }, $push: { statusHistory: { status: 'Assigned', note: 'Collector marked task "Accepted"', by: collector.id, at: new Date() } } },
        { new: true },
      );
      if (!inc) throw httpError(400, `Cannot move a task from "${r.taskStatus}" to "${next}"`, 'INVALID_TRANSITION');
      await WasteReport.updateMany(
        { incident: r.incident, status: 'Assigned' },
        { $set: { taskStatus: 'Accepted' }, $push: { statusHistory: { status: 'Assigned', note: 'Collector marked task "Accepted"', by: collector.id, at: new Date() } } },
      );
    } else {
      const inc = await transitionIncident(r.incident, {
        from: ['Assigned'],
        extraFilter: { assignedCollector: collector.id, taskStatus: { $in: ['Assigned', 'Accepted'] } },
        to: 'In Progress',
        set: { taskStatus: 'In Progress' },
        note: 'Collector marked task "In Progress"',
        by: collector.id,
      });
      await syncReports(inc._id, {
        fromStatuses: ['Assigned'],
        to: 'In Progress',
        set: { taskStatus: 'In Progress' },
        note: 'Collector marked task "In Progress"',
        by: collector.id,
      });
      const reps = await WasteReport.find({ incident: inc._id, status: 'In Progress' }).select('citizen complaintId').lean();
      for (const rep of reps) {
        await notifyUser(rep.citizen, {
          type: 'collection_started',
          title: 'Collection started',
          message: `${collector.name} is on the way for ${rep.complaintId}`,
          link: `/citizen/complaints/${rep._id}`,
        });
      }
    }
    await notifyAdmins({ type: 'task_update', title: `${r.complaintId}: ${next}`, message: `${collector.name} updated the task`, link: '/admin/complaints' });
    return WasteReport.findById(r._id);
  }

  r.taskStatus = next;
  if (next === 'In Progress') {
    r.status = 'In Progress';
    await notifyUser(r.citizen, { type: 'collection_started', title: 'Collection started', message: `${collector.name} is on the way for ${r.complaintId}`, link: `/citizen/complaints/${r.id}` });
  }
  r.statusHistory.push({ status: next === 'Accepted' ? 'Assigned' : r.status, note: `Collector marked task "${next}"`, by: collector.id });
  await r.save();
  await notifyAdmins({ type: 'task_update', title: `${r.complaintId}: ${next}`, message: `${collector.name} updated the task`, link: '/admin/complaints' });
  return r;
}
