#!/usr/bin/env node
/**
 * Village subdomain smoke test (Phase 4). Requires a running dev server whose stdout is
 * captured to dev-server.log (the console mail provider prints magic links there):
 *
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   npm run db:seed          (so tideswell + sample events exist)
 *   node scripts/smoke-village.mjs
 *
 * Uses the *.localhost convention (lib/village.js). Browsers resolve every
 * <slug>.localhost to loopback natively, but Node does not (ENOTFOUND on Windows),
 * so village-host requests go through vfetch() below, which overrides DNS lookup
 * per-request via node:http - no hosts-file edits needed.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { request as nodeRequest } from 'node:http';
import { execSync } from 'node:child_process';
import { villagePrefix } from './village-address.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const VILLAGE_HOST = process.env.VILLAGE_HOST || 'tideswell.localhost';
const LOG = join(dirname(fileURLToPath(import.meta.url)), '..', 'dev-server.log');

const base = new URL(BASE);
const PORT = Number(base.port || (base.protocol === 'https:' ? 443 : 80));

/**
 * fetch-alike for village-subdomain hosts: resolves any hostname to loopback via a
 * custom DNS lookup, so <slug>.localhost works without OS-level resolution.
 * Returns { status, headers, text() } - enough for the checks below.
 */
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
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, text: async () => chunks.join('') }),
        );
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

// D1 access for state checks/seeding (same local DB the dev server uses) - same pattern as smoke-roles.mjs.
function d1(sql) {
  const out = execSync(`npx wrangler d1 execute village-hub-db --local --json --command "${sql}"`, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 16 * 1024 * 1024,
  });
  const start = out.indexOf('[');
  if (start === -1) return [];
  const parsed = JSON.parse(out.slice(start));
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  return entry?.results ?? [];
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

// --- 1. village subdomain renders the village page ----------------------------
{
  const res = await vfetch('/');
  const html = await res.text();
  check('village subdomain / renders 200 with village name', res.status === 200 && html.includes('Tideswell'));
  check('village visitors can sign in', html.includes('href="/derbyshire/tideswell/manage?home=1"') && html.includes('>Sign in</a>'));
  const landing = await fetch(BASE + '/?q=tideswell');
  check('directory search keeps sign-in visible', (await landing.text()).includes('href="/manage?home=1">Sign in</a>'));
  check('village page links to events + submit', html.includes('/events') && html.includes('/submit'));
  check('public village calendar shows today', html.includes('id="calendar"') && html.includes('aria-current="date"'));
  check('feed, calendar and full-width directory appear in reading order',
    /<div class="village-content">[\s\S]*?<\/div>\s*<aside [^>]*id="calendar"[\s\S]*?<\/aside>\s*<section id="directory"/.test(html));
  const december = await (await vfetch('/?month=2026-12')).text();
  check('village calendar navigates across years', december.includes('?month=2027-01#calendar') && december.includes('/events?month=2026-12'));
  check('invalid month falls back to today', (await (await vfetch('/?month=oops')).text()).includes('aria-current="date"'));
  // Regression: a non-standard Content-Type (e.g. application/html) makes browsers
  // DOWNLOAD the page instead of rendering it - curl/body checks alone won't catch that.
  check('HTML pages served as text/html (browsers render, not download)', (res.headers['content-type'] || '').startsWith('text/html'));

  // Decision 6 (migration 0010): villages.facebook_url renders on the village page when set.
  // Set it directly in D1 here - the settings endpoint that writes it is covered by
  // smoke-listings.mjs; this suite proves the render points (header + footer).
  execSync(`npx wrangler d1 execute village-hub-db --local --command "UPDATE villages SET facebook_url = 'https://www.facebook.com/tideswellpage' WHERE slug = '${VILLAGE_HOST.split('.')[0]}'"`, { stdio: 'ignore' });
  const fbHtml = await (await vfetch('/')).text();
  check('village page links its Facebook page when set', fbHtml.includes('<a href="https://www.facebook.com/tideswellpage"'));

  // Defence-in-depth: render points re-check stored values - a non-facebook host never navigates.
  execSync(`npx wrangler d1 execute village-hub-db --local --command "UPDATE villages SET facebook_url = 'javascript:alert(1)' WHERE slug = '${VILLAGE_HOST.split('.')[0]}'"`, { stdio: 'ignore' });
  const badFbHtml = await (await vfetch('/')).text();
  check('non-facebook stored URL is not rendered as a link', !badFbHtml.includes('javascript:alert'));

  // Leave the village clean for later runs and real local-dev browsing.
  execSync(`npx wrangler d1 execute village-hub-db --local --command "UPDATE villages SET facebook_url = '' WHERE slug = '${VILLAGE_HOST.split('.')[0]}'"`, { stdio: 'ignore' });
}

