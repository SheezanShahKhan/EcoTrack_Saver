import { simulateTick } from './binService.js';
export function startBinSimulator() {
  if (process.env.SIMULATE_BINS === 'false') return console.log('Bin simulator disabled');
  const ms = Number(process.env.SIM_INTERVAL_MS) || 30000;
  setInterval(() => simulateTick().catch((e) => console.error('Simulator error', e.message)), ms);
  console.log(`Bin simulator running every ${ms}ms (only affects bins flagged isSimulated)`);
}
