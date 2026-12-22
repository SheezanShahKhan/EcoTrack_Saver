import Notification from '../models/Notification.js';
import PickupRequest from '../models/PickupRequest.js';
import User from '../models/User.js';
import WasteReport from '../models/WasteReport.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { notifyAdmins } from '../utils/notify.js';
import { parseLimit, decodeCursor, cursorFilter, nextCursor } from '../utils/pagination.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cur = decodeCursor(req.query.cursor, 'notifications');
  const q = { user: req.user.id };
  const cf = cursorFilter(cur);
  if (cf) Object.assign(q, cf);
  const [docs, unread] = await Promise.all([
    Notification.find(q).sort({ createdAt: -1, _id: -1 }).limit(limit + 1),
    Notification.countDocuments({ user: req.user.id, read: false }),
  ]);
  const { items, nextCursor: nc } = nextCursor(docs, limit, 'notifications');
  res.json({ notifications: items, unread, nextCursor: nc });
});
export const readAll = asyncHandler(async (req, res) => { await Notification.updateMany({ user: req.user.id, read: false }, { read: true }); res.json({ ok: true }); });
export const readOne = asyncHandler(async (req, res) => {
  await Notification.updateOne({ _id: req.params.id, user: req.user.id }, { read: true }); res.json({ ok: true });
});

export const createPickup = asyncHandler(async (req, res) => {
  const date = new Date(req.body.preferredDate);
  if (isNaN(date) || date < new Date(Date.now() - 86400000)) throw httpError(422, 'Choose a preferred date from today onwards');
  const pickup = await PickupRequest.create({ citizen: req.user.id, wasteType: req.body.wasteType, preferredDate: date, address: req.body.address, notes: req.body.notes });
  await notifyAdmins({ type: 'pickup_request', title: 'New pickup request', message: `${req.user.name} requested a ${pickup.wasteType} pickup`, link: '/admin/pickups' });
  res.status(201).json({ pickup });
});
export const myPickups = asyncHandler(async (req, res) => res.json({ pickups: await PickupRequest.find({ citizen: req.user.id }).sort('-createdAt').limit(200).populate('assignedCollector', 'name') }));

let statsMemo = null;
export const publicStats = asyncHandler(async (req, res) => {
  if (process.env.NODE_ENV !== 'test' && statsMemo && Date.now() - statsMemo.at < 60000) {
    return res.json(statsMemo.data);
  }
  const [citizens, collectors, reports, completed] = await Promise.all([
    User.countDocuments({ role: 'citizen' }), User.countDocuments({ role: 'collector' }),
    WasteReport.countDocuments(), WasteReport.countDocuments({ status: 'Completed' }),
  ]);
  const data = { citizens, collectors, reports, completed };
  statsMemo = { at: Date.now(), data };
  res.json(data);
});
