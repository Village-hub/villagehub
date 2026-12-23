#!/usr/bin/env node
/**
 * Abuse-hardening smoke test (PREPROD_PLAN PR-2). Requires a running dev server:
 *
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   npm run db:migrate:local        (migration 0007 creates rate_limits)
 *   node scripts/smoke-security.mjs
 *
 * Covers the PR-2 hardening bundle: security headers on Worker-rendered responses, the same-origin
 * check for state-changing POSTs, malformed-cookie hardening (parseCookies URIError), /api/health,
 * and the D1 fixed-window rate limiter - per-IP /submit cap, per-IP magic-link cap, site-wide daily
 * magic-link cap.
 *
 * Per-IP buckets are exercised by spoofing X-Forwarded-For: locally wrangler dev sends no client-IP
 * headers at all (clientIp() → null → per-IP limits inert), so the suite fakes them to prove the
 * limiter works. In production Cloudflare always sets CF-Connecting-IP first, so origin-direct XFF
 * spoofing cannot rotate buckets (see src/worker/lib/rate-limit.js).
 *
 * Assumes Decision-4 default thresholds - RATE_LIMIT_* unset in .dev.vars: submit 10/hr/IP, magic-link
 * 5/hr/IP + 200/day global. scripts/reset-smoke-security.sql runs before AND after the suite so
 * rate-limit state never leaks into other suites (CI runs them alphabetically; smoke-village comes
 * last and must start with clean counters).
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { request as nodeRequest } from 'node:http';
import { execSync } from 'node:child_process';
import { villagePrefix } from './village-address.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const VILLAGE_HOST = process.env.VILLAGE_HOST || 'tideswell.localhost';
const RESET_SQL = join(dirname(fileURLToPath(import.meta.url)), 'reset-smoke-security.sql');

const base = new URL(BASE);
const PORT = Number(base.port || (base.protocol === 'https:' ? 443 : 80));

/** fetch-alike for village-subdomain hosts - same DNS-override pattern as smoke-village.mjs. */
function vfetch(pathname, { host = VILLAGE_HOST, method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = nodeRequest(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path: villagePrefix(host) + pathname,
        method,
        headers,
        // Node 24 calls custom lookups with all:true - must return an address array.
        lookup: (_hostname, _options, callback) => callback(null, [{ address: '127.0.0.1', family: 4 }]),
      },
      (res) => {
        const chunks = [];
        res.setEncoding('utf8');
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: async () => chunks.join('') }));
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

