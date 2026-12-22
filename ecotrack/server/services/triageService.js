import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { env } from '../config/env.js';
import { BLOCKING_FLAGS } from './captureService.js';
import { slaHours, computePriorityScore, transitionIncident, syncReports } from './workflow.js';
import { notifyUser } from '../utils/notify.js';

const PRIORITY_RANK = { Low: 1, Medium: 2, High: 3 };
const TRUSTED_STATUSES = ['Approved', 'Assigned', 'In Progress', 'Pending Verification', 'Completed'];

export async function evaluate(incident, report) {
  let priority = incident.priority || 'Medium';
  const rc = incident.reportCount || 1;
  if (rc >= 5) priority = 'High';
  else if (['Organic', 'Mixed Waste'].includes(incident.category) && rc >= 3) priority = 'High';
  else if (rc >= 2 && PRIORITY_RANK[priority] < PRIORITY_RANK.Medium) priority = 'Medium';

  const set = {};
  if (priority !== incident.priority) {
    set.priority = priority;
    if (['Pending', 'Under Review', 'Approved', 'Assigned'].includes(incident.status) && incident.sla?.startAt) {
      const candidateDue = new Date(new Date(incident.sla.startAt).getTime() + slaHours(priority) * 3600000);
      if (!incident.sla.dueAt || candidateDue < new Date(incident.sla.dueAt)) {
        set['sla.dueAt'] = candidateDue;
      }
    }
  }

  const nextIncObj = { ...incident.toObject(), priority, ...(set['sla.dueAt'] ? { sla: { ...incident.sla, dueAt: set['sla.dueAt'] } } : {}) };
  set.priorityScore = computePriorityScore(nextIncObj);

  let updated = await Incident.findByIdAndUpdate(incident._id, { $set: set }, { new: true });

  if (updated.status === 'Pending') {
    const hasBlocking = await WasteReport.exists({
      _id: { $in: updated.reports },
      'capture.flags': { $in: [...BLOCKING_FLAGS] },
    });

    let rule = null;
    let note = null;

    if (!hasBlocking) {
      if (report?.capture?.verified) {
        const since90d = new Date(Date.now() - 90 * 86400000);
        const [trustedCount, rejectedRecent] = await Promise.all([
          WasteReport.countDocuments({
            citizen: report.citizen,
            _id: { $ne: report._id },
            status: { $in: TRUSTED_STATUSES },
          }),
          WasteReport.countDocuments({
            citizen: report.citizen,
            status: 'Rejected',
            createdAt: { $gte: since90d },
          }),
        ]);
        if (trustedCount >= env.TRIAGE_MIN_TRUSTED_REPORTS && rejectedRecent === 0) {
          rule = 'R1-trusted-verified';
          note = 'Auto-approved (R1 trusted-verified)';
        }
      }

      if (!rule && updated.reporterCount >= env.TRIAGE_CLUSTER_MIN_REPORTERS && updated.verifiedReportCount >= 2) {
        rule = 'R2-corroborated';
        note = 'Auto-approved (R2 corroborated)';
      }
    }

    if (rule) {
      try {
        updated = await transitionIncident(updated._id, {
          from: ['Pending'],
          to: 'Approved',
          set: { triage: { rule, autoApproved: true, notes: [note] } },
          note,
        });
        await syncReports(updated._id, {
          fromStatuses: ['Pending'],
          to: 'Approved',
          set: { triage: { rule, autoApproved: true, notes: [note] } },
          note,
        });
        const reps = await WasteReport.find({ incident: updated._id, status: 'Approved' }).select('citizen complaintId').lean();
        for (const rep of reps) {
          await notifyUser(rep.citizen, {
            type: 'complaint_approved',
            title: 'Complaint approved',
            message: `${rep.complaintId} was verified and will be scheduled for collection`,
            link: `/citizen/complaints/${rep._id}`,
          });
        }
      } catch {
        // Concurrent transition already moved it out of Pending
      }
    } else {
      const reasons = [];
      if (hasBlocking) reasons.push('blocking-capture-flag');
      if (!reasons.length) reasons.push('awaiting-admin-review');
      updated = await Incident.findByIdAndUpdate(
        updated._id,
        { $set: { triage: { rule: 'manual', autoApproved: false, notes: reasons } } },
        { new: true },
      );
    }
  }

  return updated;
}
