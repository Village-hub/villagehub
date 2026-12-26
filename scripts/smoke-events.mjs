#!/usr/bin/env node
/**
 * Phase 6 events & feeds smoke test. Requires a running dev server whose stdout is
 * captured to dev-server.log (the console mail provider prints magic links there):
 *
 *   npm run db:migrate:local          # migrations through 0006 must be applied first
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   node scripts/smoke-events.mjs      (or: npm run smoke:events)
 *
 * Covers the moderator-gated event CRUD UI (/events/manage on a village subdomain),
 * UK wall-time → UTC storage conversion for both BST and GMT dates, cross-village
 * scoping probes, and the two subscription feeds (/feed RSS, /events.ics aggregate).
 * Deterministic across runs: scripts/reset-smoke-events.sql wipes smoke state first.
 */
import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { request as nodeRequest } from 'node:http';
import { villagePrefix } from './village-address.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const LOG = join(ROOT, 'dev-server.log');
const base = new URL(BASE);
const PORT = Number(base.port || (base.protocol === 'https:' ? 443 : 80));

// Fixed smoke identities (all match the reset SQL's LIKE 'smoke-%@example.org' pattern).
const OWNER_EMAIL = 'smoke-eventsowner@example.org';
const EDITOR_EMAIL = 'smoke-eventeditor@example.org'; // granted editor role mid-run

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

// --- D1 access for state checks/seeding (same local DB the dev server uses) ----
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

// Migration precheck: the events table must exist (migration 0003).
try {
  d1(`SELECT COUNT(*) AS n FROM events`);
} catch {
  console.error('events table missing - run `npm run db:migrate:local` first (migration 0003_village_features.sql).');
  process.exit(1);
}

// Deterministic state: wipe smoke-events village child rows + magic-link history.
execSync(`npx wrangler d1 execute village-hub-db --local --file="${join(ROOT, 'scripts', 'reset-smoke-events.sql')}"`, { stdio: 'ignore' });

// --- helpers ------------------------------------------------------------------
/** fetch-alike for village-subdomain hosts (same DNS-override trick as smoke-village.mjs). */
function vfetch(pathname, { host = 'smokeevents.localhost', method = 'GET', headers = {}, body } = {}) {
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

async function signIn(email) {
  const before = logLen();
  await fetch(`${BASE}/api/auth/request-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const token = await freshTokens(before);
  if (!token) throw new Error(`no magic link captured for ${email} - is ${LOG} being written?`);
  // Issue #13 hardening: GET verify renders a confirmation interstitial; the token is
  // consumed by POSTing it back (form-encoded), exactly as the interstitial form does.
  const res = await fetch(`${BASE}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
    redirect: 'manual',
  });
  const cookies = res.headers.getSetCookie?.() ?? [];
  return cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('vh_session=')) || null;
}

