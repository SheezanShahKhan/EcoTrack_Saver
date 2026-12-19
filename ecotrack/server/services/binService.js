import SmartBin from '../models/SmartBin.js';
import { emitTo } from './socket.js';
import { notifyAdmins } from '../utils/notify.js';

/** Applies a new fill reading, emits realtime updates and fires 80% / 90% alerts once per crossing. */
export async function applyReading(bin, fill) {
  const prev = bin.fillPercentage;
  bin.fillPercentage = Math.max(0, Math.min(100, Math.round(fill)));
  bin.lastUpdated = new Date();
  await bin.save();
  emitTo('role:admin', 'bin:update', bin);
  if (bin.assignedCollector) emitTo(`user:${bin.assignedCollector}`, 'bin:update', bin);
  if (prev < 90 && bin.fillPercentage >= 90) {
    await notifyAdmins({ type: 'bin_critical', title: `Bin ${bin.binId} is ${bin.fillPercentage}% full`, message: 'High priority: collection needed now.', link: '/admin/bins' });
  } else if (prev < 80 && bin.fillPercentage >= 80) {
    await notifyAdmins({ type: 'bin_alert', title: `Bin ${bin.binId} reached ${bin.fillPercentage}%`, message: 'Assign a collector before it overflows.', link: '/admin/bins' });
  }
  return bin;
}
export async function simulateTick() {
  const bins = await SmartBin.find({ isSimulated: true });
  for (const b of bins) await applyReading(b, b.fillPercentage + 1 + Math.random() * 7);
  return bins.length;
}
