import 'dotenv/config';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import PickupRequest from '../models/PickupRequest.js';
import { attachReport } from '../services/incidentService.js';
import { slaHours, computePriorityScore } from '../services/workflow.js';

export async function migrateP2({ dryRun = false } = {}) {
  const reports = await WasteReport.find({ incident: { $exists: false } }).sort({ createdAt: 1, _id: 1 });
  let migrated = 0;

  if (dryRun) {
    return { dryRun: true, pendingReports: reports.length, migrated: 0 };
  }

  await Promise.all([
    Incident.createIndexes(),
    PickupRequest.createIndexes(),
    WasteReport.createIndexes(),
  ]);

  for (const rep of reports) {
    if (['Pending', 'Under Review', 'Approved', 'Assigned'].includes(rep.status)) {
      const inc = await attachReport(rep, rep.createdAt || new Date());
      if (['Approved', 'Assigned'].includes(rep.status) && inc.status === 'Pending') {
        await Incident.updateOne(
          { _id: inc._id },
          {
            $set: {
              status: rep.status,
              priority: rep.priority,
              ...(rep.assignedCollector ? { assignedCollector: rep.assignedCollector, taskStatus: rep.taskStatus || 'Assigned' } : {}),
            },
          },
        );
        await WasteReport.updateOne({ _id: rep._id }, { $set: { status: rep.status } });
      }
      migrated++;
    } else {
      const startAt = rep.createdAt || new Date();
      const priority = rep.priority || 'Medium';
      const dueAt = new Date(new Date(startAt).getTime() + slaHours(priority) * 3600000);
      const resolvedAt = rep.status === 'Completed' ? (rep.completion?.completedAt || rep.updatedAt || new Date()) : undefined;

      const inc = await Incident.create({
        category: rep.category,
        geo: rep.geo?.coordinates?.length === 2 ? rep.geo : undefined,
        geoMissing: !rep.geo?.coordinates?.length,
        address: rep.capture?.address || undefined,
        area: rep.capture?.area || undefined,
        reports: [rep._id],
        reporters: [rep.citizen],
        reportCount: 1,
        reporterCount: 1,
        verifiedReportCount: rep.capture?.verified ? 1 : 0,
        status: rep.status,
        taskStatus: rep.taskStatus,
        priority,
        priorityScore: computePriorityScore({ priority, reportCount: 1, reporterCount: 1, reopenCount: rep.reopenCount || 0, sla: { startAt, dueAt } }),
        assignedCollector: rep.assignedCollector || undefined,
        firstReportAt: startAt,
        lastReportAt: rep.updatedAt || startAt,
        sla: { startAt, dueAt, ...(resolvedAt ? { resolvedAt } : {}) },
        completion: rep.completion || undefined,
        statusHistory: rep.statusHistory || [],
      });
      await WasteReport.updateOne({ _id: rep._id }, { $set: { incident: inc._id } });
      migrated++;
    }
  }

  return { dryRun: false, pendingReports: reports.length, migrated };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes('--dry-run');
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required');
    process.exit(1);
  }
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const summary = await migrateP2({ dryRun });
    console.log(JSON.stringify(summary));
    await mongoose.disconnect();
  } catch (err) {
    console.error(err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  }
}