async function postForm(path, cookie, fields, host = 'smokeevents.localhost') {
  const res = await vfetch(path, {
    host,
    method: 'POST',
    headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
  return { status: res.status, location: decodeURIComponent(res.headers.location || ''), text: await res.text() };
}

const villageId = Number(d1(`SELECT id FROM villages WHERE slug = 'smokeevents'`)[0]?.id ?? 0);
check('reset SQL seeded the smoke-events village', villageId > 0);
if (!villageId) process.exit(1);

// --- 1. moderator gating on /events/manage ---------------------------------------
{
  const anon = await vfetch('/events/manage');
  const anonHtml = await anon.text();
  check('anonymous GET /events/manage is refused', anon.status === 200 && anonHtml.includes('Only Village Owners and listing owners'));

  const ownerCookie = await signIn(OWNER_EMAIL);
  check('first signer gets a session', Boolean(ownerCookie));
  if (!ownerCookie) process.exit(1);

  const ownerList = await vfetch('/events/manage', { headers: { cookie: ownerCookie } });
  const ownerHtml = await ownerList.text();
  check('appointed owner sees the manage list (empty state)', ownerList.status === 200 && ownerHtml.includes('No events yet'));

  const editorCookie = await signIn(EDITOR_EMAIL);
  check('second signer gets a session', Boolean(editorCookie));
  if (!editorCookie) process.exit(1);

  // Grant the second identity the editor role through D1 directly - the grant endpoints
  // are covered by smoke:phase5; here we only need the role to exist for gating checks.
  const ownerUserId = Number(d1(`SELECT id FROM users WHERE email = '${OWNER_EMAIL}'`)[0]?.id ?? 0);
  const editorUserId = Number(d1(`SELECT id FROM users WHERE email = '${EDITOR_EMAIL}'`)[0]?.id ?? 0);
  check('both identities have users rows', ownerUserId > 0 && editorUserId > 0);

  // Before any grant, the plain signer is refused (no membership row yet).
  const refused = await vfetch('/events/manage', { headers: { cookie: editorCookie } });
  const refusedHtml = await refused.text();
  check('role-less signed-in user is refused', refused.status === 200 && refusedHtml.includes('Only Village Owners and listing owners'));

  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO village_members (village_id, user_id, role) VALUES (${villageId}, ${editorUserId}, 'editor')"`, { stdio: 'ignore' });
  const editorList = await vfetch('/events/manage', { headers: { cookie: editorCookie } });
  const editorHtml = await editorList.text();
  check('editor alone cannot publish events', editorList.status === 200 && editorHtml.includes('Only Village Owners and listing owners'));

  // Expose sessions to later sections (module-scope lets us keep one sign-in per identity).
  globalThis.__ownerCookie = ownerCookie;
  globalThis.__editorCookie = editorCookie;
}

// --- 2. event CRUD + UK↔UTC conversion ------------------------------------------
{
  const ownerCookie = globalThis.__ownerCookie;

  // Anonymous POST create is refused (gating applies to mutations too).
  const anonPost = await postForm('/events/manage', '', { title: 'Sneaky', starts_at: '2026-07-15T19:30' });
  check('anonymous POST create is refused', anonPost.status === 200 && anonPost.text.includes('Only Village Owners and listing owners'));

  // Validation guards (all non-destructive): missing title, invalid start, end-before-start.
  const noTitle = await postForm('/events/manage', ownerCookie, { title: '', starts_at: '2026-07-15T19:30' });
  check('empty title is refused (PRG err=title-required)', noTitle.status === 302 && noTitle.location.includes('err=title-required'));

  const badStart = await postForm('/events/manage', ownerCookie, { title: 'Bad start', starts_at: '' });
  check('missing start time is refused (err=starts-invalid)', badStart.status === 302 && badStart.location.includes('err=starts-invalid'));

  const reversed = await postForm('/events/manage', ownerCookie, { title: 'Reversed', starts_at: '2026-07-15T19:30', ends_at: '2026-07-15T18:00' });
  check('end before start is refused (err=ends-before-starts)', reversed.status === 302 && reversed.location.includes('err=ends-before-starts'));

  // BST date (Europe/London = UTC+1 in July): naive wall time must store as UTC-1h.
  const bst = await postForm('/events/manage', ownerCookie, { title: 'BST probe event', starts_at: '2026-07-15T19:30', ends_at: '2026-07-15T22:00', location: 'Village Hall' });
  check('BST create redirects to the list with msg=created', bst.status === 302 && bst.location.includes('msg=created'));
  const bstRow = d1(`SELECT starts_at, ends_at FROM events WHERE title = 'BST probe event' AND village_id = ${villageId}`)[0];
  check('BST wall time stored as UTC (19:30 BST → 18:30Z)', bstRow?.starts_at === '2026-07-15 18:30:00');
  check('BST end stored as UTC (22:00 BST → 21:00Z)', bstRow?.ends_at === '2026-07-15 21:00:00');

  // GMT date (Europe/London = UTC+0 in January): wall time must store unchanged.
  const gmt = await postForm('/events/manage', ownerCookie, { title: 'GMT probe event', starts_at: '2026-01-15T19:30' });
  check('GMT create redirects to the list with msg=created', gmt.status === 302 && gmt.location.includes('msg=created'));
  const gmtRow = d1(`SELECT starts_at, ends_at FROM events WHERE title = 'GMT probe event' AND village_id = ${villageId}`)[0];
  check('GMT wall time stored as UTC unchanged (19:30 GMT → 19:30Z)', gmtRow?.starts_at === '2026-01-15 19:30:00');
  check('open-ended event stores NULL ends_at', gmtRow?.ends_at == null);

  // created_by_email attribution is stamped on every insert.
  const attributed = d1(`SELECT COUNT(*) AS n FROM events WHERE village_id = ${villageId} AND created_by_email = '${OWNER_EMAIL}'`)[0]?.n;
  check('events are attributed to the creating moderator', Number(attributed ?? -1) === 2);

  // Update path: edit the BST event's title + times through the hidden-id form.
  const bstId = Number(d1(`SELECT id FROM events WHERE title = 'BST probe event' AND village_id = ${villageId}`)[0]?.id ?? 0);
  check('created event has an id', bstId > 0);
  const upd = await postForm('/events/manage', ownerCookie, { id: String(bstId), title: 'BST probe renamed', starts_at: '2026-07-16T10:00', ends_at: '' });
  check('update redirects with msg=updated', upd.status === 302 && upd.location.includes('msg=updated'));
  const updated = d1(`SELECT title, starts_at, ends_at FROM events WHERE id = ${bstId}`)[0];
  check('update rewrites title + UTC start (10:00 BST → 09:00Z)', updated?.title === 'BST probe renamed' && updated?.starts_at === '2026-07-16 09:00:00');
  check('blank end clears ends_at to NULL', updated?.ends_at == null);

  // Delete path.
  const selection = { action: 'delete', id: String(bstId) };
  const review = await postForm('/events/manage', ownerCookie, selection);
  const fingerprint = review.text.match(/name="review" value="([a-f0-9]+)"/)?.[1];
  check('review identifies the event and offers cancel', review.status === 200 && fingerprint &&
    review.text.includes('BST probe renamed') && review.text.includes('Cancel and keep events'));
  check('review leaves the event intact', d1(`SELECT id FROM events WHERE id = ${bstId}`).length === 1);
  const del = await postForm('/events/manage', ownerCookie, { ...selection, review: fingerprint });
  check('delete redirects with msg=deleted', del.status === 302 && del.location.includes('msg=deleted'));
  check('deleted event is gone from D1', Number(d1(`SELECT COUNT(*) AS n FROM events WHERE id = ${bstId}`)[0]?.n ?? -1) === 0);

  // Cross-village scoping probe: an update/delete aimed at another village's event must not touch it.
  const tideswellId = Number(d1(`SELECT id FROM villages WHERE slug = 'tideswell'`)[0]?.id ?? 0);
  check('tideswell exists for the cross-village probe', tideswellId > 0 && tideswellId !== villageId);
  if (tideswellId) {
    execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO events (village_id, title, description, location, starts_at, ends_at, created_by_email) VALUES (${tideswellId}, 'Cross-village probe', '', '', '2026-07-15 18:30:00', NULL, '')"`, { stdio: 'ignore' });
    const foreignId = Number(d1(`SELECT id FROM events WHERE title = 'Cross-village probe' AND village_id = ${tideswellId}`)[0]?.id ?? 0);
    check('foreign event seeded in tideswell', foreignId > 0);

    // Aim smokeevents' update form at the foreign id - the scoped UPDATE must no-op.
    const hijackUpd = await postForm('/events/manage', ownerCookie, { id: String(foreignId), title: 'Hijacked?', starts_at: '2026-07-15T19:30' });
    check('cross-village update attempt still redirects (PRG)', hijackUpd.status === 302);
    const foreignAfter = d1(`SELECT title FROM events WHERE id = ${foreignId}`)[0];
    check('foreign event is untouched by the cross-village update', foreignAfter?.title === 'Cross-village probe');

    // Aim smokeevents' delete form at the foreign id - the scoped DELETE must no-op.
    const hijackDel = await postForm('/events/manage', ownerCookie, { action: 'delete', id: String(foreignId) });
    check('cross-village delete attempt still redirects (PRG)', hijackDel.status === 302);
    check('foreign event survives the cross-village delete', Number(d1(`SELECT COUNT(*) AS n FROM events WHERE id = ${foreignId}`)[0]?.n ?? -1) === 1);

    // Clean up the probe row so repeated runs stay deterministic.
    execSync(`npx wrangler d1 execute village-hub-db --local --command "DELETE FROM events WHERE id = ${foreignId}"`, { stdio: 'ignore' });
  }
}

// --- 3. subscription feeds (/feed RSS, /events.ics aggregate) ----------------------
{
  // Seed a future event + a feed post so both feeds have content to serve.
  const futureUtc = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO events (village_id, title, description, location, starts_at, ends_at, created_by_email) VALUES (${villageId}, 'Future feed event', '', '', '${futureUtc}', NULL, '')"`, { stdio: 'ignore' });
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO posts (village_id, author_email, body, featured) VALUES (${villageId}, '${OWNER_EMAIL}', 'Feed probe post', 0)"`, { stdio: 'ignore' });

  // RSS feed: valid XML envelope + the seeded post appears as an item.
  const rss = await vfetch('/feed');
  const rssText = await rss.text();
  check('/feed serves application/rss+xml', rss.status === 200 && (rss.headers['content-type'] || '').includes('application/rss+xml'));
  check('/feed is a well-formed RSS 2.0 envelope', rssText.includes('<rss version="2.0">') && rssText.includes('</channel>'));
  check('/feed includes the seeded post body', rssText.includes('Feed probe post'));
  check('/feed items carry stable guids', /<guid isPermaLink="false">post-smokeevents-\d+<\/guid>/.test(rssText));

  // Aggregate ICS: valid VCALENDAR containing the future event's UID + title.
  const ics = await vfetch('/events.ics');
  const icsText = await ics.text();
  check('/events.ics serves text/calendar', ics.status === 200 && (ics.headers['content-type'] || '').includes('text/calendar'));
  check('/events.ics is a valid VCALENDAR', icsText.includes('BEGIN:VCALENDAR') && icsText.includes('END:VCALENDAR'));
  check('/events.ics includes the future event title', icsText.includes('Future feed event'));

  // Per-event ICS download still works and shares the UID scheme (calendar de-dup).
  const evId = Number(d1(`SELECT id FROM events WHERE title = 'Future feed event' AND village_id = ${villageId}`)[0]?.id ?? 0);
  check('future event has an id', evId > 0);
  if (evId) {
    const one = await vfetch(`/events/${evId}/ics.ics`);
    const oneText = await one.text();
    check('per-event ICS download is valid', one.status === 200 && oneText.includes('BEGIN:VCALENDAR'));
    check('per-event and aggregate ICS share the UID scheme', oneText.includes(`event-${evId}@villagehub.uk`) && icsText.includes(`event-${evId}@villagehub.uk`));
  }

  // Feeds are scoped to their village: tideswell's feed must not contain smokeevents' post.
  const tidesRss = await vfetch('/feed', { host: 'tideswell.localhost' });
  const tidesText = await tidesRss.text();
  check('tideswell /feed does not leak smokeevents posts', !tidesText.includes('Feed probe post'));

  // Clean up the seeded rows so repeated runs stay deterministic.
  execSync(`npx wrangler d1 execute village-hub-db --local --command "DELETE FROM events WHERE title = 'Future feed event' AND village_id = ${villageId}"`, { stdio: 'ignore' });
  execSync(`npx wrangler d1 execute village-hub-db --local --command "DELETE FROM posts WHERE body = 'Feed probe post' AND village_id = ${villageId}"`, { stdio: 'ignore' });
}

// --- 4. regressions ----------------------------------------------------------------
{
  const res = await fetch(`${BASE}/api/nope`);
  check('unknown /api route still returns 501 JSON', res.status === 501);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);