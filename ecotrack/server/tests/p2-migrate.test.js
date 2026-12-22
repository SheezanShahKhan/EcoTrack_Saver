import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { migrateP2 } from '../scripts/migrate-p2.js';

describe('P2-T11 migrate-p2', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('migrates 30 legacy reports into incidents idempotently and supports --dry-run', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const statuses = ['Pending', 'Approved', 'In Progress', 'Completed', 'Rejected'];
    await WasteReport.insertMany(
      Array.from({ length: 30 }, (_, i) => ({
        complaintId: `ECO-LEG-${i}`,
        citizen: citizen._id,
        category: 'Plastic',
        description: `Legacy ${i}`,
        status: statuses[i % statuses.length],
        photo: { url: '/uploads/00000000-0000-4000-8000-000000000060.jpg', storage: 'local' },
        capture: { source: 'gallery-upload', lat: 18.4 + i * 0.01, lng: 79.1 + i * 0.01, verified: false },
        geo: { type: 'Point', coordinates: [79.1 + i * 0.01, 18.4 + i * 0.01] },
      })),
    );

    const dry = await migrateP2({ dryRun: true });
    assert.equal(dry.pendingReports, 30);
    assert.equal(dry.migrated, 0);
    assert.equal(await Incident.countDocuments(), 0);

    const run1 = await migrateP2({ dryRun: false });
    assert.equal(run1.migrated, 30);
    assert.ok((await Incident.countDocuments()) > 0);
    assert.equal(await WasteReport.countDocuments({ incident: { $exists: false } }), 0);

    const run2 = await migrateP2({ dryRun: false });
    assert.equal(run2.migrated, 0);
  });
});
