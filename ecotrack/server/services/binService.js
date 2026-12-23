import SmartBin from '../models/SmartBin.js';
import { emitTo } from './socket.js';
import { notifyAdmins } from '../utils/notify.js';
import * as faultService from './faultService.js';

/** Applies a new fill reading, emits realtime updates and fires 80% / 90% alerts once per crossing. */
export async function applyReading(bin, fill) {
  const prev = bin.fillPercentage;
  bin.fillPercentage = Math.max(0, Math.min(100, Math.round(fill)));
  bin.lastUpdated = new Date();
  const faultRes = await faultService.record(bin, bin.fillPercentage);
  await bin.save();
  emitTo('role:admin', 'bin:update', bin);
  if (bin.assignedCollector) emitTo(`user:${bin.assignedCollector}`, 'bin:update', bin);
  if (bin.fault?.state !== 'oscillating') {
    if (prev < 90 && bin.fillPercentage >= 90) {
      await notifyAdmins({ type: 'bin_critical', title: `Bin ${bin.binId} is ${bin.fillPercentage}% full`, message: 'High priority: collection needed now.', link: '/admin/bins' });
    } else if (prev < 80 && bin.fillPercentage >= 80) {
      await notifyAdmins({ type: 'bin_alert', title: `Bin ${bin.binId} reached ${bin.fillPercentage}%`, message: 'Assign a collector before it overflows.', link: '/admin/bins' });
    }
  }
  if (faultRes.changed) {
    if (faultRes.state === 'oscillating') {
      await notifyAdmins({ type: 'bin_fault', title: `Bin ${bin.binId} sensor fault`, message: bin.fault.reason || 'Oscillating readings detected', link: '/admin/bins' });
    }
    emitTo('role:admin', 'bin:fault', { id: bin.id, binId: bin.binId, state: bin.fault.state, reason: bin.fault.reason, since: bin.fault.since });
  }
  return bin;
}
export async function simulateTick() {
  const bins = await SmartBin.find({ isSimulated: true });
  for (const b of bins) await applyReading(b, b.fillPercentage + 1 + Math.random() * 7);
  return bins.length;
}
