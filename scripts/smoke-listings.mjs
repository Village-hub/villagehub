#!/usr/bin/env node
/**
 * Listing moderation smoke test (Phase 5). Requires a running dev server whose stdout is
 * captured to dev-server.log (the console mail provider prints magic links there):
 *
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   npm run smoke:listings      (or: node scripts/smoke-listings.mjs)
 *
 * Exercises the full listing lifecycle against a dedicated 'smokemod' village seeded at
 * moderation_level='auto': /submit respects the level, Village Owners approve/reject pending
 * listings from the /manage queue, and owners set their village's moderation level. Deterministic across runs: scripts/reset-smoke-listings.sql
 * wipes + re-seeds the smoke village first (cascades clear its listings/memberships) and clears the
 * smoke emails' magic_links rows, so the app's 60s per-email request-link rate limit can't make
 * back-to-back runs flaky. Log scraping is encoding-aware (PowerShell redirects as UTF-16LE).
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { request as nodeRequest } from 'node:http';
import { execSync } from 'node:child_process';
import { villagePrefix } from './village-address.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const VILLAGE_HOST = process.env.VILLAGE_HOST || 'smokemod.localhost';
const LOG = join(ROOT, 'dev-server.log');

// Fixed smoke identities (the reset SQL wipes slug='smokemod'; cascades clear memberships).
const OWNER_EMAIL = 'smoke-modowner@example.org';
const PLAIN_EMAIL = 'smoke-modplain@example.org'; // signed in, holds no roles at all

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
console.log(`Server ready at ${BASE}; village host: ${VILLAGE_HOST}`);

const base = new URL(BASE);
const PORT = Number(base.port || (base.protocol === 'https:' ? 443 : 80));

/** fetch-alike for village-subdomain hosts: custom DNS lookup resolves any hostname to loopback. */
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

// Windows PowerShell 5.1 redirects native-command stdout as UTF-16LE *with BOM*; reading those bytes
// as utf8 yields NUL-interleaved text in which the token regex never matches (Select-String sees the
// tokens because PowerShell auto-detects the encoding - Node does not). Detect the BOM and decode
// accordingly so scraping works under either redirection style.
function readLog() {
  if (!existsSync(LOG)) return '';
  const buf = readFileSync(LOG);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le').slice(1); // drop BOM char
  return buf.toString('utf8');
}

