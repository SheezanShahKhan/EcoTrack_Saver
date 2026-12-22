import WasteReport from '../models/WasteReport.js';
import Collector from '../models/Collector.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { storeImage } from '../services/storage.js';
import { parseCapture } from '../utils/capture.js';
import { evaluateCapture, BLOCKING_FLAGS } from '../services/captureService.js';
import { notifyUser, notifyAdmins } from '../utils/notify.js';
import { emitTo } from '../services/socket.js';
import { collectorUpdateStatus } from '../services/workflow.js';
import { getCollectorQueue, buildRoute, buildGpx } from '../services/queueService.js';
import { isValidLatLng } from '../utils/geo.js';
import { num } from '../utils/sanitize.js';
import { env } from '../config/env.js';

const pop = { path: 'citizen', select: 'name phone' };

export const myTasks = asyncHandler(async (req, res) => {
  const completed = req.query.scope === 'completed';
  const tasks = await WasteReport.find({ assignedCollector: req.user.id, taskStatus: completed ? 'Completed' : { $ne: 'Completed' } })
    .sort(completed ? '-completion.completedAt' : '-updatedAt').limit(200).populate(pop);
  res.json({ tasks });
});

const own = async (req) => {
  const r = await WasteReport.findOne({ _id: req.params.id, assignedCollector: req.user.id });
  if (!r) throw httpError(404, 'Task not found or not assigned to you');
  return r;
};

export const updateTaskStatus = asyncHandler(async (req, res) => {
  const task = await collectorUpdateStatus(req.params.id, { collector: req.user, next: req.body.taskStatus });
  res.json({ task });
});

export const completeTask = asyncHandler(async (req, res) => {
  const r = await own(req);
  if (r.taskStatus !== 'In Progress') throw httpError(400, 'Start the collection before uploading proof');
  if (!req.file) throw httpError(400, 'A proof photo is required');
  const capture = parseCapture(req.body);
  const { flags } = await evaluateCapture({ userId: req.user.id, role: req.user.role, capture, sha256: req.file.sha256 });
  capture.flags = flags;
  capture.verified = capture.verified && !flags.some((f) => BLOCKING_FLAGS.has(f));
  const photo = { ...(await storeImage(req.file, 'completion')), sha256: req.file.sha256, ...req.file.meta };
  r.completion = { photo, capture, notes: req.body.notes, completedAt: new Date() };
  r.status = 'Completed'; r.taskStatus = 'Completed';
  r.statusHistory.push({ status: 'Completed', note: capture.verified ? 'Proof uploaded (live camera + GPS)' : 'Proof uploaded (unverified capture)', by: req.user.id });
  await r.save();
  await Collector.findOneAndUpdate({ user: req.user.id }, { $inc: { completedCount: 1 } });
  await notifyUser(r.citizen, { type: 'collection_completed', title: 'Collection completed', message: `${r.complaintId} has been collected`, link: `/citizen/complaints/${r.id}` });
  await notifyAdmins({ type: 'collection_completed', title: 'Collection completed', message: `${r.complaintId} finished by ${req.user.name}`, link: '/admin/complaints' });
  emitTo('role:admin', 'report:update', { id: r.id });
  res.json({ task: r });
});

function parseOptionalLatLng(query) {
  const hasLat = query.lat !== undefined && query.lat !== '';
  const hasLng = query.lng !== undefined && query.lng !== '';
  if (!hasLat && !hasLng) return { lat: null, lng: null };
  if (hasLat !== hasLng) throw httpError(422, 'Both lat and lng are required together');
  const lat = num(query.lat), lng = num(query.lng);
  if (!isValidLatLng(lat, lng)) throw httpError(422, 'Invalid lat or lng');
  return { lat, lng };
}

function parseRouteParams(query) {
  const lat = num(query.lat), lng = num(query.lng);
  if (!isValidLatLng(lat, lng)) throw httpError(422, 'Valid lat and lng are required');
  let max = env.ROUTE_MAX_STOPS;
  if (query.max !== undefined && query.max !== '') {
    const m = Number(query.max);
    if (!Number.isInteger(m) || m < 1 || m > env.ROUTE_MAX_STOPS) {
      throw httpError(422, `max must be an integer between 1 and ${env.ROUTE_MAX_STOPS}`);
    }
    max = m;
  }
  return { lat, lng, max };
}

export const queue = asyncHandler(async (req, res) => {
  const { lat, lng } = parseOptionalLatLng(req.query);
  res.json(await getCollectorQueue({ collectorId: req.user.id, lat, lng }));
});

export const route = asyncHandler(async (req, res) => {
  const { lat, lng, max } = parseRouteParams(req.query);
  res.json(await buildRoute({ collectorId: req.user.id, lat, lng, max }));
});

export const routeGpx = asyncHandler(async (req, res) => {
  const { lat, lng, max } = parseRouteParams(req.query);
  const r = await buildRoute({ collectorId: req.user.id, lat, lng, max });
  res.set({
    'Content-Type': 'application/gpx+xml; charset=utf-8',
    'Content-Disposition': 'attachment; filename="ecotrack-route.gpx"',
  });
  res.send(buildGpx(r));
});
