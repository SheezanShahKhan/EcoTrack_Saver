import 'dotenv/config';
import mongoose from 'mongoose';
import User from './models/User.js';
import Collector from './models/Collector.js';
import SmartBin from './models/SmartBin.js';

await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/ecotrack');
const make = async (data) => (await User.findOne({ email: data.email })) || User.create(data);
await make({ name: 'EcoTrack Admin', email: 'admin@ecotrack.local', password: 'Admin@12345', role: 'admin' });
const col = await make({ name: 'Demo Collector', email: 'collector@ecotrack.local', password: 'Collector@123', role: 'collector', phone: '9000000001' });
await Collector.findOneAndUpdate({ user: col.id }, { user: col.id, zone: 'Zone A', vehicleNumber: 'DEMO-0001' }, { upsert: true });
await make({ name: 'Demo Citizen', email: 'citizen@ecotrack.local', password: 'Citizen@123', role: 'citizen', phone: '9000000002' });
// Demo bins: flagged isSimulated, so the dashboard labels them as simulated data.
const demo = [['BIN-001', 'Market Square', 18.4386, 79.1288, 35], ['BIN-002', 'Bus Stand', 18.4441, 79.1215, 72], ['BIN-003', 'City Park Gate', 18.4302, 79.1369, 84], ['BIN-004', 'Hospital Road', 18.4478, 79.1342, 12]];
for (const [binId, name, lat, lng, fill] of demo) {
  if (!(await SmartBin.findOne({ binId }))) await SmartBin.create({ binId, name, location: { lat, lng, address: name }, fillPercentage: fill, isSimulated: true });
}
console.log('Seeded. Logins: admin@ecotrack.local / Admin@12345, collector@ecotrack.local / Collector@123, citizen@ecotrack.local / Citizen@123');
await mongoose.disconnect();
