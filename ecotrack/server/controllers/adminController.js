import User from '../models/User.js';
import Collector from '../models/Collector.js';
import WasteReport, { CATEGORIES, STATUSES, PRIORITIES } from '../models/WasteReport.js';
import PickupRequest from '../models/PickupRequest.js';
import SmartBin from '../models/SmartBin.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { str, oid, oneOf, csvIn, escapeRegex } from '../utils/sanitize.js';
import { parseLimit, decodeCursor, cursorFilter, nextCursor } from '../utils/pagination.js';
import { notifyUser } from '../utils/notify.js';
import * as workflow from '../services/workflow.js';
import { cloudinaryConfigured } from '../services/storage.js';
import { aiStatus } from '../services/aiClassifier.js';
import { getSchedulerStatus } from '../services/scheduler.js';
import { getGeocodeWorkerStatus } from '../services/geocodeWorker.js';
import { getQueueStats } from '../services/aiJobs.js';
import { revokeAllForUser } from '../services/tokenService.js';
import { disconnectUser } from '../services/socket.js';

export const listUsers = asyncHandler(async (req, res) => {
  const q = {};
  const role = oneOf(req.query.role, ['citizen', 'collector', 'admin']);
  if (role) q.role = role;
  const search = str(req.query.q, 40);
  if (search) q.$or = ['name', 'email'].map((f) => ({ [f]: new RegExp(escapeRegex(search), 'i') }));
  res.json({ users: await User.find(q).sort('-createdAt').limit(200) });
});
export const setActive = asyncHandler(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw httpError(404, 'User not found');
  if (u.id === req.user.id) throw httpError(400, 'You cannot deactivate your own account');
  u.isActive = !!req.body.isActive;
  if (!u.isActive) u.tokenVersion = (u.tokenVersion ?? 0) + 1;
  await u.save();
  if (!u.isActive) { await revokeAllForUser(u.id); disconnectUser(u.id); }
  res.json({ user: u });
});
export const listCollectors = asyncHandler(async (req, res) => {
  const users = await User.find({ role: 'collector' }).sort('name');
  const profiles = await Collector.find({ user: { $in: users.map((u) => u._id) } });
  const open = await WasteReport.aggregate([{ $match: { taskStatus: { $in: ['Assigned', 'Accepted', 'In Progress'] } } }, { $group: { _id: '$assignedCollector', n: { $sum: 1 } } }]);
  const openMap = Object.fromEntries(open.map((o) => [String(o._id), o.n]));
  res.json({ collectors: users.map((u) => ({ ...u.toJSON(), profile: profiles.find((p) => p.user.equals(u._id)) || null, openTasks: openMap[u.id] || 0 })) });
});
export const createCollector = asyncHandler(async (req, res) => {
  const { name, password, phone, vehicleNumber, zone } = req.body;
  const email = str(req.body.email, 200);
  if (!email) throw httpError(422, 'Valid email required');
  if (await User.findOne({ email: email.toLowerCase() })) throw httpError(409, 'An account with this email already exists');
  const user = await User.create({ name, email, password, phone, role: 'collector' });
  const profile = await Collector.create({ user: user.id, vehicleNumber, zone });
  res.status(201).json({ user, profile });
});

export const listReports = asyncHandler(async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cur = decodeCursor(req.query.cursor, 'admin:reports');
  const q = {};
  const status = csvIn(req.query.status, STATUSES);
  const category = csvIn(req.query.category, CATEGORIES);
  const priority = csvIn(req.query.priority, PRIORITIES);
  if (status) q.status = status;
  if (category) q.category = category;
  if (priority) q.priority = priority;
  if (req.query.unassigned === 'true') q.assignedCollector = null;
  const search = str(req.query.q, 40);
  if (search) q.complaintId = new RegExp(escapeRegex(search), 'i');
  const cf = cursorFilter(cur);
  if (cf) Object.assign(q, cf);
  const docs = await WasteReport.find(q).sort({ createdAt: -1, _id: -1 }).limit(limit + 1)
    .populate('citizen', 'name email phone').populate('assignedCollector', 'name phone');
  const { items, nextCursor: nc } = nextCursor(docs, limit, 'admin:reports');
  res.json({ reports: items, nextCursor: nc });
});

export const reviewReport = asyncHandler(async (req, res) => {
  const report = await workflow.reviewReport(req.params.id, {
    decision: req.body.decision,
    reason: req.body.reason,
    priority: req.body.priority,
    by: req.user.id,
  });
  res.json({ report });
});

export const assignReport = asyncHandler(async (req, res) => {
  const collectorId = oid(req.body.collectorId);
  if (!collectorId) throw httpError(422, 'Valid collectorId is required');
  const report = await workflow.assignReport(req.params.id, { collectorId, by: req.user.id });
  res.json({ report });
});

const lastMonths = (n) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - (n - 1 - i)); return d; });
const key = (d) => `${d.getFullYear()}-${d.getMonth() + 1}`;

