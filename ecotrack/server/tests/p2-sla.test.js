import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import cron from 'node-cron';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import Notification from '../models/Notification.js';
import { slaSweep, verificationSweep, reconcileSweep } from '../services/slaService.js';
import { env } from '../config/env.js';

describe('P2-T7 SLA escalation and sweeps', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('validates default SCHEDULER_CRON with cron.validate', () => {
    assert.equal(cron.validate(env.SCHEDULER_CRON), true);
  });

  it('overdue incident escalates once and is idempotent on a second run', async () => {
    await createAndLoginUser({ role: 'admin' });
    const now = new Date();
    const startAt = new Date(now.getTime() - 30 * 3600000);
    const dueAt = new Date(now.getTime() - 2 * 3600000); // breached (level 2)

    const inc = await Incident.create({
      category: 'Plastic',
      status: 'Approved',
      priority: 'Low',
      firstReportAt: startAt,
      sla: { startAt, dueAt, escalationLevel: 0 },
    });

    const r1 = await slaSweep(now);
    assert.equal(r1.escalated, 1);
    const updated = await Incident.findById(inc._id);
    assert.equal(updated.sla.escalationLevel, 2);
    assert.equal(updated.priority, 'Medium');
    assert.ok(updated.sla.breachedAt);

    const r2 = await slaSweep(now);
    assert.equal(r2.escalated, 0);
    assert.equal(await Notification.countDocuments({ type: 'sla_escalated' }), 1);
  });

  it('verificationSweep finalizes expired Pending Verification incidents', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const now = new Date();
    const inc = await Incident.create({
      category: 'Plastic',
      status: 'Pending Verification',
      taskStatus: 'Completed',
      firstReportAt: new Date(now.getTime() - 48 * 3600000),
      verification: { dueAt: new Date(now.getTime() - 1000) },
    });
    const rep = await WasteReport.create({
      citizen: citizen._id,
      incident: inc._id,
      category: 'Plastic',
      description: 'Auto-close test',
      status: 'Pending Verification',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000050.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    const res = await verificationSweep(now);
    assert.equal(res.finalized, 1);
    assert.equal((await Incident.findById(inc._id)).status, 'Completed');
    assert.equal((await WasteReport.findById(rep._id)).status, 'Completed');
  });

  it('reconcileSweep repairs a deliberately drifted member report', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const inc = await Incident.create({
      category: 'Plastic',
      status: 'Approved',
      firstReportAt: new Date(),
    });
    const rep = await WasteReport.create({
      citizen: citizen._id,
      incident: inc._id,
      category: 'Plastic',
      description: 'Drifted report',
      status: 'Pending',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000051.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    const res = await reconcileSweep();
    assert.equal(res.repaired, 1);
    assert.equal((await WasteReport.findById(rep._id)).status, 'Approved');
  });
});