// --- 2. apex/localhost still serves the landing page --------------------------
{
  const res = await fetch(`${BASE}/`);
  const html = await res.text();
  check('apex host serves landing page (not a village)', res.status === 200 && html.includes('Every village deserves a hub'));
}

// --- 3. unknown village subdomain → friendly not-found ------------------------
{
  const res = await vfetch('/', { host: 'nowhere.localhost' });
  const html = await res.text();
  check('unknown village slug shows not-found page', res.status === 404 && html.includes('Village not found'));
}

for (const path of ['/missing', '/groups/missing', '/events/999999/ics.ics', '/events/manage/invalid', '/events/foo/1']) {
  const res = await vfetch(path);
  check(path + ' returns a real 404 with a village home link', res.status === 404 && (await res.text()).includes('Village home'));
}
for (const path of ['/post', '/submit', '/events/manage']) {
  const res = await vfetch(path, { method: 'OPTIONS' });
  check(path + ' refuses non-form methods', res.status === 405 && res.headers.allow.includes('POST'));
}
const malformed = await vfetch('/submit', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'bad' });
check('unreadable submission gives a friendly 400', malformed.status === 400 && (await malformed.text()).includes('Invalid form'));

// --- 4. events calendar + month navigation ----------------------------------
{
  const res = await vfetch('/events');
  const html = await res.text();
  check('/events renders calendar table', res.status === 200 && html.includes('<table'));
  check('mobile event list accompanies the calendar grid', html.includes('class="agenda"') && html.includes('Choose month'));
  // seeded events are upcoming; at least one should appear somewhere in the next months
  let foundEvent = false;
  for (const delta of [0, 1, 2]) {
    const d = new Date();
    d.setMonth(d.getMonth() + delta);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const m = await vfetch(`/events?month=${key}`);
    const mh = await m.text();
    if (mh.includes('Litter pick') || mh.includes('Coffee morning')) {
      const inline = await (await vfetch('/?month=' + key)).text();
      check('village calendar links event dates to the agenda', /href="#day-\d+"/.test(inline) && /href="\/derbyshire\/tideswell\/events\/\d+"/.test(inline));
      foundEvent = true;
      break;
    }
  }
  check('seeded events appear in the calendar', foundEvent);

  const bad = await vfetch('/events?month=not-a-month');
  check('invalid month param redirects to default (302)', bad.status === 302);
}

// --- 5. event detail + ICS download -----------------------------------------
{
  // find an event id from the calendar page links
  const cal = await vfetch('/events');
  const calHtml = await cal.text();
  const idMatch = calHtml.match(/\/events\/(\d+)/);
  check('calendar links to at least one event detail', Boolean(idMatch));
  if (idMatch) {
    const id = idMatch[1];
    const det = await vfetch(`/events/${id}`);
    const detHtml = await det.text();
    check('event detail page renders with .ics link', det.status === 200 && detHtml.includes('/ics.ics'));

    const ics = await vfetch(`/events/${id}/ics.ics`);
    const icsText = await ics.text();
    check('ICS download is a valid VCALENDAR', ics.status === 200 && icsText.includes('BEGIN:VCALENDAR') && icsText.includes('END:VCALENDAR'));

    const missing = await vfetch('/events/999999');
    check('missing event id → not-found page', missing.status === 404 && (await missing.text()).includes('Event not found'));
  }
}

