import Incident, { OPEN } from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { env } from '../config/env.js';
import { asyncHandler } from '../utils/helpers.js';

let memo = null;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return Math.round(sorted[Math.max(0, Math.min(sorted.length - 1, idx))] * 10) / 10;
}

function weekStartIso(d) {
  const dt = new Date(d);
  const day = dt.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

export const slaStats = asyncHandler(async (req, res) => {
  res.set('Cache-Control', `public, max-age=${env.PUBLIC_CACHE_SECONDS}`);
  if (process.env.NODE_ENV !== 'test' && memo && Date.now() - memo.at < env.PUBLIC_CACHE_SECONDS * 1000) {
    return res.json(memo.data);
  }

  const now = new Date();
  const windowDays = env.SLA_PUBLIC_WINDOW_DAYS;
  const since = new Date(now.getTime() - windowDays * 86400000);
  const minGroup = env.PUBLIC_MIN_GROUP_SIZE;

  const [reportsReceived, openedDocs, resolvedDocs, openDocs] = await Promise.all([
    WasteReport.countDocuments({ createdAt: { $gte: since } }),
    Incident.find({ firstReportAt: { $gte: since } }).select('firstReportAt area sla.resolvedAt').lean().limit(5000),
    Incident.find({ 'sla.resolvedAt': { $gte: since } }).select('sla category priority reopenCount area').lean().limit(5000),
    Incident.find({ status: { $in: OPEN } }).select('firstReportAt sla.dueAt').lean().limit(5000),
  ]);

  const hoursList = resolvedDocs
    .map((d) => (new Date(d.sla.resolvedAt) - new Date(d.sla.startAt || d.sla.resolvedAt)) / 3600000)
    .filter((h) => Number.isFinite(h) && h >= 0)
    .sort((a, b) => a - b);

  const compliantCount = resolvedDocs.filter((d) => d.sla?.dueAt && new Date(d.sla.resolvedAt) <= new Date(d.sla.dueAt)).length;
  const reopenedCount = resolvedDocs.filter((d) => (d.reopenCount || 0) > 0).length;

  const openAges = { '<24h': 0, '1-3d': 0, '3-7d': 0, '>7d': 0 };
  let openBreached = 0;
  for (const d of openDocs) {
    const ageH = (now - new Date(d.firstReportAt)) / 3600000;
    if (ageH < 24) openAges['<24h']++;
    else if (ageH < 72) openAges['1-3d']++;
    else if (ageH < 168) openAges['3-7d']++;
    else openAges['>7d']++;
    if (d.sla?.dueAt && now >= new Date(d.sla.dueAt)) openBreached++;
  }

  let suppressed = 0;

  const groupResolved = (keyFn) => {
    const map = new Map();
    for (const d of resolvedDocs) {
      const k = keyFn(d);
      if (!k) continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(d);
    }
    const out = [];
    for (const [name, list] of map.entries()) {
      if (list.length < minGroup) {
        suppressed++;
        continue;
      }
      const hrs = list
        .map((x) => (new Date(x.sla.resolvedAt) - new Date(x.sla.startAt || x.sla.resolvedAt)) / 3600000)
        .filter((h) => Number.isFinite(h) && h >= 0)
        .sort((a, b) => a - b);
      const comp = list.filter((x) => x.sla?.dueAt && new Date(x.sla.resolvedAt) <= new Date(x.sla.dueAt)).length;
      out.push({
        name,
        resolved: list.length,
        medianHours: percentile(hrs, 50),
        complianceRate: Math.round((comp / list.length) * 1000) / 1000,
      });
    }
    return out;
  };

  const areaMap = new Map();
  for (const d of openedDocs) {
    const a = d.area?.trim();
    if (!a) continue;
    if (!areaMap.has(a)) areaMap.set(a, { opened: 0, resolved: 0 });
    areaMap.get(a).opened++;
  }
  for (const d of resolvedDocs) {
    const a = d.area?.trim();
    if (!a) continue;
    if (!areaMap.has(a)) areaMap.set(a, { opened: 0, resolved: 0 });
    areaMap.get(a).resolved++;
  }
  const byArea = [];
  for (const [name, counts] of areaMap.entries()) {
    if (Math.max(counts.opened, counts.resolved) < minGroup) {
      suppressed++;
      continue;
    }
    byArea.push({ name, opened: counts.opened, resolved: counts.resolved });
  }

  const weekMap = new Map();
  for (const d of openedDocs) {
    const w = weekStartIso(d.firstReportAt);
    if (!weekMap.has(w)) weekMap.set(w, { weekStart: w, opened: 0, resolved: 0 });
    weekMap.get(w).opened++;
  }
  for (const d of resolvedDocs) {
    const w = weekStartIso(d.sla.resolvedAt);
    if (!weekMap.has(w)) weekMap.set(w, { weekStart: w, opened: 0, resolved: 0 });
    weekMap.get(w).resolved++;
  }

  const data = {
    generatedAt: now.toISOString(),
    windowDays,
    totals: {
      reportsReceived,
      incidentsOpened: openedDocs.length,
      incidentsResolved: resolvedDocs.length,
      openNow: openDocs.length,
      openBreached,
    },
    resolution: {
      medianHours: percentile(hoursList, 50),
      p90Hours: percentile(hoursList, 90),
      slaComplianceRate: resolvedDocs.length ? Math.round((compliantCount / resolvedDocs.length) * 1000) / 1000 : 0,
      reopenRate: resolvedDocs.length ? Math.round((reopenedCount / resolvedDocs.length) * 1000) / 1000 : 0,
    },
    slaTargetsHours: { High: env.SLA_HOURS_HIGH, Medium: env.SLA_HOURS_MEDIUM, Low: env.SLA_HOURS_LOW },
    openByAge: Object.entries(openAges).map(([bucket, count]) => ({ bucket, count })),
    byCategory: groupResolved((d) => d.category),
    byPriority: groupResolved((d) => d.priority),
    byArea,
    weekly: [...weekMap.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    suppressed,
  };

  memo = { at: Date.now(), data };
  res.json(data);
});
