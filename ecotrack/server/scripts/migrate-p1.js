import 'dotenv/config';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import SmartBin from '../models/SmartBin.js';
import WasteReport from '../models/WasteReport.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';

export async function migrateP1({ dryRun = false } = {}) {
  const binFilter = { geo: { $exists: false }, 'location.lat': { $type: 'number' } };
  const userFilter = { tokenVersion: { $exists: false } };
  const ttlSeconds = (Number(process.env.NOTIFICATION_TTL_DAYS) || 90) * 86400;

  let binsBackfilled = 0;
  let usersUpdated = 0;
  let ttlModified = false;

  if (dryRun) {
    binsBackfilled = await SmartBin.collection.countDocuments(binFilter);
    usersUpdated = await User.collection.countDocuments(userFilter);
  } else {
    const binRes = await SmartBin.collection.updateMany(binFilter, [
      { $set: { geo: { type: 'Point', coordinates: ['$location.lng', '$location.lat'] } } },
    ]);
    binsBackfilled = binRes.modifiedCount;

    const userRes = await User.collection.updateMany(userFilter, { $set: { tokenVersion: 0 } });
    usersUpdated = userRes.modifiedCount;

    const existingNotifIdx = await Notification.collection.indexes().catch(() => []);
    const ttlIdx = existingNotifIdx.find((i) => i.name === 'createdAt_1');
    if (ttlIdx && ttlIdx.expireAfterSeconds !== ttlSeconds) {
      await mongoose.connection.db.command({
        collMod: Notification.collection.collectionName,
        index: { keyPattern: { createdAt: 1 }, expireAfterSeconds: ttlSeconds },
      });
      ttlModified = true;
    }

    await Promise.all([
      SmartBin.createIndexes(),
      WasteReport.createIndexes(),
      Notification.createIndexes(),
      User.createIndexes(),
      RefreshToken.createIndexes(),
    ]);
  }

  return {
    dryRun,
    binsBackfilled,
    usersUpdated,
    ttlModified,
    changed: binsBackfilled + usersUpdated + (ttlModified ? 1 : 0),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes('--dry-run');
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required');
    process.exit(1);
  }
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const summary = await migrateP1({ dryRun });
    console.log(JSON.stringify(summary));
    await mongoose.disconnect();
  } catch (err) {
    console.error(err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  }
}
