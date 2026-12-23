import mongoose from 'mongoose';
import Incident from '../models/Incident.js';
import SmartBin from '../models/SmartBin.js';
import { env } from '../config/env.js';
import { orderNearest } from '../utils/geo.js';
import { computeSlaState } from '../controllers/incidentController.js';

function mapIncident(i, now) {
  return {
    type: 'incident',
    id: String(i._id),
    code: i.code,
    primaryReportId: i.reports?.[0] ? String(i.reports[0]) : null,
    title: `${i.category} · ${i.reportCount || 1} report${(i.reportCount || 1) === 1 ? '' : 's'}`,
    category: i.category,
    priority: i.priority,
    priorityScore: i.priorityScore || 0,
    status: i.status,
    taskStatus: i.taskStatus,
    lat: i.geo?.coordinates?.[1] ?? null,
    lng: i.geo?.coordinates?.[0] ?? null,
    address: i.address || '',
    distanceM: i.distanceM != null ? Math.round(i.distanceM) : null,
    reportCount: i.reportCount || 1,
    reopenCount: i.reopenCount || 0,
    sla: i.sla ? { dueAt: i.sla.dueAt, state: computeSlaState(i.sla, now) } : null,
  };
}

function mapBin(b) {
  const score = (b.fillPercentage >= 90 ? 30 : 20) + (b.fillPercentage - 80);
  return {
    type: 'bin',
    id: String(b._id),
    code: b.binId,
    title: `Bin ${b.binId} (${b.fillPercentage}%)`,
    priority: b.priority,
    priorityScore: score,
    fillPercentage: b.fillPercentage,
    lat: b.location?.lat ?? b.geo?.coordinates?.[1] ?? null,
    lng: b.location?.lng ?? b.geo?.coordinates?.[0] ?? null,
    address: b.location?.address || '',
    distanceM: b.distanceM != null ? Math.round(b.distanceM) : null,
    sla: null,
  };
}

export async function getCollectorQueue({ collectorId, lat = null, lng = null, now = new Date() }) {
  const collectorObjId = new mongoose.Types.ObjectId(collectorId);
  const incQuery = { assignedCollector: collectorObjId, status: { $in: ['Assigned', 'In Progress'] }, geoMissing: { $ne: true } };
  const binQuery = { assignedCollector: collectorObjId, fillPercentage: { $gte: 80 }, 'fault.state': 'none' };

  let incidents;
  let bins;
  if (lat !== null && lng !== null) {
    [incidents, bins] = await Promise.all([
      Incident.aggregate([
        { $geoNear: { near: { type: 'Point', coordinates: [lng, lat] }, distanceField: 'distanceM', spherical: true, key: 'geo', query: incQuery } },
        { $sort: { priorityScore: -1, distanceM: 1 } },
        { $limit: 100 },
        { $project: { code: 1, category: 1, priority: 1, priorityScore: 1, status: 1, taskStatus: 1, geo: 1, address: 1, reportCount: 1, reopenCount: 1, sla: 1, reports: { $slice: ['$reports', 1] }, distanceM: 1 } },
      ]),
      SmartBin.aggregate([
        { $geoNear: { near: { type: 'Point', coordinates: [lng, lat] }, distanceField: 'distanceM', spherical: true, key: 'geo', query: binQuery } },
        { $limit: 100 },
      ]),
    ]);
  } else {
    [incidents, bins] = await Promise.all([
      Incident.find(incQuery).sort({ priorityScore: -1 }).limit(100).lean(),
      SmartBin.find(binQuery).sort({ fillPercentage: -1 }).limit(100).lean(),
    ]);
  }

  const ungeolocatedDocs = await Incident.find({
    assignedCollector: collectorObjId,
    status: { $in: ['Assigned', 'In Progress'] },
    geoMissing: true,
  }).sort({ priorityScore: -1 }).limit(100).lean();

  const items = [
    ...incidents.map((i) => mapIncident(i, now)),
    ...bins.map(mapBin),
  ].sort((a, b) => (b.priorityScore - a.priorityScore) || ((a.distanceM ?? 0) - (b.distanceM ?? 0)));

  return {
    generatedAt: now.toISOString(),
    origin: lat !== null && lng !== null ? { lat, lng } : null,
    items,
    ungeolocated: ungeolocatedDocs.map((i) => mapIncident(i, now)),
  };
}

const coordStr = (p) => encodeURIComponent(`${p.lat},${p.lng}`);

export async function buildRoute({ collectorId, lat, lng, max = env.ROUTE_MAX_STOPS }) {
  const queue = await getCollectorQueue({ collectorId, lat, lng });
  const candidates = queue.items.filter((i) => i.lat !== null && i.lng !== null).slice(0, max);
  const ordered = orderNearest({ lat, lng }, candidates);

  const stops = ordered.map((s, idx) => ({
    seq: idx + 1,
    type: s.type,
    id: s.id,
    code: s.code,
    lat: s.lat,
    lng: s.lng,
    address: s.address,
    priority: s.priority,
  }));

  const legs = [];
  let legOrigin = { lat, lng };
  for (let i = 0; i < stops.length; i += 4) {
    const chunk = stops.slice(i, i + 4);
    const dest = chunk[chunk.length - 1];
    const waypoints = chunk.slice(0, -1);
    let url = `https://www.google.com/maps/dir/?api=1&origin=${coordStr(legOrigin)}&destination=${coordStr(dest)}`;
    if (waypoints.length) url += `&waypoints=${waypoints.map(coordStr).join('%7C')}`;
    url += '&travelmode=driving';
    legs.push({ stopSeqs: chunk.map((s) => s.seq), googleMapsUrl: url });
    legOrigin = dest;
  }

  return {
    origin: { lat, lng },
    stops,
    legs,
    gpxPath: `/api/collector/route.gpx?lat=${lat}&lng=${lng}&max=${max}`,
  };
}

const escXml = (s) => String(s || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

export function buildGpx(route) {
  const nowIso = new Date().toISOString();
  const wpts = route.stops
    .map((s) => `  <wpt lat="${s.lat}" lon="${s.lng}"><name>${escXml(`${s.seq}. ${s.code}`)}</name><desc>${escXml(s.address)}</desc></wpt>`)
    .join('\n');
  const rtepts = route.stops
    .map((s) => `    <rtept lat="${s.lat}" lon="${s.lng}"><name>${escXml(`${s.seq}. ${s.code}`)}</name></rtept>`)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="EcoTrack" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>EcoTrack route</name><time>${nowIso}</time></metadata>`,
    wpts,
    '  <rte>',
    '    <name>EcoTrack route</name>',
    rtepts,
    '  </rte>',
    '</gpx>',
  ].filter(Boolean).join('\n');
}
