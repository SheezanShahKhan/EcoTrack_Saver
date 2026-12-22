import cron from 'node-cron';
import { env } from '../config/env.js';
import { slaSweep, verificationSweep, clusterRepairSweep, reconcileSweep } from './slaService.js';

let task = null;
let running = false;
let lastSweepAt = null;

export async function runAll(now = new Date()) {
  if (running) return null;
  running = true;
  try {
    const sla = await slaSweep(now);
    const verification = await verificationSweep(now);
    const cluster = await clusterRepairSweep(now);
    const reconcile = await reconcileSweep();
    lastSweepAt = now.toISOString();
    return { sla, verification, cluster, reconcile };
  } finally {
    running = false;
  }
}

export function startScheduler() {
  if (!env.ENABLE_SCHEDULER || task) return false;
  if (!cron.validate(env.SCHEDULER_CRON)) {
    console.warn(`Invalid SCHEDULER_CRON "${env.SCHEDULER_CRON}", scheduler not started`);
    return false;
  }
  task = cron.schedule(env.SCHEDULER_CRON, () => {
    runAll().catch((err) => console.error('Scheduler error:', err));
  });
  return true;
}

export function stopScheduler() {
  if (task) {
    task.stop();
    task = null;
  }
}

export function getSchedulerStatus() {
  return {
    enabled: !!task,
    lastSweepAt,
  };
}
