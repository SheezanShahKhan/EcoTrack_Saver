import Incident, { CLUSTERABLE } from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { env } from '../config/env.js';
import { slaHours, computePriorityScore } from './workflow.js';
import { evaluate as evaluateTriage } from './triageService.js';

const createLocks = new Map();

function withCreateLock(key, fn) {
  const prev = createLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.finally(() => {
    if (createLocks.get(key) === cleanup) createLocks.delete(key);
  });
  createLocks.set(key, cleanup);
  return next;
}

function statusForJoiner(incidentStatus) {
  if (['Approved', 'Assigned', 'Reopened'].includes(incidentStatus)) return incidentStatus;
  return 'Pending';
}

async function findNearbyCluster(report, now) {
  return Incident.findOne({
    category: report.category,
    status: { $in: CLUSTERABLE },
    reportCount: { $lt: 200 },
    firstReportAt: { $gte: new Date(now.getTime() - env.CLUSTER_WINDOW_DAYS * 86400000) },
    geo: { $nearSphere: { $geometry: report.geo, $maxDistance: env.CLUSTER_RADIUS_M } },
  }).lean();
}

async function tryJoinCandidate(cand, report, now) {
  const n = cand.reportCount;
  const [lng0, lat0] = cand.geo.coordinates;
  const [lng, lat] = report.geo.coordinates;
  const centroid = [(lng0 * n + lng) / (n + 1), (lat0 * n + lat) / (n + 1)];
  const isNewReporter = !cand.reporters.some((id) => String(id) === String(report.citizen));

  const upd = await Incident.findOneAndUpdate(
    { _id: cand._id, reportCount: n, status: { $in: CLUSTERABLE } },
    {
      $set: {
        'geo.coordinates': centroid,
        lastReportAt: now,
        ...(!cand.address && report.capture?.address ? { address: report.capture.address } : {}),
        ...(!cand.area && report.capture?.area ? { area: report.capture.area } : {}),
      },
      $addToSet: { reports: report._id, reporters: report.citizen },
      $inc: {
        reportCount: 1,
        reporterCount: isNewReporter ? 1 : 0,
        verifiedReportCount: report.capture?.verified ? 1 : 0,
      },
    },
    { new: true },
  );
  if (!upd) return null;

  const joinedStatus = statusForJoiner(upd.status);
  const taskFields = upd.status === 'Assigned' && upd.assignedCollector
    ? { assignedCollector: upd.assignedCollector, taskStatus: upd.taskStatus || 'Assigned' }
    : {};

  await WasteReport.updateOne(
    { _id: report._id },
    { $set: { incident: upd._id, status: joinedStatus, ...taskFields } },
  );
  return evaluateTriage(upd, report);
}

export async function attachReport(report, now = new Date()) {
  if (!report.geo?.coordinates?.length) {
    const startAt = report.createdAt || now;
    const priority = report.priority || 'Medium';
    const dueAt = new Date(new Date(startAt).getTime() + slaHours(priority) * 3600000);
    const inc = await Incident.create({
      category: report.category,
      geoMissing: true,
      address: report.capture?.address || undefined,
      area: report.capture?.area || undefined,
      reports: [report._id],
      reporters: [report.citizen],
      reportCount: 1,
      reporterCount: 1,
      verifiedReportCount: report.capture?.verified ? 1 : 0,
      status: 'Pending',
      priority,
      priorityScore: computePriorityScore({ priority, reportCount: 1, reporterCount: 1, reopenCount: 0, sla: { startAt, dueAt } }, now),
      firstReportAt: startAt,
      lastReportAt: now,
      sla: { startAt, dueAt },
      statusHistory: [{ status: 'Pending', note: 'Incident created', by: report.citizen, at: now }],
    });
    await WasteReport.updateOne({ _id: report._id }, { $set: { incident: inc._id } });
    return evaluateTriage(inc, report);
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const cand = await findNearbyCluster(report, now);
    if (!cand) break;
    const joined = await tryJoinCandidate(cand, report, now);
    if (joined) return joined;
  }

  const lockKey = `${report.category}:${report.geo.coordinates[1].toFixed(3)}:${report.geo.coordinates[0].toFixed(3)}`;
  return withCreateLock(lockKey, async () => {
    const cand = await findNearbyCluster(report, now);
    if (cand) {
      const joined = await tryJoinCandidate(cand, report, now);
      if (joined) return joined;
    }

    const startAt = report.createdAt || now;
    const priority = report.priority || 'Medium';
    const dueAt = new Date(new Date(startAt).getTime() + slaHours(priority) * 3600000);
    const inc = await Incident.create({
      category: report.category,
      geo: report.geo,
      geoMissing: false,
      address: report.capture?.address || undefined,
      area: report.capture?.area || undefined,
      reports: [report._id],
      reporters: [report.citizen],
      reportCount: 1,
      reporterCount: 1,
      verifiedReportCount: report.capture?.verified ? 1 : 0,
      status: 'Pending',
      priority,
      priorityScore: computePriorityScore({ priority, reportCount: 1, reporterCount: 1, reopenCount: 0, sla: { startAt, dueAt } }, now),
      firstReportAt: startAt,
      lastReportAt: now,
      sla: { startAt, dueAt },
      statusHistory: [{ status: 'Pending', note: 'Incident created', by: report.citizen, at: now }],
    });
    await WasteReport.updateOne({ _id: report._id }, { $set: { incident: inc._id } });
    return evaluateTriage(inc, report);
  });
}
