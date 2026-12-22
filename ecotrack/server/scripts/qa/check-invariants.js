import 'dotenv/config';
import mongoose from 'mongoose';
import Incident from '../../models/Incident.js';
import WasteReport from '../../models/WasteReport.js';

export async function checkInvariants() {
  const violations = [];
  const syncedStatuses = ['Approved', 'Assigned', 'In Progress', 'Pending Verification', 'Completed', 'Reopened'];
  const incidents = await Incident.find({ status: { $in: syncedStatuses } }).select('_id code status').lean();

  for (const inc of incidents) {
    const drifted = await WasteReport.find({
      incident: inc._id,
      status: { $nin: ['Rejected', inc.status] },
    }).select('_id complaintId status').lean();
    for (const r of drifted) {
      violations.push(`Report ${r.complaintId} (${r.status}) disagrees with incident ${inc.code} (${inc.status})`);
    }
  }
  return violations;
}

let mongod = null;
try {
  let uri = process.env.MONGO_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongod = await MongoMemoryServer.create();
    uri = mongod.getUri();
  }
  await mongoose.connect(uri);
  const violations = await checkInvariants();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();

  if (violations.length) {
    console.error('Invariant violations:\n' + violations.join('\n'));
    process.exit(1);
  }
  console.log('qa:invariants OK (0 violations)');
} catch (err) {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
  process.exit(1);
}
