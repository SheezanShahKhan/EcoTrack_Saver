import WasteReport from '../models/WasteReport.js';
import Collector from '../models/Collector.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { storeImage } from '../services/storage.js';
import { parseCapture } from '../utils/capture.js';
import { evaluateCapture, BLOCKING_FLAGS } from '../services/captureService.js';
import { notifyUser, notifyAdmins } from '../utils/notify.js';
import { emitTo } from '../services/socket.js';
import { collectorUpdateStatus } from '../services/workflow.js';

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
