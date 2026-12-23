import 'dotenv/config';
import mongoose from 'mongoose';
import Incident from '../../models/Incident.js';
import SmartBin from '../../models/SmartBin.js';
import WasteReport from '../../models/WasteReport.js';
import { bboxFilter } from '../../utils/geo.js';

function collectStages(obj, stages = []) {
  if (!obj || typeof obj !== 'object') return stages;
  if (typeof obj.stage === 'string') stages.push(obj.stage);
  for (const val of Object.values(obj)) {
    if (Array.isArray(val)) val.forEach((v) => collectStages(v, stages));
    else if (val && typeof val === 'object') collectStages(val, stages);
  }
  return stages;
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
  await Promise.all([Incident.createIndexes(), SmartBin.createIndexes(), WasteReport.createIndexes()]);

  const collectorId = new mongoose.Types.ObjectId();
  const explainInc = await Incident.collection.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [79.1288, 18.4386] },
        distanceField: 'distanceM',
        spherical: true,
        key: 'geo',
        query: { assignedCollector: collectorId, status: { $in: ['Assigned', 'In Progress'] }, geoMissing: { $ne: true } },
      },
    },
  ]).explain('executionStats');

  const explainBin = await SmartBin.collection.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [79.1288, 18.4386] },
        distanceField: 'distanceM',
        spherical: true,
        key: 'geo',
        query: { assignedCollector: collectorId, fillPercentage: { $gte: 80 }, 'fault.state': 'none' },
      },
    },
  ]).explain('executionStats');

  const incStages = collectStages(explainInc);
  const binStages = collectStages(explainBin);

  const vpBox = bboxFilter('geo', [79.0, 18.0, 79.5, 18.8]);
  const [vpInc, vpRep, vpBin] = await Promise.all([
    Incident.find(vpBox).explain('executionStats'),
    WasteReport.find(vpBox).explain('executionStats'),
    SmartBin.find(vpBox).explain('executionStats'),
  ]);
  const vpIncStages = collectStages(vpInc);
  const vpRepStages = collectStages(vpRep);
  const vpBinStages = collectStages(vpBin);

  await mongoose.disconnect();
  if (mongod) await mongod.stop();

  const okInc = incStages.includes('GEO_NEAR_2DSPHERE') && !incStages.includes('COLLSCAN');
  const okBin = binStages.includes('GEO_NEAR_2DSPHERE') && !binStages.includes('COLLSCAN');
  const okVp = [vpIncStages, vpRepStages, vpBinStages].every((s) => s.includes('IXSCAN') && !s.includes('COLLSCAN'));
  if (!okInc || !okBin || !okVp) {
    console.error('qa:geo failed:', { incStages, binStages, vpIncStages, vpRepStages, vpBinStages });
    process.exit(1);
  }
  console.log('qa:geo OK', { incStages, binStages, vpIncStages, vpRepStages, vpBinStages });
} catch (err) {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
  process.exit(1);
}
