import User from '../models/User.js';
import Collector from '../models/Collector.js';
import WasteReport, { CATEGORIES, STATUSES, PRIORITIES } from '../models/WasteReport.js';
import PickupRequest from '../models/PickupRequest.js';
import SmartBin from '../models/SmartBin.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { str, oid, oneOf, escapeRegex } from '../utils/sanitize.js';
import { notifyUser } from '../utils/notify.js';
import { cloudinaryConfigured } from '../services/storage.js';
import { aiStatus } from '../services/aiClassifier.js';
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
  const q = {};
  const status = oneOf(req.query.status, STATUSES);
  const category = oneOf(req.query.category, CATEGORIES);
  const priority = oneOf(req.query.priority, PRIORITIES);
  if (status) q.status = status;
  if (category) q.category = category;
  if (priority) q.priority = priority;
  if (req.query.unassigned === 'true') q.assignedCollector = null;
  const search = str(req.query.q, 40);
  if (search) q.complaintId = new RegExp(escapeRegex(search), 'i');
  const reports = await WasteReport.find(q).sort('-createdAt').limit(200)
    .populate('citizen', 'name email phone').populate('assignedCollector', 'name phone');
  res.json({ reports });
});

export const reviewReport = asyncHandler(async (req, res) => {
  const r = await WasteReport.findById(req.params.id);
  if (!r) throw httpError(404, 'Complaint not found');
  if (!['Pending', 'Under Review'].includes(r.status)) throw httpError(400, `A ${r.status.toLowerCase()} complaint can no longer be reviewed`, 'INVALID_TRANSITION');
  const { decision, reason, priority } = req.body;
  const map = { review: 'Under Review', approve: 'Approved', reject: 'Rejected' };
  if (!map[decision]) throw httpError(422, 'decision must be review, approve or reject');
  if (decision === 'reject' && !reason?.trim()) throw httpError(422, 'Give a reason for rejecting');
  if (['Low', 'Medium', 'High'].includes(priority)) r.priority = priority;
  r.status = map[decision];
  if (decision === 'reject') { r.rejectionReason = reason; r.assignedCollector = null; r.taskStatus = undefined; }
  r.statusHistory.push({ status: r.status, note: reason || undefined, by: req.user.id });
  await r.save();
  if (decision !== 'review') {
    await notifyUser(r.citizen, {
      type: decision === 'approve' ? 'complaint_approved' : 'complaint_rejected',
      title: decision === 'approve' ? 'Complaint approved' : 'Complaint rejected',
      message: decision === 'approve' ? `${r.complaintId} was verified and will be scheduled for collection` : `${r.complaintId} was rejected: ${reason}`,
      link: `/citizen/complaints/${r.id}`,
    });
  }
  res.json({ report: r });
});

export const assignReport = asyncHandler(async (req, res) => {
  const r = await WasteReport.findById(req.params.id);
  if (!r) throw httpError(404, 'Complaint not found');
  if (!['Approved', 'Assigned'].includes(r.status) || r.taskStatus === 'In Progress') throw httpError(400, 'Only approved complaints that have not started can be assigned');
  const collectorId = oid(req.body.collectorId);
  if (!collectorId) throw httpError(422, 'Valid collectorId is required');
  const c = await User.findOne({ _id: collectorId, role: 'collector', isActive: true });
  if (!c) throw httpError(404, 'Active collector not found');
  r.assignedCollector = c.id; r.status = 'Assigned'; r.taskStatus = 'Assigned';
  r.statusHistory.push({ status: 'Assigned', note: `Assigned to ${c.name}`, by: req.user.id });
  await r.save();
  await notifyUser(c.id, { type: 'collector_assigned', title: 'New collection task', message: `${r.complaintId} (${r.category}) was assigned to you`, link: `/collector/tasks/${r.id}` });
  await notifyUser(r.citizen, { type: 'collector_assigned', title: 'Collector assigned', message: `${c.name} will collect ${r.complaintId}`, link: `/citizen/complaints/${r.id}` });
  res.json({ report: r });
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
      activeCollections: (s.Assigned || 0) + (s['In Progress'] || 0), completed: s.Completed || 0, rejected: s.Rejected || 0,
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
  if (collectorId !== undefined) {
    const cid = oid(collectorId);
    if (!cid || !(await User.exists({ _id: cid, role: 'collector' }))) throw httpError(404, 'Collector not found');
    p.assignedCollector = cid;
  }
  await p.save();
  await notifyUser(p.citizen, { type: 'pickup_update', title: `Pickup ${p.status.toLowerCase()}`, message: p.scheduledDate ? `Scheduled for ${p.scheduledDate.toDateString()}` : 'Your pickup request was updated', link: '/citizen/pickups' });
  res.json({ pickup: p });
});

export const systemStatus = (req, res) => res.json({
  storage: cloudinaryConfigured() ? 'cloudinary' : 'local',
  ai: aiStatus(),
  binSimulator: process.env.SIMULATE_BINS !== 'false',
  geocoder: 'OpenStreetMap Nominatim',
  socket: true,
});