let pass = 0;
let fail = 0;
function check(name, cond) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.error(`  FAIL  ${name}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wipe rate-limit + smoke-test state so every run is deterministic and later suites are unaffected. */
function runReset() {
  try {
    execSync(`npx wrangler d1 execute village-hub-db --local --file "${RESET_SQL}"`, { stdio: 'ignore' });
    return true;
  } catch {
    console.warn('  ...   WARNING: could not reset rate-limit state via wrangler');
    return false;
  }
}

// --- wait for the dev server to be ready -----------------------------------
let up = false;
for (let i = 0; i < 15 && !up; i++) {
  try {
    const res = await fetch(`${BASE}/`, { signal: AbortSignal.timeout(3000) });
    if (res.status === 200) up = true;
  } catch {
    await sleep(2000);
  }
}
if (!up) {
  console.error(`Dev server not reachable at ${BASE}. Start it with:\n  npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1`);
  process.exit(1);
}
console.log(`Server ready at ${BASE}; village host: ${VILLAGE_HOST}`);

runReset(); // deterministic start - a previous crashed run must not skew the exact-boundary checks below

try {
  // --- 1. security headers on Worker-rendered responses ------------------------
  console.log('\n--- 1. security headers (CSP / nosniff / Referrer-Policy) ---');
  {
    const res = await fetch(`${BASE}/`);
    const csp = res.headers.get('content-security-policy') || '';
    check("apex landing sends CSP with default-src 'self'", csp.includes("default-src 'self'"));
    check("CSP blocks framing (frame-ancestors 'none')", csp.includes("frame-ancestors 'none'"));
    check('X-Content-Type-Options: nosniff', res.headers.get('x-content-type-options') === 'nosniff');
    check('Referrer-Policy: strict-origin-when-cross-origin', (res.headers.get('referrer-policy') || '') === 'strict-origin-when-cross-origin');
    const v = await vfetch('/');
    check('village host sends the same security headers', (v.headers['content-security-policy'] || '').includes("default-src 'self'") && v.headers['x-content-type-options'] === 'nosniff');
  }

  // --- 2. no-store on session-dependent HTML ----------------------------------
  console.log('\n--- 2. Cache-Control: no-store on session-dependent HTML ---');
  {
    const res = await fetch(`${BASE}/manage`);
    check('/manage sends Cache-Control: no-store', (res.headers.get('cache-control') || '').includes('no-store'));
  }

  // --- 3. same-origin check on state-changing POSTs -----------------------------
  console.log('\n--- 3. origin check on state-changing POSTs ---');
  {
    const evil = await fetch(`${BASE}/api/auth/request-link`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
    check('cross-origin Origin → 403', evil.status === 403);
    const nullOrigin = await fetch(`${BASE}/api/auth/request-link`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' }, body: '{}' });
    check("Origin: null (sandboxed iframe) → 403", nullOrigin.status === 403);
    const evilVillage = await vfetch('/submit', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'title=x' });
    check('cross-origin POST to a village host → 403', evilVillage.status === 403);
    // Absent Origin = non-browser client (curl / smoke suites) - gate stays open; the handler's own
    // validation answers. Empty email fails validation with 400 WITHOUT touching rate-limit counters.
    const noOrigin = await fetch(`${BASE}/api/auth/request-link`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    check('no Origin header passes the gate (handler validates email → 400)', noOrigin.status === 400);
    const sameOrigin = await fetch(`${BASE}/api/auth/request-link`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base.origin }, body: '{}' });
    check('same-origin Origin passes the gate (→ 400 for empty email)', sameOrigin.status === 400);
  }

  // --- 4. malformed cookie hardening ------------------------------------------
  console.log('\n--- 4. malformed %-escape in Cookie header no longer 500s ---');
  {
    const res = await fetch(`${BASE}/manage`, { headers: { cookie: 'vh_session=%E0%A4%A' } });
    check('GET /manage with malformed cookie → 200 login page (not 500)', res.status === 200);
    const v = await vfetch('/', { headers: { cookie: 'vh_session=%E0%A4%A; other=%%%' } });
    check('village host with malformed cookie → 200', v.status === 200);
  }

  // --- 5. /api/health probe ---------------------------------------------------
  console.log('\n--- 5. /api/health ---');
  {
    const res = await fetch(`${BASE}/api/health`);
    const json = await res.json().catch(() => null);
    check('/api/health → { ok: true, version }', res.status === 200 && json?.ok === true && typeof json?.version === 'string');
  }

  // --- 6. /submit per-IP hourly cap (Decision 4: 10/hr) ---------------------------
  console.log('\n--- 6. /submit per-IP hourly cap (default 10/hr) ---');
  {
    const ts = Date.now();
    let firstBlocked = null;
    for (let i = 0; i < 12; i++) {
      const form = new URLSearchParams({ mode_0: 'arrange', title: `Smoke security probe ${ts}-${i}`, description: 'smoke-security.mjs flood', url: '' });
      const res = await vfetch('/submit', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '10.0.0.7' }, body: form.toString() });
      if (res.status === 429 && firstBlocked === null) firstBlocked = i + 1; // 1-based call number
    }
    check('flood from one IP is capped at exactly 10 accepted posts', firstBlocked === 11);
    // Per-IP limits only enforce when the client IP is KNOWN - no XFF → not limited (local dev stays usable).
    const anon = await vfetch('/submit', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ mode_0: 'arrange', title: `Smoke security probe ${ts}-anon`, description: '', url: '' }).toString() });
    check('POST without any IP header is not rate-limited (local dev stays usable)', anon.status === 200);
    // A different spoofed IP gets its own fresh budget - buckets are per-IP, not global.
    const other = await vfetch('/submit', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '10.0.0.8' }, body: new URLSearchParams({ mode_0: 'arrange', title: `Smoke security probe ${ts}-other`, description: '', url: '' }).toString() });
    check('a different IP gets its own fresh budget', other.status === 200);
  }

  // --- 7. magic-link per-IP hourly cap (Decision 4: 5/hr/IP) -----------------------
  console.log('\n--- 7. magic-link per-IP hourly cap (default 5/hr/IP) ---');
  {
    const ts = Date.now();
    const statuses = [];
    for (let i = 0; i < 7; i++) {
      // Unique emails keep the pre-existing per-email 60s cooldown out of this check.
      const res = await fetch(`${BASE}/api/auth/request-link`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.1.7' }, body: JSON.stringify({ email: `smoke-sec-ip-${ts}-${i}@example.org` }) });
      statuses.push(res.status);
    }
    check('first 5 link requests from one IP succeed, 6th is 429', statuses.slice(0, 5).every((s) => s === 200) && statuses[5] === 429);
  }

  // --- 8. site-wide daily magic-link cap (Decision 4: ~200/day) --------------------
  console.log('\n--- 8. site-wide daily magic-link cap (default 200/day) ---');
  runReset(); // clean counters so the exhaustion boundary below is exact
  {
    const ts = Date.now();
    const LIMIT = 200; // Decision-4 default; assumes RATE_LIMIT_LINK_PER_DAY_GLOBAL unset in .dev.vars
    let firstBlocked = null;
    for (let i = 0; i < LIMIT + 51; i++) {
      // Unique IP per call keeps the per-IP bucket inert - only the global counter grows.
      const res = await fetch(`${BASE}/api/auth/request-link`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.1.${i}.7` }, body: JSON.stringify({ email: `smoke-sec-global-${ts}-${i}@example.org` }) });
      if (res.status === 429 && firstBlocked === null) firstBlocked = i + 1; // 1-based call number
    }
    check(`global cap blocks call #${LIMIT + 1} exactly`, firstBlocked === LIMIT + 1);
  }
} finally {
  runReset(); // leave clean counters for the suites that follow (CI runs smoke-village after this one)
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);