export const analytics = asyncHandler(async (req, res) => {
  const months = lastMonths(6); const since = months[0];
  const [byStatus, byCategory, created, done, areas, points, high, recent, roles, bins] = await Promise.all([
    WasteReport.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    WasteReport.aggregate([{ $group: { _id: '$category', n: { $sum: 1 } } }]),
    WasteReport.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' } }, n: { $sum: 1 } } }]),
    WasteReport.aggregate([{ $match: { 'completion.completedAt': { $gte: since } } }, { $group: { _id: { y: { $year: '$completion.completedAt' }, m: { $month: '$completion.completedAt' } }, n: { $sum: 1 } } }]),
    WasteReport.aggregate([{ $match: { 'capture.area': { $nin: [null, ''] } } }, { $group: { _id: '$capture.area', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 8 }]),
    WasteReport.find({ 'capture.lat': { $ne: null } }).select('complaintId category status priority capture.lat capture.lng capture.address').sort('-createdAt').limit(500),
    WasteReport.find({ priority: 'High', status: { $nin: ['Completed', 'Rejected'] } }).sort('-createdAt').limit(6).populate('citizen', 'name'),
    WasteReport.find().sort('-updatedAt').limit(10).populate('citizen', 'name'),
    User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }]),
    SmartBin.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const s = Object.fromEntries(byStatus.map((x) => [x._id, x.n]));
  const total = byStatus.reduce((a, x) => a + x.n, 0);
  const cm = Object.fromEntries(created.map((x) => [`${x._id.y}-${x._id.m}`, x.n]));
  const dm = Object.fromEntries(done.map((x) => [`${x._id.y}-${x._id.m}`, x.n]));
  const r = Object.fromEntries(roles.map((x) => [x._id, x.n]));
  res.json({
    totals: {
      complaints: total, pending: (s.Pending || 0) + (s['Under Review'] || 0), approved: s.Approved || 0,
      activeCollections: (s.Assigned || 0) + (s['In Progress'] || 0),
      pendingVerification: s['Pending Verification'] || 0, reopened: s.Reopened || 0,
      completed: s.Completed || 0, rejected: s.Rejected || 0,
      citizens: r.citizen || 0, collectors: r.collector || 0,
    },
    bins: Object.fromEntries(bins.map((x) => [x._id, x.n])),
    monthly: months.map((d) => ({ month: d.toLocaleString('en', { month: 'short' }), complaints: cm[key(d)] || 0, completed: dm[key(d)] || 0 })),
    categories: CATEGORIES.map((c) => ({ name: c, value: byCategory.find((x) => x._id === c)?.n || 0 })).filter((c) => c.value),
    areas: areas.map((a) => ({ name: a._id, value: a.n })),
    points, highPriority: high,
    recent: recent.map((x) => ({ id: x.id, complaintId: x.complaintId, status: x.status, citizen: x.citizen?.name, at: x.updatedAt, note: x.statusHistory.at(-1)?.note })),
  });
});

export const listPickups = asyncHandler(async (req, res) => {
  const status = oneOf(req.query.status, ['Pending', 'Approved', 'Scheduled', 'Completed', 'Cancelled']);
  const q = status ? { status } : {};
  res.json({ pickups: await PickupRequest.find(q).sort('-createdAt').limit(200).populate('citizen', 'name phone').populate('assignedCollector', 'name') });
});
export const updatePickup = asyncHandler(async (req, res) => {
  const p = await PickupRequest.findById(req.params.id);
  if (!p) throw httpError(404, 'Pickup request not found');
  if (['Completed', 'Cancelled'].includes(p.status)) throw httpError(400, `A ${p.status.toLowerCase()} pickup can no longer be updated`, 'INVALID_TRANSITION');
  const { status, collectorId, scheduledDate } = req.body;
  if (status !== undefined) {
    const validStatus = oneOf(status, ['Pending', 'Approved', 'Scheduled', 'Completed', 'Cancelled']);
    if (!validStatus) throw httpError(422, 'Invalid pickup status');
    p.status = validStatus;
  }
  if (scheduledDate !== undefined) {
    const d = new Date(scheduledDate);
    if (Number.isNaN(d.getTime())) throw httpError(422, 'Invalid scheduledDate');
    p.scheduledDate = d;
  }
  let newlyAssignedCollector = null;
  if (collectorId !== undefined) {
    const cid = oid(collectorId);
    if (!cid || !(await User.exists({ _id: cid, role: 'collector' }))) throw httpError(404, 'Collector not found');
    if (String(p.assignedCollector) !== String(cid)) newlyAssignedCollector = cid;
    p.assignedCollector = cid;
  }
  await p.save();
  if (newlyAssignedCollector) {
    await notifyUser(newlyAssignedCollector, { type: 'collector_assigned', title: 'Pickup assigned', message: `Scheduled ${p.wasteType} pickup at ${p.address}`, link: '/collector/pickups' });
  }
  await notifyUser(p.citizen, { type: 'pickup_update', title: `Pickup ${p.status.toLowerCase()}`, message: p.scheduledDate ? `Scheduled for ${p.scheduledDate.toDateString()}` : 'Your pickup request was updated', link: '/citizen/pickups' });
  res.json({ pickup: p });
});

export const systemStatus = (req, res) => res.json({
  storage: cloudinaryConfigured() ? 'cloudinary' : 'local',
  ai: aiStatus(),
  binSimulator: process.env.SIMULATE_BINS !== 'false',
  geocoder: 'OpenStreetMap Nominatim',
  socket: true,
  scheduler: getSchedulerStatus(),
  geocodeWorker: getGeocodeWorkerStatus(),
  aiQueue: getQueueStats(),
});
