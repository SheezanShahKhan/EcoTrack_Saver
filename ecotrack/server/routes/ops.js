import { Router } from 'express';
import { authorize } from '../middleware/auth.js';
import upload from '../middleware/upload.js';
import imageGuard from '../middleware/imageGuard.js';
import rateLimits from '../middleware/rateLimits.js';
import * as incidents from '../controllers/incidentController.js';
import * as collector from '../controllers/collectorController.js';
import * as capture from '../controllers/captureController.js';
import * as map from '../controllers/mapController.js';
import * as reports from '../controllers/reportController.js';

const r = Router();

r.get('/admin/incidents', authorize('admin'), incidents.listIncidents);
r.get('/admin/incidents/:id', authorize('admin'), incidents.getIncident);
r.patch('/admin/incidents/:id/review', authorize('admin'), incidents.review);
r.patch('/admin/incidents/:id/assign', authorize('admin'), incidents.assign);

r.get('/collector/queue', authorize('collector'), collector.queue);
r.get('/collector/route', authorize('collector'), collector.route);
r.get('/collector/route.gpx', authorize('collector'), collector.routeGpx);
r.post('/collector/incidents/:id/complete', authorize('collector'), rateLimits.completion, upload.single('photo'), imageGuard, collector.completeIncident);
r.get('/collector/pickups', authorize('collector'), collector.listPickups);
r.patch('/collector/pickups/:id/complete', authorize('collector'), collector.completePickup);

r.post('/capture/token', authorize('citizen', 'collector'), rateLimits.captureToken, capture.createCaptureToken);

r.get('/map/incidents', authorize('admin', 'collector'), map.mapIncidents);
r.get('/map/reports', authorize('admin'), map.mapReports);
r.get('/map/bins', authorize('admin', 'collector'), map.mapBins);

r.post('/ai/jobs', authorize('citizen'), rateLimits.ai, upload.single('image'), imageGuard, reports.createAiJob);
r.get('/ai/jobs/:id', authorize('citizen'), reports.getAiJob);

export default r;
