import 'dotenv/config';
import http from 'http';
import app from './app.js';
import { connectDB } from './config/db.js';
import { initSocket } from './services/socket.js';
import { startBinSimulator } from './services/binSimulator.js';
import { startScheduler } from './services/scheduler.js';
import { startGeocodeWorker } from './services/geocodeWorker.js';
import { assertEnv } from './config/env.js';

try { assertEnv(); } catch (err) { console.error(err.message); process.exit(1); }
await connectDB();
const server = http.createServer(app);
initSocket(server);
startBinSimulator();
startScheduler();
startGeocodeWorker();
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`EcoTrack API listening on :${PORT}`));
