import 'dotenv/config';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import GeocodeCache from '../models/GeocodeCache.js';

export async function migrateP4({ dryRun = false } = {}) {
  if (dryRun) return { dryRun: true, indexesEnsured: 0 };
  await GeocodeCache.createIndexes();
  return { dryRun: false, indexesEnsured: 1 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes('--dry-run');
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required');
    process.exit(1);
  }
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const summary = await migrateP4({ dryRun });
    console.log(JSON.stringify(summary));
    await mongoose.disconnect();
  } catch (err) {
    console.error(err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  }
}