// --- 6. /submit respects moderation_level (Tideswell is 'auto') ----------------
{
  const form = new URLSearchParams({ mode_0: 'arrange', title: `Smoke test listing ${Date.now()}`, description: 'Added by smoke-village.mjs', url: '' });
  const res = await vfetch('/submit', { method: 'POST', body: form.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const html = await res.text();
  check('POST /submit shows thank-you banner', res.status === 200 && html.includes('Thank you'));

  // Tideswell is moderation_level='auto' → submissions publish instantly (Phase 5 promise kept).
  // The moderated-queue path (pending → approve/reject) is covered by smoke-listings.mjs.
  // The new listing may sort beyond page one. Check the exact public card, not the search input.
  const title = form.get('title');
  const results = await vfetch('/?q=' + encodeURIComponent(title));
  const resultHtml = await results.text();
  check("submission to an 'auto' village appears immediately", results.status === 200 && resultHtml.includes('>' + title + '</a></h4>'));
}

// --- 7. identity wiring: sign in on a village subdomain without a role grant -----------
{
  const email = `smoke-village-${Date.now()}@example.org`;
  const before = logLen();
  await fetch(`${BASE}/api/auth/request-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const token = await freshTokens(before);
  check('magic link token captured for village sign-in', Boolean(token));
  if (!token) {
    console.error(`No token captured - is ${LOG} being written?`);
    process.exit(1);
  }

  // verify on the apex host (as a real user would: sign in once, use everywhere).
  // Issue #13 hardening: tokens are consumed via POST form-submit, not GET.
  const verifyRes = await fetch(`${BASE}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
    redirect: 'manual',
  });
  const cookies = verifyRes.headers.getSetCookie?.() ?? [];
  const session = cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('vh_session='));
  check('verify sets session cookie', verifyRes.status === 302 && Boolean(session));

  // the same session cookie must unlock /manage on the apex host...
  const dash = await fetch(`${BASE}/manage`, { headers: { cookie: session } });
  const dashHtml = await dash.text();
  check('session unlocks /manage dashboard', dash.status === 200 && dashHtml.includes('Signed in as'));

  // ...and the village page should greet the signed-in user
  const villageHome = await vfetch('/', { headers: { cookie: session } });
  const vh = await villageHome.text();
  const directory = await fetch(BASE + '/', { headers: { cookie: session } });
  check('signed-in directory shows Manage', (await directory.text()).includes('href="/manage">Manage</a>'));
  check('directory account navigation is private', directory.headers.get('cache-control')?.includes('no-store'));
  check('signed-in village shows Manage', vh.includes('>Manage</a>') && !vh.includes('>Sign in</a>'));
  check('village page shows signed-in state', villageHome.status === 200 && vh.includes('Signed in as'));

  await vfetch('/', { headers: { cookie: session } });
  check('repeat visits grant no membership', d1(`SELECT role FROM village_members m JOIN users u ON m.user_id=u.id WHERE u.email='${email}'`).length === 0);
}

// --- 8. PR-4 launch readiness: SEO/OG meta, feed discovery, .ics subscription link -------
{
  const home = await vfetch('/');
  const homeHtml = await home.text();
  check('village home carries canonical + Open Graph meta', homeHtml.includes('rel="canonical"') && homeHtml.includes('property="og:title"') && homeHtml.includes('property="og:description"'));
  // Feed discovery: layout() renders <link rel="alternate"> when feedHref is passed.
  check('village home advertises the RSS feed in <head>', homeHtml.includes('rel="alternate"') && homeHtml.includes('application/rss+xml'));

  const cal = await vfetch('/events');
  const calHtml = await cal.text();
  check('calendar page offers a visible .ics subscription link', calHtml.includes('href="/derbyshire/tideswell/events.ics"'));

  // Privacy route is host-agnostic - works on village subdomains too.
  const priv = await vfetch('/privacy');
  check('GET /privacy renders on village subdomains', priv.status === 200 && (await priv.text()).includes('Privacy notice'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
