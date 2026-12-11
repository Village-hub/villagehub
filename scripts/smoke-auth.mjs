#!/usr/bin/env node
/**
 * Auth flow smoke test (Phase 3). Requires a running dev server whose stdout is
 * captured to dev-server.log (the console mail provider prints magic links there):
 *
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   node scripts/smoke-auth.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const LOG = join(dirname(fileURLToPath(import.meta.url)), '..', 'dev-server.log');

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
console.log(`Server ready at ${BASE}`);

// Encoding-aware log read: Windows PowerShell 5.1 redirects stdout as UTF-16LE *with BOM*; reading
// those bytes as utf8 yields NUL-interleaved text in which the token regex never matches. Detect the
// BOM and decode accordingly so scraping works under either redirection style.
function readLog() {
  if (!existsSync(LOG)) return '';
  const buf = readFileSync(LOG);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le').slice(1); // drop BOM char
  return buf.toString('utf8');
}

const logLen = () => readLog().length;
async function freshTokens(sinceLen) {
  for (let i = 0; i < 5; i++) {
    await sleep(700);
    if (!existsSync(LOG)) continue;
    const fresh = readLog().slice(sinceLen);
    const tokens = [...fresh.matchAll(/verify\?token=([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    if (tokens.length) return tokens.at(-1);
  }
  return null;
}

// --- 1. anonymous /manage shows the login form ------------------------------
{
  const res = await fetch(`${BASE}/manage`);
  const html = await res.text();
  check('anonymous /manage renders login form (200)', res.status === 200 && html.includes('/api/auth/request-link'));
  // Regression: a non-standard Content-Type makes browsers DOWNLOAD the page instead
  // of rendering it — body/status checks alone won't catch that.
  check('login page served as text/html', (res.headers.get('content-type') || '').startsWith('text/html'));
}

// --- 2. request-link (JSON) creates a token --------------------------------
{
  const email = `smoke-${Date.now()}@example.org`;
  const before = logLen();
  const res = await fetch(`${BASE}/api/auth/request-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const body = await res.json().catch(() => null);
  check('request-link (JSON) returns 200 {ok:true}', res.status === 200 && body?.ok === true);

  // cooldown: immediate second request for the same email → 429
  const again = await fetch(`${BASE}/api/auth/request-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  check('cooldown rejects second request within 60s (429)', again.status === 429);

  // invalid email → 400
  const bad = await fetch(`${BASE}/api/auth/request-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email' }),
  });
  check('invalid email rejected (400)', bad.status === 400);

  // --- 3. verify consumes the token, sets session cookie, lands on dashboard --
  const token = await freshTokens(before);
  check('magic link token found in dev-server.log', Boolean(token));
  if (!token) {
    console.error(`No token captured — is ${LOG} being written? (start wrangler dev with output redirection)`);
    process.exit(1);
  }

  // Issue #13 hardening: GET verify renders a confirmation interstitial; the token is
  // consumed by POSTing it back (form-encoded), exactly as the interstitial form does.
  const verifyRes = await fetch(`${BASE}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
    redirect: 'manual',
  });
  const cookies = verifyRes.headers.getSetCookie?.() ?? [];
  const session = cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('vh_session='));
  check('verify redirects (302) to /manage with session cookie', verifyRes.status === 302 && Boolean(session));

  const dash = await fetch(`${BASE}/manage`, { headers: { cookie: session } });
  const dashHtml = await dash.text();
  check(
    'session cookie unlocks dashboard ("Signed in as" + sign-out form)',
    dash.status === 200 && dashHtml.includes('Signed in as') && dashHtml.includes('/api/auth/logout'),
  );

  // --- 4. token is single-use ------------------------------------------------
  const reuse = await fetch(`${BASE}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
    redirect: 'manual',
  });
  check('replaying a consumed token fails (400)', reuse.status === 400);

  // --- 4b. issue #13: GET never consumes — prefetching the link leaves it usable --
  {
    const emailG = `smoke-get-${Date.now()}@example.org`;
    await fetch(`${BASE}/api/auth/request-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: emailG }),
    });
    const tokenG = await freshTokens(before);
    if (tokenG) {
      // Simulate a link-scanner prefetching the magic link via GET, twice.
      const g1 = await fetch(`${BASE}/api/auth/verify?token=${encodeURIComponent(tokenG)}`, { redirect: 'manual' });
      const g2 = await fetch(`${BASE}/api/auth/verify?token=${encodeURIComponent(tokenG)}`, { redirect: 'manual' });
      check('GET verify renders interstitial without consuming (200 both times)', g1.status === 200 && g2.status === 200);
      // The deliberate POST still works afterwards — the token survived the prefetch.
      const post = await fetch(`${BASE}/api/auth/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tokenG }),
        redirect: 'manual',
      });
      check('token still consumable via POST after GET prefetches', post.status === 302);
    } else {
      check('GET-prefetch resilience (no token captured)', false);
    }
  }

  // --- 5. tampered session cookie is rejected ----------------------------------
  const tampered = session.slice(0, -1) + (session.endsWith('a') ? 'b' : 'a');
  const tamperRes = await fetch(`${BASE}/manage`, { headers: { cookie: `vh_session=${tampered}` } });
  const tamperHtml = await tamperRes.text();
  check('tampered session cookie falls back to login page', tamperHtml.includes('/api/auth/request-link'));

  // --- 6. form-encoded POST path (no-JS login) ---------------------------------
  {
    const email2 = `smoke-form-${Date.now()}@example.org`;
    const res2 = await fetch(`${BASE}/api/auth/request-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `email=${encodeURIComponent(email2)}`,
      redirect: 'manual',
    });
    check('form-encoded request-link redirects to /manage?sent=1', res2.status === 302 && (res2.headers.get('location') || '').includes('/manage?sent=1'));
    const sent = await fetch(`${BASE}/manage?sent=1`);
    const sentHtml = await sent.text();
    check('sent banner shown on login page', sentHtml.includes('Check your inbox'));
  }

  // --- 7. logout clears the session ---------------------------------------------
  const loRes = await fetch(`${BASE}/api/auth/logout`, { method: 'POST', headers: { cookie: session }, redirect: 'manual' });
  check('logout redirects (302) to /', loRes.status === 302 && (loRes.headers.get('location') || '') === '/');
  const afterLogout = await fetch(`${BASE}/manage`, { headers: { cookie: 'vh_session=' } });
  const afterHtml = await afterLogout.text();
  check('cleared session shows login page again', afterHtml.includes('/api/auth/request-link'));
}

// --- 8. regression: unknown /api/* still 501s ---------------------------------
{
  const res = await fetch(`${BASE}/api/nope`);
  check('unknown /api route returns 501 JSON', res.status === 501);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);