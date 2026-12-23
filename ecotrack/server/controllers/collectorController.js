import WasteReport from '../models/WasteReport.js';
import Collector from '../models/Collector.js';
import PickupRequest from '../models/PickupRequest.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { storeImage } from '../services/storage.js';
import { parseCapture } from '../utils/capture.js';
import { evaluateCapture, BLOCKING_FLAGS } from '../services/captureService.js';
import { notifyUser, notifyAdmins } from '../utils/notify.js';
import { emitTo } from '../services/socket.js';
import { collectorUpdateStatus } from '../services/workflow.js';
import { getCollectorQueue, buildRoute, buildGpx } from '../services/queueService.js';
import * as completionService from '../services/completionService.js';
import { isValidLatLng } from '../utils/geo.js';
import { num, str, oneOf } from '../utils/sanitize.js';
import { parseLimit, decodeCursor, cursorFilter, nextCursor } from '../utils/pagination.js';
import { env } from '../config/env.js';

const pop = { path: 'citizen', select: 'name phone' };

export const myTasks = asyncHandler(async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cur = decodeCursor(req.query.cursor, 'collector:tasks');
  const completed = req.query.scope === 'completed';
  const q = { assignedCollector: req.user.id, taskStatus: completed ? 'Completed' : { $ne: 'Completed' } };
  const cf = cursorFilter(cur);
  if (cf) Object.assign(q, cf);
  const docs = await WasteReport.find(q)
    .sort({ createdAt: -1, _id: -1 }).limit(limit + 1).populate(pop);
  const { items, nextCursor: nc } = nextCursor(docs, limit, 'collector:tasks');
  res.json({ tasks: items, nextCursor: nc });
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
  const { task, replayed } = await completionService.complete({
    collector: req.user,
    reportId: req.params.id,
    file: req.file,
    body: req.body,
  });
  res.json({ task, ...(replayed ? { replayed: true } : {}) });
});

export const completeIncident = asyncHandler(async (req, res) => {
  const { incident, task, replayed } = await completionService.complete({
    collector: req.user,
    incidentId: req.params.id,
    file: req.file,
    body: req.body,
  });
  res.json({ incident, task, ...(replayed ? { replayed: true } : {}) });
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

export const listPickups = asyncHandler(async (req, res) => {
  let statusFilter = { $in: ['Approved', 'Scheduled'] };
  if (req.query.status !== undefined) {
    const s = oneOf(req.query.status, ['Approved', 'Scheduled']);
    if (!s) throw httpError(422, 'status must be Approved or Scheduled');
    statusFilter = s;
  }
  const pickups = await PickupRequest.find({ assignedCollector: req.user.id, status: statusFilter })
    .sort('-createdAt')
    .limit(100)
    .populate('citizen', 'name phone');
  res.json({ pickups });
});

export const completePickup = asyncHandler(async (req, res) => {
  const notes = str(req.body.notes, 500);
  const pickup = await PickupRequest.findOneAndUpdate(
    { _id: req.params.id, assignedCollector: req.user.id, status: 'Scheduled' },
    {
      $set: {
        status: 'Completed',
        completedAt: new Date(),
        completedBy: req.user.id,
        ...(notes !== undefined ? { completionNotes: notes } : {}),
      },
    },
    { new: true },
  );
  if (!pickup) {
    const existing = await PickupRequest.findById(req.params.id).select('assignedCollector status').lean();
    if (!existing || String(existing.assignedCollector) !== String(req.user.id)) {
      throw httpError(404, 'Pickup not found or not assigned to you');
    }
    throw httpError(409, `Cannot complete a ${existing.status.toLowerCase()} pickup`, 'INVALID_TRANSITION');
  }
  await notifyUser(pickup.citizen, {
    type: 'pickup_update',
    title: 'Pickup completed',
    message: `Your ${pickup.wasteType} pickup has been completed`,
    link: '/citizen/pickups',
  });
  res.json({ pickup });
});
