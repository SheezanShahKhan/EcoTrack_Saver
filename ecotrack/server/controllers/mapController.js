import Incident, { INCIDENT_STATUSES } from '../models/Incident.js';
import WasteReport, { CATEGORIES, PRIORITIES, STATUSES } from '../models/WasteReport.js';
import SmartBin from '../models/SmartBin.js';
import { env } from '../config/env.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { bboxFilter, parseBbox } from '../utils/geo.js';
import { csvIn } from '../utils/sanitize.js';
import { parseLimit, decodeCursor, cursorFilter, nextCursor } from '../utils/pagination.js';

export const mapIncidents = asyncHandler(async (req, res) => {
  const bbox = parseBbox(req.query.bbox, env.MAP_MAX_SPAN_DEGREES);
  const limit = parseLimit(req.query.limit, env.MAP_PAGE_LIMIT, 500);
  const cur = decodeCursor(req.query.cursor, 'map:incidents');

  const q = { ...bboxFilter('geo', bbox) };
  if (req.user.role === 'collector') {
    q.assignedCollector = req.user.id;
    q.status = { $in: ['Assigned', 'In Progress'] };
  } else {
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
  }
  if (req.query.category !== undefined) {
    const f = csvIn(req.query.category, CATEGORIES);
    if (!f) throw httpError(422, 'Invalid category filter');
    q.category = f;
  }

  const cf = cursorFilter(cur);
  if (cf) Object.assign(q, cf);

  const docs = await Incident.find(q)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .select('code category status priority priorityScore reportCount geo address createdAt')
    .lean();

  const { items, nextCursor: nc } = nextCursor(docs, limit, 'map:incidents');
  res.json({
    items: items.map((d) => ({
      id: String(d._id),
      lat: d.geo?.coordinates?.[1],
      lng: d.geo?.coordinates?.[0],
      title: d.code,
      subtitle: `${d.category} · ${d.status} · ${d.reportCount} report(s)`,
      color: d.priority === 'High' ? '#DC2626' : d.status === 'Completed' ? '#16A34A' : '#F59E0B',
      status: d.status,
      priority: d.priority,
    })),
    truncated: !!nc,
    nextCursor: nc,
  });
});

export const mapReports = asyncHandler(async (req, res) => {
  const bbox = parseBbox(req.query.bbox, env.MAP_MAX_SPAN_DEGREES);
  const limit = parseLimit(req.query.limit, env.MAP_PAGE_LIMIT, 500);
  const cur = decodeCursor(req.query.cursor, 'map:reports');

  const q = { ...bboxFilter('geo', bbox) };
  if (req.query.status !== undefined) {
    const f = csvIn(req.query.status, STATUSES);
    if (!f) throw httpError(422, 'Invalid status filter');
    q.status = f;
  }
  if (req.query.category !== undefined) {
    const f = csvIn(req.query.category, CATEGORIES);
    if (!f) throw httpError(422, 'Invalid category filter');
    q.category = f;
  }
  if (req.query.priority !== undefined) {
    const f = csvIn(req.query.priority, PRIORITIES);
    if (!f) throw httpError(422, 'Invalid priority filter');
    q.priority = f;
  }

  const cf = cursorFilter(cur);
  if (cf) Object.assign(q, cf);

  const docs = await WasteReport.find(q)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .select('complaintId category status priority geo capture.address createdAt')
    .lean();

  const { items, nextCursor: nc } = nextCursor(docs, limit, 'map:reports');
  res.json({
    items: items.map((d) => ({
      id: String(d._id),
      lat: d.geo?.coordinates?.[1],
      lng: d.geo?.coordinates?.[0],
      title: d.complaintId,
      subtitle: `${d.category} · ${d.status}`,
      color: d.priority === 'High' ? '#DC2626' : d.status === 'Completed' ? '#16A34A' : '#F59E0B',
      status: d.status,
      priority: d.priority,
      link: `/admin/complaints/${d._id}`,
    })),
    truncated: !!nc,
    nextCursor: nc,
  });
});

export const mapBins = asyncHandler(async (req, res) => {
  const bbox = parseBbox(req.query.bbox, env.MAP_MAX_SPAN_DEGREES);
  const limit = parseLimit(req.query.limit, env.MAP_PAGE_LIMIT, 500);

  const q = { ...bboxFilter('geo', bbox) };
  if (req.user.role === 'collector') q.assignedCollector = req.user.id;

  const docs = await SmartBin.find(q)
    .sort({ fillPercentage: -1, _id: -1 })
    .limit(limit + 1)
    .select('binId name fillPercentage status priority geo location')
    .lean();

  const truncated = docs.length > limit;
  const items = docs.slice(0, limit).map((d) => ({
    id: String(d._id),
    lat: d.geo?.coordinates?.[1] ?? d.location?.lat,
    lng: d.geo?.coordinates?.[0] ?? d.location?.lng,
    title: d.binId,
    subtitle: `${d.fillPercentage}% · ${d.status}`,
    color: d.fillPercentage >= 90 ? '#DC2626' : d.fillPercentage >= 80 ? '#F59E0B' : '#16A34A',
    status: d.status,
    priority: d.priority,
  }));

  res.json({ items, truncated, nextCursor: null });
});
