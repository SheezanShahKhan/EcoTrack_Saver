import SmartBin from '../models/SmartBin.js';
import { env } from '../config/env.js';

function countReversals(readings, deltaThreshold) {
  const deltas = [];
  for (let i = 1; i < readings.length; i++) {
    deltas.push(readings[i].v - readings[i - 1].v);
  }
  const sig = deltas.filter((d) => Math.abs(d) >= deltaThreshold);
  let reversals = 0;
  for (let i = 1; i < sig.length; i++) {
    if ((sig[i] > 0) !== (sig[i - 1] > 0)) reversals++;
  }
  return reversals;
}

export async function record(bin, v, now = new Date()) {
  if (bin.isSimulated) return { changed: false, state: bin.fault?.state || 'none' };
  const doc = await SmartBin.findById(bin._id).select('+recentReadings').lean();
  const readings = [...(doc?.recentReadings || []), { v, at: now }].slice(-12);

  const windowMs = env.BIN_OSC_WINDOW_MINUTES * 60000;
  const inWindow = readings.filter((r) => now - new Date(r.at) <= windowMs);
  const reversals = countReversals(inWindow, env.BIN_OSC_DELTA);

  const prevState = bin.fault?.state || 'none';
  if (reversals >= env.BIN_OSC_FLIPS) {
    bin.fault = {
      state: 'oscillating',
      reason: `${reversals} reversals >= ${env.BIN_OSC_DELTA} pts within ${env.BIN_OSC_WINDOW_MINUTES} min`,
      since: prevState === 'oscillating' ? bin.fault.since : now,
    };
  } else if (prevState === 'oscillating') {
    const tail = readings.slice(-6);
    if (tail.length >= 6 && countReversals(tail, env.BIN_OSC_DELTA) === 0) {
      bin.fault = { state: 'none', reason: undefined, since: undefined };
    }
  }

  await SmartBin.updateOne({ _id: bin._id }, { $set: { recentReadings: readings } });
  const nextState = bin.fault?.state || 'none';
  return { changed: prevState !== nextState, state: nextState, fault: bin.fault };
}
