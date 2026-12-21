import SmartBin from '../models/SmartBin.js';
import User from '../models/User.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { num, oid } from '../utils/sanitize.js';
import { applyReading, simulateTick } from '../services/binService.js';
import { notifyUser } from '../utils/notify.js';

export const listBins = asyncHandler(async (req, res) => {
  const q = req.user.role === 'collector' ? { assignedCollector: req.user.id } : {};
  res.json({ bins: await SmartBin.find(q).sort('-fillPercentage').limit(200).populate('assignedCollector', 'name') });
});
export const createBin = asyncHandler(async (req, res) => {
  const { binId, name, lat, lng, address, fillPercentage, isSimulated } = req.body;
  const latNum = num(lat), lngNum = num(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) throw httpError(422, 'Valid lat and lng are required');
  const fill = fillPercentage !== undefined ? num(fillPercentage) : 0;
  if (!Number.isFinite(fill) || fill < 0 || fill > 100) throw httpError(422, 'fillPercentage must be 0-100');
  const bin = await SmartBin.create({ binId, name, location: { lat: latNum, lng: lngNum, address }, fillPercentage: fill, isSimulated: isSimulated !== false });
  res.status(201).json({ bin });
});
export const assignBin = asyncHandler(async (req, res) => {
  const bin = await SmartBin.findById(req.params.id);
  if (!bin) throw httpError(404, 'Bin not found');
  const collectorId = oid(req.body.collectorId);
  if (!collectorId) throw httpError(422, 'Valid collectorId is required');
  const c = await User.findOne({ _id: collectorId, role: 'collector', isActive: true });
  if (!c) throw httpError(404, 'Active collector not found');
  bin.assignedCollector = c.id; await bin.save();
  await notifyUser(c.id, { type: 'collector_assigned', title: 'Bin collection assigned', message: `Empty bin ${bin.binId} (${bin.fillPercentage}% full)`, link: '/collector' });
  res.json({ bin: await bin.populate('assignedCollector', 'name') });
});
export const emptyBin = asyncHandler(async (req, res) => {
  const bin = await SmartBin.findById(req.params.id);
  if (!bin) throw httpError(404, 'Bin not found');
  if (req.user.role === 'collector' && String(bin.assignedCollector) !== req.user.id) throw httpError(403, 'This bin is not assigned to you');
  bin.assignedCollector = null;
  await applyReading(bin, 0);
  res.json({ bin });
});
export const simulate = asyncHandler(async (req, res) => res.json({ updated: await simulateTick() }));
/** Endpoint for real hardware: POST { binId, fillPercentage } with header x-device-key. */
export const ingest = asyncHandler(async (req, res) => {
  if (!process.env.DEVICE_API_KEY || req.headers['x-device-key'] !== process.env.DEVICE_API_KEY) throw httpError(401, 'Invalid device key');
  const bin = await SmartBin.findOne({ binId: String(req.body.binId || '').toUpperCase() });
  if (!bin) throw httpError(404, 'Unknown binId');
  const v = num(req.body.fillPercentage);
  if (!Number.isFinite(v) || v < 0 || v > 100) throw httpError(422, 'fillPercentage must be 0-100');
  bin.isSimulated = false; // real hardware has taken over this bin
  res.json({ bin: await applyReading(bin, v) });
});
