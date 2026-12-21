import { MongoMemoryServer } from 'mongodb-memory-server';
import { spawn } from 'child_process';

const mongod = await MongoMemoryServer.create();
const uri = mongod.getUri();

let child;
let stopping = false;

async function shutdown(code = 1) {
  if (stopping) return;
  stopping = true;
  if (child && !child.killed) {
    child.kill('SIGTERM');
  }
  await mongod.stop();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(130));
process.on('SIGTERM', () => shutdown(143));

const env = {
  ...process.env,
  NODE_ENV: 'test',
  MONGO_URI: uri,
  JWT_SECRET: 'test-jwt-secret-48-chars-long-for-ecotrack-suite1',
  ENABLE_SCHEDULER: 'false',
  GEOCODE_WORKER: 'false',
  SIMULATE_BINS: 'false',
};

const args = ['--test', '--test-concurrency=1', ...(process.argv.slice(2).length ? process.argv.slice(2) : ['tests/'])];
child = spawn(process.execPath, args, { env, stdio: 'inherit' });

child.on('exit', async (code, signal) => {
  await mongod.stop();
  process.exit(signal ? 1 : (code ?? 1));
});
