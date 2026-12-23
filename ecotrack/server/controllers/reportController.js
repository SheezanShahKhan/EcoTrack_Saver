import WasteReport, { CATEGORIES, STATUSES } from '../models/WasteReport.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { storeImage } from '../services/storage.js';
import { classifyImage, aiStatus } from '../services/aiClassifier.js';
import { reverseGeocodeCached, enqueueGeocode, gridKey } from '../services/geocode.js';
import { notifyAdmins } from '../utils/notify.js';
import { parseCapture, geoFrom } from '../utils/capture.js';
import { evaluateCapture, consumeToken, BLOCKING_FLAGS } from '../services/captureService.js';
import { attachReport } from '../services/incidentService.js';
import { verifyReport } from '../services/completionService.js';
import { enqueue as enqueueAiJob, getJob as getAiJobById } from '../services/aiJobs.js';
import { str, oneOf, num } from '../utils/sanitize.js';
import { parseLimit, decodeCursor, cursorFilter, nextCursor } from '../utils/pagination.js';

const populate = [{ path: 'citizen', select: 'name email phone' }, { path: 'assignedCollector', select: 'name phone email' }];
const collectorPopulate = [{ path: 'citizen', select: 'name phone' }, { path: 'assignedCollector', select: 'name phone' }];

export const createReport = asyncHandler(async (req, res) => {
  const b = req.body;
  const clientRequestId = str(b.clientRequestId, 64);
  if (clientRequestId) {
    const existing = await WasteReport.findOne({ citizen: req.user.id, clientRequestId });
    if (existing) return res.status(200).json({ report: existing, replayed: true });
  }
  if (!req.file) throw httpError(400, 'A photo is required');
  if (!CATEGORIES.includes(b.category)) throw httpError(422, 'Choose a valid waste category');
  if (!b.description?.trim()) throw httpError(422, 'Description is required');
  const capture = parseCapture(b);
  if (capture.lat !== null && !capture.address) { // enqueue async geocode (no inline Nominatim call)
    capture.geocodeKey = gridKey(capture.lat, capture.lng).key;
    capture.addressPending = true;
    await enqueueGeocode({ lat: capture.lat, lng: capture.lng, userId: req.user.id });
  }
  const offlineQueued = b.offlineQueued === 'true';
  const tokRes = await consumeToken({
    raw: b.captureToken,
    userId: req.user.id,
    purpose: 'report',
    capturedAt: capture.capturedAt,
    offlineQueued,
  });
  const { flags } = await evaluateCapture({ userId: req.user.id, role: req.user.role, capture, sha256: req.file.sha256, offlineQueued });
  capture.flags = [...new Set([...flags, ...tokRes.flags])];
  capture.trust = tokRes.trust;
  if (tokRes.tokenId) capture.tokenId = tokRes.tokenId;
  capture.verified = capture.verified && !capture.flags.some((f) => BLOCKING_FLAGS.has(f)) && tokRes.attested;
  const photo = { ...(await storeImage(req.file, 'reports')), sha256: req.file.sha256, ...req.file.meta };
  const aiMode = ['live', 'demo'].includes(b.aiMode) ? b.aiMode : undefined;
  const report = await WasteReport.create({
    citizen: req.user.id, ...(clientRequestId ? { clientRequestId } : {}), category: b.category, description: b.description, photo, capture, geo: geoFrom(capture),
    ai: aiMode ? { category: b.aiCategory, confidence: b.aiConfidence ? Number(b.aiConfidence) : undefined, mode: aiMode, userConfirmed: b.aiCategory === b.category } : undefined,
    statusHistory: [{ status: 'Pending', note: 'Complaint submitted', by: req.user.id }],
  });
  try {
    await attachReport(report);
  } catch (err) {
    console.error('attachReport failed:', err);
    await WasteReport.updateOne({ _id: report._id }, { $set: { 'triage.notes': ['clustering-failed'] } });
  }
  const freshReport = await WasteReport.findById(report._id);
  await notifyAdmins({ type: 'complaint_submitted', title: 'New complaint', message: `${report.complaintId} (${report.category}) needs review`, link: '/admin/complaints' });
  const { notifyUser } = await import('../utils/notify.js');
  await notifyUser(req.user.id, { type: 'complaint_submitted', title: 'Complaint submitted', message: `${report.complaintId} is waiting for review`, link: `/citizen/complaints/${report.id}` });
  res.status(201).json({ report: freshReport || report });
});

export const myReports = asyncHandler(async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cur = decodeCursor(req.query.cursor, 'reports:mine');
  const q = { citizen: req.user.id };
  const status = oneOf(req.query.status, STATUSES);
  if (status) q.status = status;
  const cf = cursorFilter(cur);
  if (cf) Object.assign(q, cf);
  const docs = await WasteReport.find(q).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).populate(collectorPopulate);
  const { items, nextCursor: nc } = nextCursor(docs, limit, 'reports:mine');
  res.json({ reports: items, nextCursor: nc });
});

export const getReport = asyncHandler(async (req, res) => {
  const pop = req.user.role === 'collector' ? collectorPopulate : populate;
  const r = await WasteReport.findById(req.params.id).populate(pop).populate('statusHistory.by', 'name role');
  if (!r) throw httpError(404, 'Complaint not found');
  const { role, id } = req.user;
  const ok = role === 'admin' || (role === 'citizen' && r.citizen._id.toString() === id) || (role === 'collector' && r.assignedCollector?._id.toString() === id);
  if (!ok) throw httpError(403, 'You do not have access to this complaint');
  res.json({ report: r });
});

export const classify = asyncHandler(async (req, res) => {
  if (!req.file) throw httpError(400, 'Image is required');
  res.json(await classifyImage(req.file, { allowDemo: req.body.demo === 'true' }));
});

export const geoReverse = asyncHandler(async (req, res) => {
  const lat = num(req.query.lat), lng = num(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw httpError(400, 'Invalid coordinates');
  }
  res.json(await reverseGeocodeCached({ lat, lng, userId: req.user.id }));
});

export const aiInfo = (req, res) => res.json(aiStatus());

export const createAiJob = asyncHandler(async (req, res) => {
  if (!req.file) throw httpError(400, 'Image is required');
  const job = enqueueAiJob(req.user.id, req.file, { demo: req.body.demo === 'true' });
  res.status(202).json(job);
});

export const getAiJob = asyncHandler(async (req, res) => {
  const job = getAiJobById(req.params.id, req.user.id);
  if (!job) throw httpError(404, 'AI job not found');
  res.json(job);
});

export const verify = asyncHandler(async (req, res) => {
  const report = await verifyReport({
    reportId: req.params.id,
    citizenId: req.user.id,
    action: req.body.action,
    reason: req.body.reason,
    file: req.file,
  });
  res.json({ report });
});
