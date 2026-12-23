import Incident, { OPEN } from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { env } from '../config/env.js';
import { bumpPriority, computePriorityScore } from './workflow.js';
import { attachReport } from './incidentService.js';
import { finalize } from './completionService.js';
import { notifyAdmins, notifyUser } from '../utils/notify.js';
import { emitTo, emitMany } from './socket.js';

export async function slaSweep(now = new Date()) {
  const candidates = await Incident.find({ status: { $in: OPEN }, 'sla.dueAt': { $ne: null } })
    .sort('sla.dueAt')
    .limit(2000);

  let escalated = 0;
  const bulkOps = [];

  for (const inc of candidates) {
    const start = inc.sla?.startAt ? new Date(inc.sla.startAt).getTime() : new Date(inc.createdAt).getTime();
    const due = new Date(inc.sla.dueAt).getTime();
    const window = due - start;
    const elapsed = now.getTime() - start;

    let level = 0;
    if (now.getTime() >= due + env.SLA_CRITICAL_EXTRA_HOURS * 3600000) level = 3;
    else if (now.getTime() >= due) level = 2;
    else if (window > 0 && elapsed >= env.SLA_WARN_FRACTION * window) level = 1;

    let current = inc;
    if (level > (inc.sla?.escalationLevel || 0)) {
      const set = {
        'sla.escalationLevel': level,
        'sla.lastEscalatedAt': now,
      };
      if (level >= 2 && !inc.sla?.breachedAt) set['sla.breachedAt'] = now;
      if (level === 2) set.priority = bumpPriority(inc.priority);
      if (level === 3) {
        set.priority = 'High';
        set.needsAdminReview = true;
      }

      const doc = await Incident.findOneAndUpdate(
        { _id: inc._id, status: { $in: OPEN }, 'sla.escalationLevel': { $lt: level } },
        { $set: set },
        { new: true },
      );

      if (doc) {
        escalated++;
        current = doc;
        const levelName = level === 3 ? 'critical' : level === 2 ? 'breached' : 'warning';
        await notifyAdmins({
          type: 'sla_escalated',
          title: `SLA ${levelName}: ${doc.code}`,
          message: `Incident ${doc.code} (${doc.category}) reached SLA level ${levelName}`,
          link: '/admin/incidents',
        });
        const rooms = ['role:admin'];
        if (level >= 2 && doc.assignedCollector) {
          rooms.push(`user:${doc.assignedCollector}`);
          await notifyUser(doc.assignedCollector, {
            type: 'sla_escalated',
            title: `SLA ${levelName}: ${doc.code}`,
            message: `Assigned incident ${doc.code} is ${levelName}`,
            link: '/collector/queue',
          });
        }
        emitMany(rooms, 'sla:escalated', {
          incidentId: doc.id,
          code: doc.code,
          level,
          levelName,
          dueAt: doc.sla?.dueAt,
          at: now.toISOString(),
        });
      }
    }

    const score = computePriorityScore(current, now);
    bulkOps.push({
      updateOne: {
        filter: { _id: current._id },
        update: { $set: { priorityScore: score } },
      },
    });
  }

  if (bulkOps.length) {
    await Incident.bulkWrite(bulkOps, { ordered: false });
  }
  return { scanned: candidates.length, escalated };
}

export async function verificationSweep(now = new Date()) {
  const due = await Incident.find({
    status: 'Pending Verification',
    'verification.dueAt': { $lte: now },
  }).select('_id').limit(500).lean();

  let finalized = 0;
  for (const inc of due) {
    try {
      await finalize(inc._id, 'auto-closed', now);
      finalized++;
    } catch {
      // Concurrently finalized or reopened
    }
  }
  return { finalized };
}

export async function clusterRepairSweep(now = new Date()) {
  const cutoff = new Date(now.getTime() - 60000);
  const orphans = await WasteReport.find({
    incident: { $exists: false },
    status: { $ne: 'Rejected' },
    createdAt: { $lte: cutoff },
  }).limit(100);

  let repaired = 0;
  for (const rep of orphans) {
    try {
      await attachReport(rep, now);
      repaired++;
    } catch (err) {
      console.error('clusterRepairSweep error:', err);
    }
  }
  return { repaired };
}

export async function reconcileSweep() {
  const incidents = await Incident.find({
    status: { $in: ['Approved', 'Assigned', 'In Progress', 'Pending Verification', 'Completed', 'Reopened'] },
  }).select('_id status taskStatus assignedCollector').limit(1000).lean();

  let repaired = 0;
  for (const inc of incidents) {
    const set = { status: inc.status };
    if (inc.taskStatus) set.taskStatus = inc.taskStatus;
    if (inc.assignedCollector !== undefined) set.assignedCollector = inc.assignedCollector;
    const res = await WasteReport.updateMany(
      { incident: inc._id, status: { $nin: ['Rejected', inc.status] } },
      { $set: set },
    );
    repaired += res.modifiedCount;
  }
  if (repaired > 0) console.log(`reconcileSweep repaired ${repaired} drifted report(s)`);
  return { repaired };
}
