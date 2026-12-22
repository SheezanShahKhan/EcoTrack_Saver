import crypto from 'crypto';
import { env } from '../config/env.js';
import { httpError } from '../utils/helpers.js';
import { classifyImage, demoResult, aiStatus } from './aiClassifier.js';
import { emitTo } from './socket.js';

const jobs = new Map();
const queue = [];
let running = 0;

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (job.expiresAt <= now) jobs.delete(id);
  }
}, 60000);
cleanupTimer.unref?.();

async function runNext() {
  if (running >= env.AI_MAX_CONCURRENCY || !queue.length) return;
  const item = queue.shift();
  if (!item) return;
  const job = jobs.get(item.jobId);
  if (!job) return runNext();

  running++;
  job.status = 'running';
  const file = item.file;
  item.file = null;

  try {
    let result;
    const { configured } = aiStatus();
    const hasKey = !!process.env.AI_API_KEY;
    if (!configured || !hasKey) {
      if (item.demo) {
        result = demoResult();
      } else {
        throw httpError(503, 'AI classification is not configured (missing AI_API_KEY or AI_API_URL)', 'AI_UNAVAILABLE', { demoAvailable: true });
      }
    } else {
      result = await classifyImage(file, { allowDemo: item.demo });
    }
    job.status = 'done';
    job.result = result;
    emitTo(`user:${job.userId}`, 'ai:result', { jobId: job.jobId, status: 'done', result });
  } catch (err) {
    job.status = 'failed';
    job.error = err.message;
    job.demoAvailable = !!(err.extra?.demoAvailable ?? err.demoAvailable ?? true);
    emitTo(`user:${job.userId}`, 'ai:result', {
      jobId: job.jobId,
      status: 'failed',
      error: job.error,
      demoAvailable: job.demoAvailable,
    });
  } finally {
    job.expiresAt = Date.now() + env.AI_JOB_TTL_SECONDS * 1000;
    running--;
    runNext();
  }
}

export function enqueue(userId, file, { demo = false } = {}) {
  if (queue.length >= env.AI_QUEUE_MAX) {
    throw httpError(429, 'AI classification queue is full. Try again shortly.', 'AI_QUEUE_FULL');
  }
  const jobId = crypto.randomBytes(16).toString('base64url');
  const job = {
    jobId,
    userId: String(userId),
    status: 'queued',
    result: undefined,
    error: undefined,
    demoAvailable: undefined,
    expiresAt: Date.now() + env.AI_JOB_TTL_SECONDS * 1000,
  };
  jobs.set(jobId, job);
  queue.push({ jobId, file, demo });
  const queuePosition = queue.length;
  queueMicrotask(() => runNext());
  return { jobId, status: 'queued', queuePosition };
}

export function getJob(jobId, userId) {
  const job = jobs.get(jobId);
  if (!job || job.userId !== String(userId) || job.expiresAt <= Date.now()) {
    return null;
  }
  return {
    jobId: job.jobId,
    status: job.status,
    ...(job.result !== undefined ? { result: job.result } : {}),
    ...(job.error !== undefined ? { error: job.error } : {}),
    ...(job.demoAvailable !== undefined ? { demoAvailable: job.demoAvailable } : {}),
  };
}

export function getQueueStats() {
  return { running, queued: queue.length };
}

export function clearJobs() {
  jobs.clear();
  queue.length = 0;
  running = 0;
}
