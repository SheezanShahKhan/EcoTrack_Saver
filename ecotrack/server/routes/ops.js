import { Router } from 'express';
import { authorize } from '../middleware/auth.js';
import * as incidents from '../controllers/incidentController.js';
import * as collector from '../controllers/collectorController.js';

const r = Router();

r.get('/admin/incidents', authorize('admin'), incidents.listIncidents);
r.get('/admin/incidents/:id', authorize('admin'), incidents.getIncident);
r.patch('/admin/incidents/:id/review', authorize('admin'), incidents.review);
r.patch('/admin/incidents/:id/assign', authorize('admin'), incidents.assign);

r.get('/collector/queue', authorize('collector'), collector.queue);
r.get('/collector/route', authorize('collector'), collector.route);
r.get('/collector/route.gpx', authorize('collector'), collector.routeGpx);

export default r;