const logLen = () => readLog().length;
async function freshTokens(sinceLen) {
  // Patient polling: redirected stdout can buffer briefly on Windows.
  for (let i = 0; i < 12; i++) {
    await sleep(1000);
    const fresh = readLog().slice(sinceLen);
    const tokens = [...fresh.matchAll(/verify\?token=([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    if (tokens.length) return tokens.at(-1);
  }
  return null;
}

// --- D1 access for state checks/seeding (same local DB the dev server uses) ----
function d1(sql) {
  // Retry briefly on failure: the wrangler CLI and the running dev server share the local SQLite
  // state, so a write from either can transiently lock the other ("database is locked"). Real SQL
  // errors fail all attempts and still throw.
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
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
    } catch (err) {
      lastErr = err;
      execSync('node -e "setTimeout(()=>{},400)"', { stdio: 'ignore' }); // ~400ms backoff, sync
    }
  }
  throw lastErr;
}

// Deterministic state: wipe + re-seed the smoke village (cascades clear listings/memberships).
try {
  execSync(`npx wrangler d1 execute village-hub-db --local --file="${join(ROOT, 'scripts', 'reset-smoke-listings.sql')}"`, { stdio: 'ignore' });
} catch {
  console.error('Could not run scripts/reset-smoke-listings.sql via wrangler - is the local D1 reachable?');
  process.exit(1);
}

// --- helpers ------------------------------------------------------------------
async function signIn(email) {
  const before = logLen();
  await fetch(`${BASE}/api/auth/request-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const token = await freshTokens(before);
  if (!token) throw new Error(`no magic link captured for ${email} - check the dev server is running and its stdout goes to ${LOG}`);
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

async function postForm(path, cookie, fields) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
    redirect: 'manual',
  });
  return { status: res.status, location: decodeURIComponent(res.headers.get('location') || '') };
}

async function submitListing(title, cookie, url = '') {
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (cookie) headers.cookie = cookie;
  const body = new URLSearchParams({ title, description: '', url, mode_0: 'arrange' }).toString();
  return vfetch('/submit', { method: 'POST', headers, body });
}

// --- 1. owner sign-in → management card ------------------------
const ownerCookie = await signIn(OWNER_EMAIL);
check('owner magic-link sign-in issues a session cookie', Boolean(ownerCookie));
if (!ownerCookie) process.exit(1);
{
  const vh = await vfetch('/', { headers: { cookie: ownerCookie } });
  check('village page greets the signed-in owner', vh.status === 200 && (await vh.text()).includes('Signed in as'));

  const dashHtml = await (await fetch(`${BASE}/manage?section=village`, { headers: { cookie: ownerCookie } })).text();
  check('/manage shows the Village management card for smokemod', dashHtml.includes('Village management') && dashHtml.includes('smokemod'));
  check('moderation-level form reflects current setting (auto checked)', /value="auto"[^>]*checked/.test(dashHtml));
}

// --- 2. guards: anonymous, wrong method, non-owner --------------------------------
{
  const anon = await fetch(`${BASE}/api/manage/villages/smokemod/settings`, { method: 'POST', redirect: 'manual' });
  check('anonymous settings POST refused (sign in first)', anon.status === 302 && decodeURIComponent(anon.headers.get('location') || '').includes('Please sign in first'));

  const getRes = await fetch(`${BASE}/api/manage/villages/smokemod/settings`, { redirect: 'manual' });
  check('GET on the settings endpoint refused (method guard)', getRes.status === 302 && decodeURIComponent(getRes.headers.get('location') || '').includes('Method not allowed'));

  const plainCookie = await signIn(PLAIN_EMAIL);
  check('plain signer gets a session', Boolean(plainCookie));
  if (!plainCookie) process.exit(1);
  const denied = await postForm('/api/manage/villages/smokemod/settings', plainCookie, { moderation_level: 'approve_all' });
  check('non-owner settings POST refused (err banner)', denied.status === 302 && denied.location.includes('Only an owner'));
  const deniedQueue = await postForm('/api/manage/villages/smokemod/listings/1/approve', plainCookie, {});
  check('non-owner listing approve refused', deniedQueue.status === 302 && deniedQueue.location.includes('Only an owner'));

  const path = '/api/manage/villages/smokemod/content';
  const fields = { description: 'Hills & dales', welcome: 'Welcome <friends>',
    resource_label_0: 'Bus & train', resource_url_0: 'https://example.org/travel' };
  const page = async () => (await vfetch('/')).text();
  check('public details require owner access', (await postForm(path, plainCookie, fields)).location.includes('Only an owner'));
  check('owner can save public details', (await postForm(path, ownerCookie, fields)).location.startsWith('/manage?ok='));
  const html = await page();
  check('escaped village content and local links are public', html.includes('Hills &amp; dales') &&
    html.includes('Welcome &lt;friends&gt;') && html.includes('href="https://example.org/travel"') && html.includes('Bus &amp; train'));
  for (const bad of [{ welcome: 'a'.repeat(801) }, { resource_url_0: 'javascript:alert(1)' }, { resource_label_0: '' }]) {
    await postForm(path, ownerCookie, { ...fields, ...bad });
    check('invalid village change preserves prior content', (await page()).includes('Welcome &lt;friends&gt;'));
  }
  await postForm(path, ownerCookie, { welcome: '', description: '' });
  check('empty content removes welcome and resources', !(await page()).includes('Local resources'));
}
// --- 3. owner sets moderation level via the settings form ---------------------------
{
  const r = await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'approve_all' });
  check('settings POST redirects with ok banner', r.status === 302 && r.location.startsWith('/manage?ok='));
  const level = d1(`SELECT moderation_level FROM villages WHERE slug = 'smokemod'`);
  check("D1 confirms the level switched to approve_all", level.length === 1 && level[0].moderation_level === 'approve_all');

  // Decision 6 (migration 0010): the same settings form carries the village's Facebook page URL.
  const instagram_url = 'https://www.instagram.com/smokemod/';
  const fb = await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'approve_all', facebook_url: 'https://www.facebook.com/smokemodpage', instagram_url });
  const badIg = await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'approve_all', instagram_url: 'https://instagram.com.example.org/fake' });
  check('reject lookalike Instagram hosts', badIg.location.includes('Instagram'));
  check('village keeps its Instagram profile after a rejected change', (await (await vfetch('/')).text()).includes('href="' + instagram_url + '"'));
  check('settings POST accepts a facebook.com page URL', fb.status === 302 && fb.location.startsWith('/manage?ok='));
  const stored = d1(`SELECT facebook_url FROM villages WHERE slug = 'smokemod'`);
  check("D1 confirms the Facebook URL was stored", String(stored[0]?.facebook_url) === 'https://www.facebook.com/smokemodpage');

  // Non-facebook hosts are refused at the write point (defence-in-depth; render points re-check too).
  const badFb = await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'approve_all', facebook_url: 'https://example.com/notfacebook' });
  check('non-facebook URL refused with an err banner', badFb.status === 302 && badFb.location.includes('facebook.com or fb.com'));

  // Clearing it (empty value) is allowed - the link simply disappears from render points.
  const cleared = await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'approve_all', facebook_url: '', instagram_url: '' });
  check('clearing Instagram removes the village link', !(await (await vfetch('/')).text()).includes(instagram_url));
  check('settings POST can clear the Facebook URL', cleared.status === 302 && cleared.location.startsWith('/manage?ok='));
  const afterClear = d1(`SELECT facebook_url FROM villages WHERE slug = 'smokemod'`);
  check("D1 confirms the Facebook URL was cleared", String(afterClear[0]?.facebook_url) === '');

  const bad = await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'not-a-level' });
  check('invalid moderation level refused (err banner)', bad.status === 302 && bad.location.includes('Unknown moderation level'));

  const ghost = await postForm('/api/manage/villages/nosuchvillage/settings', ownerCookie, { moderation_level: 'auto' });
  check('settings for an unknown village slug refused', ghost.status === 302 && ghost.location.includes('No village with the slug'));
}

// --- 4. /submit respects the level: approve_all keeps submissions pending ---------
const titleA = `Smoke moderated A ${Date.now()}`;
const titleB = `Smoke moderated B ${Date.now() + 1}`;
let idA = null;
let idB = null;
{
  const res = await submitListing(titleA);
  const html = await res.text();
  check('approve_all submission thank-you says awaiting review', res.status === 200 && html.includes('awaiting review'));

  const homeHtml = await (await vfetch('/')).text();
  check('pending submission is not publicly visible', !homeHtml.includes(titleA));

  await submitListing(titleB);
  const rows = d1(`SELECT l.id AS id, l.title FROM listings l JOIN villages v ON v.id=l.village_id WHERE v.slug='smokemod' AND l.status='pending'`);
  check('both submissions are pending in D1', rows.length === 2);
  idA = Number(rows.find((r) => r.title === titleA)?.id ?? 0) || null;
  idB = Number(rows.find((r) => r.title === titleB)?.id ?? 0) || null;

  const dashHtml = await (await fetch(`${BASE}/manage?section=village`, { headers: { cookie: ownerCookie } })).text();
  check('owner queue lists both pending submissions', dashHtml.includes(titleA) && dashHtml.includes(titleB));
}

// --- 5. owner approve/reject from the queue --------------------------------------
{
  if (!idA || !idB) { console.error('could not resolve listing ids'); process.exit(1); }
  const ok = await postForm(`/api/manage/villages/smokemod/listings/${idA}/approve`, ownerCookie, {});
  check('owner approve redirects with ok banner', ok.status === 302 && ok.location.startsWith('/manage?ok='));
  const a = d1(`SELECT status FROM listings WHERE id=${idA}`);
  check('approved listing is published in D1', a.length === 1 && a[0].status === 'published');
  const homeHtml = await (await vfetch('/')).text();
  check('approved listing appears on the public village page', homeHtml.includes(titleA));

  const rej = await postForm(`/api/manage/villages/smokemod/listings/${idB}/reject`, ownerCookie, {});
  check('owner reject redirects with ok banner', rej.status === 302 && rej.location.startsWith('/manage?ok='));
  const b = d1(`SELECT status FROM listings WHERE id=${idB}`);
  check('rejected listing is rejected in D1', b.length === 1 && b[0].status === 'rejected');
  const homeHtml2 = await (await vfetch('/')).text();
  check('rejected listing stays hidden from the public page', !homeHtml2.includes(titleB));

  const again = await postForm(`/api/manage/villages/smokemod/listings/${idB}/approve`, ownerCookie, {});
  check('re-reviewing a decided listing is refused', again.status === 302 && again.location.includes('already been reviewed'));

  // Governance audit trail (migration 0009): approve + reject each leave an event naming the target.
  // Scoped to this suite's village so exact counts hold regardless of run order - phase5 also
  // approves listings under its own slug, and reset-smoke-listings.sql wipes exactly this footprint.
  const evApproved = d1(`SELECT actor_email, target_type, target_id FROM governance_events WHERE action = 'listing_approved' AND village_slug = 'smokemod'`);
  check('approval writes a governance_events row per approval', evApproved.length === 1 && evApproved.every((e) => e.actor_email === OWNER_EMAIL && e.target_type === 'listing'));
  const evRejected = d1(`SELECT actor_email, target_id FROM governance_events WHERE action = 'listing_rejected' AND village_slug = 'smokemod'`);
  check('rejection writes a governance_events row', evRejected.length === 1 && evRejected[0].actor_email === OWNER_EMAIL && String(evRejected[0].target_id) === String(idB));
}

// --- 6. approve_featured_only: approval also features ------------------------------
{
  await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'approve_featured_only' });
  const titleC = `Smoke featured C ${Date.now()}`;
  await submitListing(titleC);
  const rows = d1(`SELECT l.id AS id, l.status FROM listings l JOIN villages v ON v.id=l.village_id WHERE v.slug='smokemod' AND l.title='${titleC}'`);
  check('featured-only village submission starts pending', rows.length === 1 && rows[0].status === 'pending');
  const ok = await postForm(`/api/manage/villages/smokemod/listings/${rows[0]?.id}/approve`, ownerCookie, {});
  check('approval in approve_featured_only village notes "(featured)"', ok.status === 302 && decodeURIComponent(ok.location).includes('(featured)'));
  const c = d1(`SELECT status, featured FROM listings WHERE id=${rows[0]?.id}`);
  check('approved listing is published AND featured=1', c.length === 1 && c[0].status === 'published' && Number(c[0].featured) === 1);
}

// --- 7. back to auto: instant publish + owner_user_id stamping ---------------------
{
  await postForm('/api/manage/villages/smokemod/settings', ownerCookie, { moderation_level: 'auto' });
  const level = d1(`SELECT moderation_level FROM villages WHERE slug='smokemod'`);
  check('level switched back to auto', level.length === 1 && level[0].moderation_level === 'auto');

  const titleD = `Smoke instant D ${Date.now()}`;
  const res = await submitListing(titleD, ownerCookie);
  const html = await res.text();
  check('auto-village thank-you says the listing is live', res.status === 200 && html.includes('is live on the village page'));
  const homeHtml = await (await vfetch('/')).text();
  check("submission to an 'auto' village appears immediately", homeHtml.includes(titleD));

  const row = d1(`SELECT l.status, l.owner_user_id FROM listings l JOIN villages v ON v.id=l.village_id WHERE v.slug='smokemod' AND l.title='${titleD}'`);
  check('instant listing is published in D1', row.length === 1 && row[0].status === 'published');
  const ownerRow = d1(`SELECT id FROM users WHERE email='${OWNER_EMAIL}'`);
  check('signed-in submission stamps owner_user_id', row.length === 1 && ownerRow.length === 1 && Number(row[0].owner_user_id) === Number(ownerRow[0].id));

  const titleE = `Smoke anon E ${Date.now()}`;
  await submitListing(titleE);
  const rowE = d1(`SELECT l.status, l.owner_user_id FROM listings l JOIN villages v ON v.id=l.village_id WHERE v.slug='smokemod' AND l.title='${titleE}'`);
  check('anonymous submission to an auto village publishes with no owner stamp', rowE.length === 1 && rowE[0].status === 'published' && !rowE[0].owner_user_id);
}

// --- 8. fleet review 2026-12-11 (High): listing URL scheme validation -----------------------
{
  // javascript:/data: schemes must be refused at the write point - escapeHtml stops attribute
  // breakout but not a script-bearing href; the server-side gate is lib/validate.js isHttpUrl().
  const jsTitle = `Smoke bad-scheme JS ${Date.now()}`;
  const jsRes = await submitListing(jsTitle, null, 'javascript:alert(1)');
  const jsHtml = await jsRes.text();
  check('javascript: listing URL refused with an err banner', jsRes.status === 200 && jsHtml.includes('must start with http:// or https://'));
  check('refused javascript: submission stores no row', Number(d1(`SELECT COUNT(*) AS n FROM listings l JOIN villages v ON v.id=l.village_id WHERE v.slug='smokemod' AND l.title='${jsTitle}'`)[0]?.n ?? -1) === 0);

  const dataRes = await submitListing(`Smoke bad-scheme DATA ${Date.now()}`, null, 'data:text/html,<script>alert(1)</script>');
  const dataHtml = await dataRes.text();
  check('data: listing URL refused with an err banner', dataRes.status === 200 && dataHtml.includes('must start with http:// or https://'));

  // Positive control: a valid absolute https link is accepted, stored and rendered as a real href.
  const goodTitle = `Smoke good-scheme ${Date.now()}`;
  await submitListing(goodTitle, null, 'https://example.org/smoke');
  const goodRows = d1(`SELECT l.id, l.url AS url FROM listings l JOIN villages v ON v.id=l.village_id WHERE v.slug='smokemod' AND l.title='${goodTitle}'`);
  check('valid https listing URL is stored', goodRows.length === 1 && goodRows[0].url === 'https://example.org/smoke');
  const details = await (await vfetch('/listings/' + goodRows[0].id)).text();
  check('valid https listing URL renders as a clickable href', details.includes('href="https://example.org/smoke"'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
