import Incident, { INCIDENT_STATUSES } from '../models/Incident.js';
import WasteReport, { CATEGORIES, PRIORITIES } from '../models/WasteReport.js';
import { env } from '../config/env.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { str, oid, oneOf, csvIn, escapeRegex } from '../utils/sanitize.js';
import { parseLimit, decodeCursor, cursorFilter, nextCursor } from '../utils/pagination.js';
import * as workflow from '../services/workflow.js';

export function computeSlaState(sla, now = new Date()) {
  if (!sla?.dueAt || sla?.resolvedAt) return 'ok';
  const due = new Date(sla.dueAt).getTime();
  if (now.getTime() >= due) return 'breached';
  const start = sla.startAt ? new Date(sla.startAt).getTime() : due;
  const window = due - start;
  if (window > 0 && (now.getTime() - start) >= env.SLA_WARN_FRACTION * window) return 'warning';
  return 'ok';
}

export function toIncidentView(doc, now = new Date()) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete obj.reporters;
  if (obj.sla) {
    obj.sla = { ...obj.sla, state: computeSlaState(obj.sla, now) };
  }
  return obj;
}

export const listIncidents = asyncHandler(async (req, res) => {
  const q = {};
  if (req.query.status !== undefined) {
    const f = csvIn(req.query.status, INCIDENT_STATUSES);
    if (!f) throw httpError(422, 'Invalid status filter');
    q.status = f;
  }
  if (req.query.priority !== undefined) {
    const f = csvIn(req.query.priority, PRIORITIES);
    if (!f) throw httpError(422, 'Invalid priority filter');
    q.priority = f;
  }
  if (req.query.category !== undefined) {
    const f = csvIn(req.query.category, CATEGORIES);
    if (!f) throw httpError(422, 'Invalid category filter');
    q.category = f;
  }
  if (req.query.unassigned === 'true') q.assignedCollector = null;
  const search = str(req.query.q, 40);
  if (search) q.code = new RegExp(`^${escapeRegex(search)}`, 'i');

  let slaState;
  if (req.query.slaState !== undefined) {
    slaState = oneOf(req.query.slaState, ['ok', 'warning', 'breached']);
    if (!slaState) throw httpError(422, 'Invalid slaState filter');
  }

  const limit = parseLimit(req.query.limit);
  const cur = decodeCursor(req.query.cursor, 'admin:incidents');
  const cf = cursorFilter(cur);
  if (cf) Object.assign(q, cf);

  const docs = await Incident.find(q)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('assignedCollector', 'name phone')
    .lean();

  const { items, nextCursor: nc } = nextCursor(docs, limit, 'admin:incidents');
  const now = new Date();
  let incidents = items.map((d) => toIncidentView(d, now));
  if (slaState) {
    incidents = incidents.filter((i) => i.sla?.state === slaState);
  }
  res.json({ incidents, nextCursor: nc });
});

export const getIncident = asyncHandler(async (req, res) => {
  const inc = await Incident.findById(req.params.id).populate('assignedCollector', 'name phone').lean();
  if (!inc) throw httpError(404, 'Incident not found');
  const reports = await WasteReport.find({ _id: { $in: inc.reports || [] } })
    .sort('createdAt')
    .populate('citizen', 'name phone')
    .lean();
  res.json({ incident: toIncidentView(inc), reports });
});

export const review = asyncHandler(async (req, res) => {
  const updated = await workflow.reviewIncident(req.params.id, {
    decision: req.body.decision,
    reason: req.body.reason,
    priority: req.body.priority,
    by: req.user.id,
  });
  const pop = await Incident.findById(updated._id).populate('assignedCollector', 'name phone').lean();
  res.json({ incident: toIncidentView(pop) });
});

export const assign = asyncHandler(async (req, res) => {
  const collectorId = oid(req.body.collectorId);
  if (!collectorId) throw httpError(422, 'Valid collectorId is required');
  const { incident } = await workflow.assignIncident(req.params.id, { collectorId, by: req.user.id });
  const pop = await Incident.findById(incident._id).populate('assignedCollector', 'name phone').lean();
  res.json({ incident: toIncidentView(pop) });
});
