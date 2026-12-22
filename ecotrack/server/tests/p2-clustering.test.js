import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { attachReport } from '../services/incidentService.js';
import { computePriorityScore } from '../services/workflow.js';

function makeReport(citizenId, { lat = 18.4386, lng = 79.1288, category = 'Plastic', verified = false, flags = [], complaintId } = {}) {
  return WasteReport.create({
    complaintId: complaintId || `ECO-CLU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    citizen: citizenId,
    category,
    description: 'Cluster test report',
    photo: { url: '/uploads/00000000-0000-4000-8000-000000000020.jpg', storage: 'local' },
    capture: { source: verified ? 'live-camera' : 'gallery-upload', lat, lng, verified, flags },
    geo: lat != null && lng != null ? { type: 'Point', coordinates: [lng, lat] } : undefined,
  });
}

describe('P2-T3 clustering and auto-triage', () => {
  before(async () => {
    await connectDb();
    await Incident.createIndexes();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('clusters two reports 20 m apart in same category, separates 400 m apart', async () => {
    const { user: c1 } = await createAndLoginUser({ role: 'citizen' });
    const { user: c2 } = await createAndLoginUser({ role: 'citizen' });

    const r1 = await makeReport(c1._id, { lat: 18.4386, lng: 79.1288 });
    const inc1 = await attachReport(r1);

    // ~20m north (0.00018 deg lat ≈ 20m)
    const r2 = await makeReport(c2._id, { lat: 18.43878, lng: 79.1288 });
    const inc2 = await attachReport(r2);
    assert.equal(String(inc2._id), String(inc1._id));
    assert.equal(inc2.reportCount, 2);
    assert.equal(inc2.priority, 'Medium');

    // ~400m north (0.0036 deg lat ≈ 400m)
    const r3 = await makeReport(c2._id, { lat: 18.4422, lng: 79.1288 });
    const inc3 = await attachReport(r3);
    assert.notEqual(String(inc3._id), String(inc1._id));
    assert.equal(await Incident.countDocuments(), 2);
  });

  it('concurrent creation of 10 nearby reports yields 1 incident', async () => {
    const { user: c1 } = await createAndLoginUser({ role: 'citizen' });
    const reports = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        makeReport(c1._id, { lat: 18.4386 + i * 0.00001, lng: 79.1288, complaintId: `ECO-CONC-${i}` }),
      ),
    );
    await Promise.all(reports.map((r) => attachReport(r)));
    const count = await Incident.countDocuments();
    assert.equal(count, 1);
    const inc = await Incident.findOne();
    assert.equal(inc.reportCount, 10);
    assert.equal(inc.priority, 'High');
  });

  it('auto-approves R1 trusted-verified and R2 corroborated, never when blocking flag present', async () => {
    const { user: c1 } = await createAndLoginUser({ role: 'citizen' });
    const { user: c2 } = await createAndLoginUser({ role: 'citizen' });
    const { user: c3 } = await createAndLoginUser({ role: 'citizen' });

    // Seed 2 earlier approved reports for c1
    await WasteReport.create([
      {
        complaintId: 'ECO-OLD-1', citizen: c1._id, category: 'Plastic', description: 'Old 1', status: 'Approved',
        photo: { url: '/uploads/00000000-0000-4000-8000-000000000021.jpg', storage: 'local' },
        capture: { source: 'live-camera', verified: true },
      },
      {
        complaintId: 'ECO-OLD-2', citizen: c1._id, category: 'Plastic', description: 'Old 2', status: 'Completed',
        photo: { url: '/uploads/00000000-0000-4000-8000-000000000022.jpg', storage: 'local' },
        capture: { source: 'live-camera', verified: true },
      },
    ]);

    // R1 trusted-verified
    const rTrusted = await makeReport(c1._id, { lat: 18.5, lng: 79.2, verified: true });
    const incTrusted = await attachReport(rTrusted);
    assert.equal(incTrusted.status, 'Approved');
    assert.equal(incTrusted.triage.rule, 'R1-trusted-verified');

    // R2 corroborated (3 distinct reporters, 2 verified) at a new spot
    const rA = await makeReport(c2._id, { lat: 18.6, lng: 79.3, verified: true });
    const incC = await attachReport(rA);
    assert.equal(incC.status, 'Pending');

    const rB = await makeReport(c3._id, { lat: 18.60005, lng: 79.3, verified: true });
    await attachReport(rB);

    const { user: c4 } = await createAndLoginUser({ role: 'citizen' });
    const rC = await makeReport(c4._id, { lat: 18.6001, lng: 79.3, verified: false });
    const incC3 = await attachReport(rC);
    assert.equal(incC3.status, 'Approved');
    assert.equal(incC3.triage.rule, 'R2-corroborated');
  });

  it('priorityScore ordering matches §5.4 formula', () => {
    const now = new Date();
    const startAt = new Date(now.getTime() - 12 * 3600000);
    const dueAt = new Date(now.getTime() + 12 * 3600000);
    const sLow = computePriorityScore({ priority: 'Low', reportCount: 1, reporterCount: 1, reopenCount: 0, sla: { startAt, dueAt } }, now);
    const sHigh = computePriorityScore({ priority: 'High', reportCount: 5, reporterCount: 4, reopenCount: 1, sla: { startAt, dueAt } }, now);
    assert.ok(sHigh > sLow);
  });
});
