import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { transitionIncident, syncReports, assignIncident, reviewIncident, collectorUpdateStatus } from '../services/workflow.js';

describe('P2-T2 atomic workflow state machine', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('20 concurrent transitionIncident calls produce exactly one success and 19 INVALID_TRANSITION', async () => {
    const { user: admin } = await createAndLoginUser({ role: 'admin' });
    const { user: collector } = await createAndLoginUser({ role: 'collector' });
    const inc = await Incident.create({
      category: 'Plastic',
      status: 'Approved',
      firstReportAt: new Date(),
    });

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        transitionIncident(inc._id, {
          from: ['Approved'],
          to: 'Assigned',
          set: { assignedCollector: collector._id, taskStatus: 'Assigned' },
          by: admin._id,
        }),
      ),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 19);
    for (const r of rejected) {
      assert.equal(r.reason.errorCode, 'INVALID_TRANSITION');
      assert.equal(r.reason.status, 409);
    }
  });

  it('refuses illegal transitions and keeps member report statuses in sync with incident', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { user: admin } = await createAndLoginUser({ role: 'admin' });
    const { user: collector } = await createAndLoginUser({ role: 'collector' });

    const inc = await Incident.create({ category: 'Plastic', status: 'Pending', firstReportAt: new Date() });
    const rep = await WasteReport.create({
      citizen: citizen._id,
      incident: inc._id,
      category: 'Plastic',
      description: 'Test',
      status: 'Pending',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000010.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });
    inc.reports = [rep._id];
    inc.reporters = [citizen._id];
    await inc.save();

    // Cannot assign before Approved
    await assert.rejects(() => assignIncident(inc._id, { collectorId: collector._id, by: admin._id }), { errorCode: 'INVALID_TRANSITION' });

    // Approve -> Assigned -> In Progress
    await reviewIncident(inc._id, { decision: 'approve', by: admin._id });
    let rDoc = await WasteReport.findById(rep._id);
    assert.equal(rDoc.status, 'Approved');

    await assignIncident(inc._id, { collectorId: collector._id, by: admin._id });
    rDoc = await WasteReport.findById(rep._id);
    assert.equal(rDoc.status, 'Assigned');

    await collectorUpdateStatus(rep._id, { collector, next: 'In Progress' });
    rDoc = await WasteReport.findById(rep._id);
    const iDoc = await Incident.findById(inc._id);
    assert.equal(iDoc.status, 'In Progress');
    assert.equal(rDoc.status, 'In Progress');

    // Cannot reassign while In Progress
    await assert.rejects(() => assignIncident(inc._id, { collectorId: collector._id, by: admin._id }), { errorCode: 'INVALID_TRANSITION' });

    // Terminal Completed cannot transition
    await transitionIncident(inc._id, { from: ['In Progress'], to: 'Completed', by: admin._id });
    await syncReports(inc._id, { fromStatuses: ['In Progress'], to: 'Completed', by: admin._id });
    await assert.rejects(() => transitionIncident(inc._id, { from: ['Approved'], to: 'Assigned', by: admin._id }), { errorCode: 'INVALID_TRANSITION' });
  });
});
