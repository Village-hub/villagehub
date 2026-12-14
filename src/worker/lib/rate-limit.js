/**
 * App-level rate limiting — D1 fixed-window counters (PREPROD_PLAN PR-2, Decision 4).
 *
 * Portable plain SQL behind the lib/db.js seam (EXIT_PLAN.md rule 1): no CF rules,
 * no KV bindings — just the same upsert-and-read pattern the per-email magic-link
 * cooldown already uses (routes/auth.js), generalised to arbitrary buckets.
 *
 * Thresholds are env-overridable so UAT traffic can tune them without a code change:
 *   RATE_LIMIT_SUBMIT_PER_HOUR        default 10   — /submit posts per IP, hourly window
 *   RATE_LIMIT_LINK_PER_HOUR_IP       default 5    — magic-link requests per IP, hourly window
 *   RATE_LIMIT_LINK_PER_DAY_GLOBAL    default 200  — magic-link requests site-wide, daily window
 * A limit of 0 (or any non-positive value) disables that bucket entirely.
 *
 * Per-IP buckets are only enforced when the client IP is KNOWN: behind Cloudflare
 * every proxied request carries CF-Connecting-IP; locally wrangler dev sends no IP
 * headers at all, so per-IP limits stay inert and the smoke suites keep working
 * unchanged. scripts/smoke-security.mjs exercises the limiter by spoofing
 * X-Forwarded-For (trusted only as a fallback — in production CF always sets the
 * connecting-IP header first, so origin-direct XFF spoofing cannot rotate buckets).
 */
import { run, getFirst } from './db.js';

const DEFAULT_SUBMIT_PER_HOUR = 10;
const DEFAULT_LINK_PER_HOUR_IP = 5;
const DEFAULT_LINK_PER_DAY_GLOBAL = 200;

/** Env override → positive integer limit; unset/invalid falls back, non-positive disables. */
function limitFromEnv(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

export function submitPerHour(env) {
  return limitFromEnv(env.RATE_LIMIT_SUBMIT_PER_HOUR, DEFAULT_SUBMIT_PER_HOUR);
}

export function linkPerHourIp(env) {
  return limitFromEnv(env.RATE_LIMIT_LINK_PER_HOUR_IP, DEFAULT_LINK_PER_HOUR_IP);
}

export function linkPerDayGlobal(env) {
  return limitFromEnv(env.RATE_LIMIT_LINK_PER_DAY_GLOBAL, DEFAULT_LINK_PER_DAY_GLOBAL);
}

/**
 * Client IP for rate-limit bucketing: CF-Connecting-IP (set by Cloudflare on every
 * proxied request), else the first X-Forwarded-For entry (correct behind a self-hosted
 * reverse proxy — EXIT_PLAN portability), else null. Null means "unknown": callers skip
 * per-IP enforcement rather than lumping all unknown clients into one shared bucket.
 *
 * wrangler dev sets CF-Connecting-IP to the loopback address on every local request, which
 * would collapse all local traffic into a single ::1 bucket and make XFF spoofing (used by
 * scripts/smoke-security.mjs) useless — so loopback/private connecting addresses are treated
 * as "unknown" and fall through to XFF. Behind Cloudflare in production the connecting IP is
 * always the client's public egress address, so this fallback never fires on the proxied path.
 */
function isLoopbackOrPrivate(ip) {
  let v = ip.toLowerCase().replace(/^\[|\]$/g, ''); // strip [::1]-style brackets
  if (v.startsWith('::ffff:')) v = v.slice(7); // IPv4-mapped (::ffff:127.0.0.1)
  if (v === '::1') return true;
  if (v.startsWith('fc') || v.startsWith('fd')) return true; // IPv6 ULA fc00::/7
  const m = v.match(/^(\d{1,3})\.(\d{1,3})\./);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 127 || a === 10) return true; // loopback / RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // link-local
  return false;
}

export function clientIp(request) {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf && cf.trim() && !isLoopbackOrPrivate(cf.trim())) return cf.trim();
  const xff = request.headers.get('x-forwarded-for');
  if (xff && xff.trim()) return xff.split(',')[0].trim();
  return null;
}

/** UTC fixed-window label: 'YYYY-MM-DDTHH' (hourly) or 'YYYY-MM-DD' (daily). */
function windowKey(granularity, now = Date.now()) {
  const iso = new Date(now).toISOString(); // '2026-12-14T09:30:00.000Z'
  return granularity === 'hour' ? iso.slice(0, 13) : iso.slice(0, 10);
}

/**
 * Count one hit against a bucket and report whether the caller is within the limit.
 * The increment is a single atomic upsert (D1 serialises writes — same race-safety
 * argument as ensureAutoOwner in lib/auth.js). limit <= 0 disables the check.
 * Returns { allowed, count } — count is the post-increment window total.
 */
export async function hitRateLimit(env, bucket, limit, granularity = 'hour') {
  if (!(limit > 0)) return { allowed: true, count: 0 };
  const key = windowKey(granularity);
  await run(
    env,
    `INSERT INTO rate_limits (bucket, window_key, count) VALUES (?, ?, 1)
     ON CONFLICT(bucket, window_key) DO UPDATE SET count = count + 1`,
    [bucket, key],
  );
  const row = await getFirst(env, `SELECT count AS n FROM rate_limits WHERE bucket = ? AND window_key = ?`, [bucket, key]);
  const count = Number(row?.n ?? 0);
  return { allowed: count <= limit, count };
}

/**
 * Opportunistic pruning of dead fixed-window counters (PREPROD_PLAN PR-3a; the cleanup
 * promised by the 0007_rate_limits.sql header). Rows are only ever read for the CURRENT
 * window key, so any row whose key sorts before today's daily key ('YYYY-MM-DD') is
 * unreachable: lexicographic compare drops yesterday's hourly keys ('2026-12-13T23' <
 * '2026-12-14') while keeping every of-today key (a longer string with an equal prefix
 * sorts after). Bounded via the portable `rowid IN (SELECT … LIMIT n)` form — rate_limits
 * has no id column, only the composite PK. Best-effort: never breaks the request path.
 */
export async function pruneStaleWindows(env) {
  try {
    await run(
      env,
      `DELETE FROM rate_limits WHERE rowid IN (
         SELECT rowid FROM rate_limits WHERE window_key < ? LIMIT 500
       )`,
      [windowKey('day')],
    );
  } catch {
    /* D1 unavailable — pruning is best-effort */
  }
}