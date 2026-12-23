const PLACEHOLDER_SECRET = 'replace-with-a-long-random-string-min-32-chars';

const SPEC = {
  NODE_ENV: ['str', 'development'],
  PORT: ['int', 5000],
  MONGO_URI: ['str', ''],
  CLIENT_URL: ['list', ['http://localhost:5173']],
  SERVER_URL: ['str', 'http://localhost:5000'],
  TRUST_PROXY: ['proxy', false],

  JWT_SECRET: ['str', ''],
  JWT_EXPIRES_IN: ['str', '15m'],
  REFRESH_TOKEN_DAYS: ['int', 30],
  REFRESH_REUSE_GRACE_SECONDS: ['int', 10],
  COOKIE_SECURE: ['bool', false],
  COOKIE_SAMESITE: ['str', 'lax'],
  COOKIE_DOMAIN: ['str', ''],

  RATE_API_MAX: ['int', 1000],
  RATE_LOGIN_MAX: ['int', 10],
  RATE_REGISTER_MAX: ['int', 10],
  RATE_REFRESH_MAX: ['int', 60],
  RATE_UPLOAD_MAX: ['int', 20],
  RATE_COMPLETION_MAX: ['int', 30],
  RATE_AI_MAX: ['int', 30],
  RATE_GEO_MAX: ['int', 60],
  RATE_CAPTURE_TOKEN_MAX: ['int', 60],
  RATE_INGEST_MAX: ['int', 120],
  RATE_PUBLIC_MAX: ['int', 60],
  RATE_REOPEN_MAX: ['int', 10],
  RATE_LIMIT_TEST: ['bool', false],

  UPLOAD_MAX_BYTES: ['int', 8388608],
  IMAGE_MAX_EDGE: ['int', 1600],
  IMAGE_JPEG_QUALITY: ['int', 82],
  IMAGE_MAX_PIXELS: ['int', 40000000],
  CLOUDINARY_CLOUD_NAME: ['str', ''],
  CLOUDINARY_API_KEY: ['str', ''],
  CLOUDINARY_API_SECRET: ['str', ''],

  AI_PROVIDER: ['str', 'demo'],
  AI_API_URL: ['str', ''],
  AI_API_KEY: ['str', ''],
  AI_MAX_CONCURRENCY: ['int', 2],
  AI_QUEUE_MAX: ['int', 20],
  AI_JOB_TTL_SECONDS: ['int', 600],

  SIMULATE_BINS: ['bool', true],
  SIM_INTERVAL_MS: ['int', 30000],
  DEVICE_API_KEY: ['str', ''],
  LEGACY_DEVICE_KEY_ENABLED: ['bool', false],
  BIN_OSC_DELTA: ['int', 15],
  BIN_OSC_FLIPS: ['int', 3],
  BIN_OSC_WINDOW_MINUTES: ['int', 30],

  IMPOSSIBLE_TRAVEL_KMH: ['float', 200],
  IMPOSSIBLE_TRAVEL_WINDOW_MINUTES: ['float', 120],
  STALE_CAPTURE_MINUTES: ['int', 30],
  CAPTURE_CLOCK_SKEW_SECONDS: ['int', 120],
  CAPTURE_TOKEN_MODE: ['str', 'enforce'],
  CAPTURE_TOKEN_TTL_SECONDS: ['int', 600],
  CAPTURE_TOKEN_FIELD_TTL_HOURS: ['int', 24],

  NOTIFICATION_TTL_DAYS: ['int', 90],

  CLUSTER_RADIUS_M: ['int', 75],
  CLUSTER_WINDOW_DAYS: ['int', 14],
  COMPLETION_GEOFENCE_METERS: ['int', 150],
  GEOFENCE_MAX_ACCURACY_M: ['int', 100],
  GEOFENCE_ACCURACY_BONUS_M: ['int', 50],
  VERIFY_WINDOW_HOURS: ['int', 24],
  MAX_REOPENS: ['int', 2],
  TRIAGE_MIN_TRUSTED_REPORTS: ['int', 2],
  TRIAGE_CLUSTER_MIN_REPORTERS: ['int', 3],
  ROUTE_MAX_STOPS: ['int', 10],
  SLA_HOURS_HIGH: ['int', 24],
  SLA_HOURS_MEDIUM: ['int', 72],
  SLA_HOURS_LOW: ['int', 168],
  SLA_REOPEN_HOURS: ['int', 24],
  SLA_WARN_FRACTION: ['float', 0.75],
  SLA_CRITICAL_EXTRA_HOURS: ['int', 24],
  ENABLE_SCHEDULER: ['bool', true],
  SCHEDULER_CRON: ['str', '*/10 * * * *'],

  MAP_MAX_SPAN_DEGREES: ['float', 20],
  MAP_PAGE_LIMIT: ['int', 200],
  PAGE_DEFAULT_LIMIT: ['int', 50],
  PAGE_MAX_LIMIT: ['int', 200],

  GEOCODER_USER_AGENT: ['str', 'EcoTrack/1.0 (student project)'],
  GEOCODER_URL: ['str', 'https://nominatim.openstreetmap.org'],
  GEOCODE_WORKER: ['bool', false],
  NOMINATIM_MIN_INTERVAL_MS: ['int', 1100],
  GEOCODE_CACHE_TTL_DAYS: ['int', 30],
  GEOCODE_INLINE_WAIT_MS: ['int', 2500],

  SLA_PUBLIC_WINDOW_DAYS: ['int', 30],
  PUBLIC_CACHE_SECONDS: ['int', 60],
  PUBLIC_MIN_GROUP_SIZE: ['int', 5],
};

function parse(key) {
  const entry = SPEC[key];
  const raw = process.env[key];
  if (!entry) return raw;
  const [type, def] = entry;
  if (raw === undefined || raw === '') return def;
  if (type === 'int') {
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : def;
  }
  if (type === 'float') {
    const n = Number.parseFloat(raw);
    return Number.isFinite(n) ? n : def;
  }
  if (type === 'bool') return raw === 'true' || raw === '1';
  if (type === 'list') return raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (type === 'json') {
    try { return JSON.parse(raw); } catch { return def; }
  }
  if (type === 'proxy') {
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true') return true;
    if (/^\d+$/.test(raw.trim())) return Number.parseInt(raw.trim(), 10);
    const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
    return parts.length > 1 ? parts : raw.trim();
  }
  return raw;
}

export const env = new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? parse(key) : undefined),
});

export function assertEnv() {
  const errors = [];
  const isProd = process.env.NODE_ENV === 'production';
  const secret = process.env.JWT_SECRET || '';

  if (!secret) {
    if (isProd) errors.push('JWT_SECRET is missing. Copy .env.example to .env');
    else console.warn('Warning: JWT_SECRET is missing. Copy .env.example to .env');
  } else if (isProd && (secret.length < 32 || secret === PLACEHOLDER_SECRET)) {
    errors.push('JWT_SECRET must be at least 32 characters and not the .env.example placeholder in production');
  }

  if (isProd && !process.env.MONGO_URI) {
    errors.push('MONGO_URI is required in production');
  }

  if (isProd && !process.env.CLIENT_URL) {
    errors.push('CLIENT_URL is required in production');
  }

  if (String(env.COOKIE_SAMESITE).toLowerCase() === 'none' && !env.COOKIE_SECURE) {
    errors.push('COOKIE_SAMESITE=none requires COOKIE_SECURE=true');
  }

  if (errors.length) {
    throw new Error(errors.join('\n'));
  }
}
