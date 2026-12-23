#!/usr/bin/env node
/**
 * Onboarding & growth-loop smoke test (Phase 6). Requires a running dev server whose stdout is
 * captured to dev-server.log (the console mail provider prints magic links there):
 *
 *   npm run db:migrate:local          # 0005_onboarding.sql must be applied first
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   node scripts/smoke-onboarding.mjs      (or: npm run smoke:onboarding)
 *
 * The script ensures SITE_OWNER_EMAILS is present in .dev.vars itself. If the running
 * wrangler dev did not hot-reload that change, it says so and exits - restart once, re-run.
 * Deterministic across runs: scripts/reset-smoke-onboarding.sql wipes smoke-pattern state first.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { request as nodeRequest } from 'node:http';
import { villagePrefix } from './village-address.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const LOG = join(ROOT, 'dev-server.log');
const DEV_VARS = join(ROOT, '.dev.vars');

// Fixed smoke identities (all match the reset SQL's LIKE 'smoke-%@example.org' pattern).
const OWNER_EMAIL = 'smoke-onboardowner@example.org';     // bootstrapped via SITE_OWNER_EMAILS env allowlist
const PLAIN_EMAIL = 'smoke-onboardplain@example.org';     // onboarding intent answers + signed-in contact override
const STARTER_EMAIL = 'smoke-onboardstarter@example.org'; // start_village → approved → Village Owner of smoke-onboardshire
const ANON_EMAIL = 'smoke-anonrequester@example.org';     // anonymous public-form submissions (dedupe + cooldown)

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

// Migration precheck: 0005 must be applied before anything else makes sense.
try {
  d1(`SELECT role_intent FROM users LIMIT 1`);
} catch {
  console.error('users.role_intent missing - run `npm run db:migrate:local` first (migration 0005_onboarding.sql).');
  process.exit(1);
}

// Deterministic state: wipe smoke-pattern onboarding/request/village state from previous runs.
execSync(`npx wrangler d1 execute village-hub-db --local --file="${join(ROOT, 'scripts', 'reset-smoke-onboarding.sql')}"`, { stdio: 'ignore' });

// --- 0. ensure SITE_OWNER_EMAILS in .dev.vars (same pattern as smoke-roles) -----
{
  let vars = existsSync(DEV_VARS) ? readFileSync(DEV_VARS, 'utf8') : '';
  const m = vars.match(/^SITE_OWNER_EMAILS=(.*)$/m);
  if (!m) {
    writeFileSync(DEV_VARS, `${vars.replace(/\n*$/, '')}\nSITE_OWNER_EMAILS=${OWNER_EMAIL}\n`);
    console.log(`Added SITE_OWNER_EMAILS=${OWNER_EMAIL} to .dev.vars`);
  } else if (!m[1].split(',').map((s) => s.trim().toLowerCase()).includes(OWNER_EMAIL)) {
    writeFileSync(DEV_VARS, vars.replace(/^SITE_OWNER_EMAILS=.*$/m, `SITE_OWNER_EMAILS=${m[1].replace(/,\s*$/, '')},${OWNER_EMAIL}`));
    console.log(`Appended ${OWNER_EMAIL} to the existing SITE_OWNER_EMAILS line in .dev.vars`);
  }
  await sleep(3000); // give wrangler's file watcher a moment to hot-reload env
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

async function postForm(path, cookie, fields) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
    redirect: 'manual',
  });
  return { status: res.status, location: decodeURIComponent(res.headers.get('location') || '') };
}

// fetch-alike for village-subdomain hosts (same DNS-override trick as smoke-village.mjs):
// Node does not resolve *.localhost natively on Windows, so point any hostname at loopback.
const base = new URL(BASE);
const PORT = Number(base.port || (base.protocol === 'https:' ? 443 : 80));
function vfetch(pathname, host) {
  return new Promise((resolve, reject) => {
    const req = nodeRequest(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path: villagePrefix(host) + pathname,
        method: 'GET',
        lookup: (_hostname, _options, callback) => callback(null, [{ address: '127.0.0.1', family: 4 }]),
      },
      (res) => {
        const chunks = [];
        res.setEncoding('utf8');
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, text: async () => chunks.join('') }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Seed a village directly so the "subdomain already exists" guard is testable regardless of suite order.
execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO villages (slug, name) VALUES ('smoke-onboardseed', 'Smoke Onboard Seed')"`, { stdio: 'ignore' });

// --- 0b. fail fast if wrangler dev did not hot-reload .dev.vars -------------------
const ownerCookie = await signIn(OWNER_EMAIL);
check('env-allowlisted email signs in (session cookie issued)', Boolean(ownerCookie));
if (!ownerCookie) process.exit(1);
{
  const dashHtml = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: ownerCookie } })).text();
  if (!dashHtml.includes('Site Owner admin')) {
    console.error('\nSITE_OWNER_EMAILS is set but the running dev server did not pick it up.\nRestart `wrangler dev` once (it may not hot-reload .dev.vars) and re-run.');
    process.exit(1);
  }
}

// --- 1. public form page --------------------------------------------------
{
  const res = await fetch(`${BASE}/request-village`);
  const html = await res.text();
  check('GET /request-village renders the public form', res.status === 200 && html.includes('Request a village') && html.includes('/api/village-requests'));
  check('anonymous form asks for a contact email', html.includes('name="email"') && html.includes('required'));
}

// --- 2. anonymous validation errors ------------------------------------------
{
  const badSlug = await postForm('/api/village-requests', '', { county: 'derbyshire', name: 'Whatever', slug: 'Bad Slug!', email: ANON_EMAIL });
  check('invalid subdomain label is rejected (err banner)', badSlug.status === 302 && badSlug.location.startsWith('/request-village?err=') && badSlug.location.includes('not valid'));
  const noEmail = await postForm('/api/village-requests', '', { county: 'derbyshire', name: 'Whatever', slug: 'whatever', email: '' });
  check('missing contact email is rejected', noEmail.status === 302 && noEmail.location.includes('valid email'));
  const noCounty = await postForm('/api/village-requests', '', { name: 'Whatever', slug: 'whatever', email: ANON_EMAIL });
  check('missing county is rejected', noCounty.status === 302 && decodeURIComponent(noCounty.location).includes('choose the county'));
  const clash = await postForm('/api/village-requests', '', { county: 'derbyshire', name: 'Clash', slug: 'smoke-onboardseed', email: ANON_EMAIL });
  check('colliding with an existing village subdomain is rejected', clash.status === 302 && clash.location.includes('already exists'));
}

// --- 2b. slugifyName boundary (L1 fix): truncation happens BEFORE the trailing-hyphen strip, so a
// name whose character at position 63 is '-' must still yield a SLUG_RE-valid slug, not an error.
{
  const edge = await postForm('/api/village-requests', '', { county: 'derbyshire', name: 'a'.repeat(62) + '-b', slug: '', email: 'smoke-slugedge@example.org' });
  check('name truncated at the 63-char hyphen boundary is accepted (no trailing-hyphen slug)', edge.status === 302 && edge.location.startsWith('/request-village?sent'));
}

// --- 3. anonymous valid submission + pending dedupe -----------------------------
{
  const ok = await postForm('/api/village-requests', '', { county: 'derbyshire', name: 'Smoke Vale', slug: '', email: ANON_EMAIL, note: 'from smoke test' });
  check('anonymous submission redirects to the sent banner (PRG)', ok.status === 302 && ok.location.startsWith('/request-village?sent'));
  const rows = d1(`SELECT * FROM village_requests WHERE contact_email = '${ANON_EMAIL}'`);
  check('row created with slug derived from the name', rows.length === 1 && rows[0].requested_slug === 'smoke-vale' && rows[0].requested_county === 'derbyshire' && rows[0].requested_name === 'Smoke Vale' && rows[0].status === 'pending');
  const dup = await postForm('/api/village-requests', '', { county: 'derbyshire', name: 'Smoke Vale Again', slug: 'smoke-vale-2', email: ANON_EMAIL });
  check('duplicate pending request from the same email is deduped', dup.status === 302 && dup.location.includes('already waiting'));
  check('dedupe did not create a second row', d1(`SELECT id FROM village_requests WHERE contact_email = '${ANON_EMAIL}'`).length === 1);
}

// --- 4. signed-in submission: session email is authoritative (anti-spoofing) -----
const plainCookie = await signIn(PLAIN_EMAIL);
check('plain signer gets a session', Boolean(plainCookie));
{
  // The name looks like the seeded village, so this signed-in request waits for review.
  const spoof = await postForm('/api/village-requests', plainCookie, { county: 'derbyshire', name: 'Smoke Onboard Seeds', slug: 'smoke-onboard-b', email: 'spoofed@evil.example' });
  check('signed-in request for a similar name goes to the queue and names the match', spoof.status === 302 && spoof.location.startsWith('/request-village?sent') && decodeURIComponent(spoof.location).includes('like=Smoke Onboard Seed'));
  const rows = d1(`SELECT * FROM village_requests WHERE requested_slug = 'smoke-onboard-b'`);
  check('session email overrides a spoofed contact field', rows.length === 1 && rows[0].contact_email === PLAIN_EMAIL && rows[0].status === 'pending');
  check('no village is created for a similar name', d1(`SELECT id FROM villages WHERE slug = 'smoke-onboard-b'`).length === 0);
  const banner = await (await fetch(`${BASE}${spoof.location}`, { headers: { cookie: plainCookie } })).text();
  check('the banner explains that a similar village exists', banner.includes('similar name (Smoke Onboard Seed)'));
}

// --- 5. Site Owner rejects the public request → cooldown blocks instant retry -----
{
  const rows = d1(`SELECT id FROM village_requests WHERE contact_email = '${ANON_EMAIL}' AND status = 'pending'`);
  check('publicly-created request is visible in the Site Owner queue', rows.length === 1);
  const rej = await postForm(`/api/manage/village-requests/${rows[0]?.id}/reject`, ownerCookie, {});
  check('Site Owner can reject a publicly-created request', rej.status === 302 && rej.location.startsWith('/manage?ok='));
  const stamped = d1(`SELECT status, reviewed_by FROM village_requests WHERE id = ${rows[0]?.id}`);
  check('rejection stamps audit columns', stamped.length === 1 && stamped[0].status === 'rejected' && stamped[0].reviewed_by === OWNER_EMAIL);
  check('no village created for the rejected request', d1(`SELECT id FROM villages WHERE slug = 'smoke-vale'`).length === 0);
  const cd = await postForm('/api/village-requests', '', { county: 'derbyshire', name: 'Smoke Vale Retry', slug: 'smoke-vale-retry', email: ANON_EMAIL });
  check('immediate resubmission after rejection hits the 60s cooldown', cd.status === 302 && cd.location.includes('wait a minute'));
}

// --- 6. onboarding card: intent capture + change + invalid value -----------------
{
  const dashHtml = await (await fetch(`${BASE}/manage`, { headers: { cookie: plainCookie } })).text();
  check('/manage shows the "What best describes you?" card', dashHtml.includes('What best describes you?'));
  const resident = await postForm('/api/manage/onboarding', plainCookie, { intent: 'resident' });
  check('resident intent saves with an ok banner', resident.status === 302 && resident.location.startsWith('/manage?ok='));
  check('role_intent persisted in D1', d1(`SELECT role_intent FROM users WHERE email = '${PLAIN_EMAIL}'`)[0]?.role_intent === 'resident');
  const afterHtml = await (await fetch(`${BASE}/manage`, { headers: { cookie: plainCookie } })).text();
  check('dashboard shows the recorded answer', afterHtml.includes('You told us'));
  check('resident answer renders as a grammatical sentence', afterHtml.includes('you <strong>are a resident</strong>'));
  const biz = await postForm('/api/manage/onboarding', plainCookie, { intent: 'business_group' });
  check('intent is changeable (resident → business_group)', biz.status === 302 && d1(`SELECT role_intent FROM users WHERE email = '${PLAIN_EMAIL}'`)[0]?.role_intent === 'business_group');
  const bizHtml = await (await fetch(`${BASE}/manage`, { headers: { cookie: plainCookie } })).text();
  check('business/group answer renders as a grammatical sentence', bizHtml.includes('you <strong>run a business or group</strong>'));
  const badIntent = await postForm('/api/manage/onboarding', plainCookie, { intent: 'hacker' });
  check('unknown intent value is refused', badIntent.status === 302 && badIntent.location.includes('Unknown role intent'));
}

// --- 7. start_village → approval loop closes end-to-end --------------------------
{
  const starterCookie = await signIn(STARTER_EMAIL);
  check('starter signs in', Boolean(starterCookie));
  const r = await postForm('/api/manage/onboarding', starterCookie, { intent: 'start_village', county: 'derbyshire', name: 'Smoke Onboardshire', slug: 'smoke-onboardshire' });
  check('start-village intent saves with an ok banner', r.status === 302 && r.location.startsWith('/manage?ok=') && decodeURIComponent(r.location).includes('Smoke Onboardshire is now live'));
  const req = d1(`SELECT * FROM village_requests WHERE contact_email = '${STARTER_EMAIL}'`);
  check('the request is recorded as approved automatically', req.length === 1 && req[0].requested_slug === 'smoke-onboardshire' && req[0].status === 'approved' && req[0].reviewed_by === 'automatic');
  check('role_intent recorded as start_village', d1(`SELECT role_intent FROM users WHERE email = '${STARTER_EMAIL}'`)[0]?.role_intent === 'start_village');
  const village = d1(`SELECT id, name FROM villages WHERE slug = 'smoke-onboardshire'`);
  check('the village was created without review (name from the request)', village.length === 1 && village[0].name === 'Smoke Onboardshire');
  const membership = d1(`SELECT vm.role FROM village_members vm JOIN users u ON u.id = vm.user_id WHERE vm.village_id = ${village[0]?.id ?? 0} AND u.email = '${STARTER_EMAIL}'`);
  check('requester became Village Owner of their new village', membership.length === 1 && membership[0].role === 'owner');
  check('automatic creation is in the audit trail', d1(`SELECT id FROM governance_events WHERE action = 'village_auto_created' AND actor_email = '${STARTER_EMAIL}' AND village_slug = 'smoke-onboardshire'`).length >= 1);

  // A second village from the same account within a day waits for a Site Owner.
  d1(`UPDATE village_requests SET created_at = datetime('now', '-5 minutes') WHERE contact_email = '${STARTER_EMAIL}'`);
  const second = await postForm('/api/village-requests', starterCookie, { county: 'derbyshire', name: 'Smoke Quietford', slug: 'smoke-quietford' });
  check('a second village the same day goes to the queue', second.status === 302 && second.location === '/request-village?sent=1');
  const queued = d1(`SELECT id FROM village_requests WHERE requested_slug = 'smoke-quietford' AND status = 'pending'`);
  check('the second request is pending and no village exists yet', queued.length === 1 && d1(`SELECT id FROM villages WHERE slug = 'smoke-quietford'`).length === 0);
  const ownerDash = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: ownerCookie } })).text();
  check('Site Owner queue lists the new request', ownerDash.includes(`/api/manage/village-requests/${queued[0]?.id}/approve`));
  const ap = await postForm(`/api/manage/village-requests/${queued[0]?.id}/approve`, ownerCookie, {});
  check('approval redirects back to /manage with an ok banner', ap.status === 302 && ap.location.startsWith('/manage?ok='));
  check('approval created the queued village', d1(`SELECT id FROM villages WHERE slug = 'smoke-quietford' AND name = 'Smoke Quietford'`).length === 1);
}

// --- 8. regressions: method guard, landing CTA, village-not-found CTA -------------
{
  const getRes = await fetch(`${BASE}/api/village-requests`, { redirect: 'manual' });
  check('GET on the public create endpoint is refused (405)', getRes.status === 405);
  const home = await (await fetch(`${BASE}/`)).text();
  check('landing page CTAs point at /request-village', home.includes('/request-village'));
  const nf = await vfetch('/', 'smoke-nosuch.localhost');
  const nfHtml = await nf.text();
  check('village-not-found page offers the request CTA', nf.status === 404 && nfHtml.includes('Village not found') && nfHtml.includes('/request-village'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);