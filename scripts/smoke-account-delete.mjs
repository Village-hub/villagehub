#!/usr/bin/env node
/**
 * Account-deletion smoke test (v0.2.0). Requires a running dev server whose stdout is
 * captured to dev-server.log (the console mail provider prints magic links there):
 *
 *   npm run db:migrate:local          # migrations through 0006 must be applied first
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   node scripts/smoke-account-delete.mjs      (or: npm run smoke:account-delete)
 *
 * The script ensures SITE_OWNER_EMAILS is present in .dev.vars itself. If the running
 * wrangler dev did not hot-reload that change, it says so and exits - restart once, re-run.
 * Deterministic across runs: scripts/reset-smoke-account-delete.sql wipes smoke-acct% state first.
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

// Village-subdomain host for the stale-cookie resurrection probe (fleet review 2026-12-11):
// <slug>.localhost resolves via the custom lookup in vfetch below; slugFromHostname accepts it.
const VILLAGE_HOST = process.env.VILLAGE_HOST || 'smokeacctdel.localhost';
const base = new URL(BASE);
const PORT = Number(base.port || (base.protocol === 'https:' ? 443 : 80));

// Fixed smoke identities (all match the reset SQL's LIKE 'smoke-acct%@example.org' pattern).
const OWNER_EMAIL = 'smoke-acctowner@example.org'; // bootstrapped via SITE_OWNER_EMAILS env allowlist
const VILLAGER_EMAIL = 'smoke-acctvillager@example.org'; // seeded as sole Village Owner of smokeacctdel, then deleted
const PLAIN_EMAIL = 'smoke-acctplain@example.org'; // no governance roles - the happy-path deletion target
const COOWNER_EMAIL = 'smoke-acctcoowner@example.org'; // promoted mid-run: Site Owner, village co-owner, listing co-owner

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

// Migration prechecks: 0004 (users.is_site_owner) and 0006 (listing_owners) must be applied.
try {
  d1(`SELECT is_site_owner FROM users LIMIT 1`);
} catch {
  console.error('users.is_site_owner missing - run `npm run db:migrate:local` first (migration 0004_roles.sql).');
  process.exit(1);
}
try {
  d1(`SELECT COUNT(*) AS n FROM listing_owners`);
} catch {
  console.error('listing_owners table missing - run `npm run db:migrate:local` first (migration 0006_listing_owners.sql).');
  process.exit(1);
}

// Deterministic state: wipe smoke-acct% identities/memberships/listings from previous runs.
execSync(`npx wrangler d1 execute village-hub-db --local --file="${join(ROOT, 'scripts', 'reset-smoke-account-delete.sql')}"`, { stdio: 'ignore' });

// --- 0. ensure SITE_OWNER_EMAILS in .dev.vars --------------------------------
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
    headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
    redirect: 'manual',
  });
  return {
    status: res.status,
    location: decodeURIComponent(res.headers.get('location') || ''),
    text: await res.text(),
    setCookie: res.headers.getSetCookie?.() ?? [],
  };
}

// fetch-alike for village-subdomain hosts: custom DNS lookup resolves any hostname to loopback
// (same pattern as smoke-listings.mjs / smoke-village.mjs). Node's fetch cannot override Host,
// hence node:http.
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

// --- 1. identities + bootstrap -------------------------------------------------
const ownerCookie = await signIn(OWNER_EMAIL);
check('env-allowlisted email signs in (session cookie issued)', Boolean(ownerCookie));
if (!ownerCookie) process.exit(1);
{
  const dashOwnerHtml = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: ownerCookie } })).text();
  const hasAdminCard = dashOwnerHtml.includes('Site Owner admin');
  check('Site Owner sees the admin card on /manage', hasAdminCard);
  if (!hasAdminCard) {
    console.error('\nSITE_OWNER_EMAILS is set but the running dev server did not pick it up.\nRestart `wrangler dev` once (it may not hot-reload .dev.vars) and re-run.');
    process.exit(1);
  }
}

const villagerCookie = await signIn(VILLAGER_EMAIL);
const plainCookie = await signIn(PLAIN_EMAIL);
const coownerCookie = await signIn(COOWNER_EMAIL);
check('village owner, plain user and future co-owner all get sessions', Boolean(villagerCookie && plainCookie && coownerCookie));

// Ids used for direct-D1 seeding below.
const villageId = Number(d1(`SELECT id FROM villages WHERE slug = 'smokeacctdel'`)[0]?.id ?? 0);
check('reset SQL seeded the smoke village with auto moderation', villageId > 0 && d1(`SELECT moderation_level AS lvl FROM villages WHERE id = ${villageId}`)[0]?.lvl === 'auto');
const villagerUserId = Number(d1(`SELECT id FROM users WHERE email = '${VILLAGER_EMAIL}'`)[0]?.id ?? 0);
const plainUserId = Number(d1(`SELECT id FROM users WHERE email = '${PLAIN_EMAIL}'`)[0]?.id ?? 0);
const coownerUserId = Number(d1(`SELECT id FROM users WHERE email = '${COOWNER_EMAIL}'`)[0]?.id ?? 0);
check('all smoke identities have users rows', [villagerUserId, plainUserId, coownerUserId].every((id) => id > 0));

// --- 2. danger-zone UI -----------------------------------------------------------
{
  const dashHtml = await (await fetch(`${BASE}/manage`, { headers: { cookie: plainCookie } })).text();
  check('/manage dashboard shows the danger-zone card', dashHtml.includes('Danger zone') && dashHtml.includes('name="confirm-delete"'));
  const interstitial = await (await fetch(`${BASE}/manage?confirm-delete=1`, { headers: { cookie: plainCookie } })).text();
  check('?confirm-delete=1 renders the typed-email interstitial posting to the guarded endpoint',
    interstitial.includes('Delete your account') && interstitial.includes('name="confirm_email"') && interstitial.includes('/api/manage/account/delete'));
}

// --- 3. validation guards (all non-destructive) ------------------------------------
{
  const anon = await postForm('/api/manage/account/delete', '', { confirm_email: PLAIN_EMAIL });
  check('unauthenticated POST is refused (sign in first)', anon.status === 302 && anon.location.includes('Please sign in first'));

  const getRes = await fetch(`${BASE}/api/manage/account/delete`, { redirect: 'manual' });
  check('GET on the delete endpoint is refused (method guard)', getRes.status === 302 && decodeURIComponent(getRes.headers.get('location') || '').includes('Method not allowed'));

  const badEmail = await postForm('/api/manage/account/delete', plainCookie, { confirm_email: 'not-an-email' });
  check('malformed confirmation email is refused', badEmail.status === 302 && badEmail.location.includes('valid email address') && badEmail.location.includes('confirm-delete=1'));

  const mismatch = await postForm('/api/manage/account/delete', plainCookie, { confirm_email: COOWNER_EMAIL });
  check("confirmation email that doesn't match the session is refused", mismatch.status === 302 && mismatch.location.includes('does not match your signed-in session'));

  check('refusals leave every account intact', Number(d1(`SELECT COUNT(*) AS n FROM users WHERE email IN ('${PLAIN_EMAIL}', '${COOWNER_EMAIL}')`)[0]?.n ?? -1) === 2);
}
// --- 4. sole-Village-Owner guard (Guard 2): refuse, then pass once a co-owner exists ----
{
  // Seed VILLAGER as the village's only owner and PLAIN as an editor (editor rows must NOT
  // block deletion - Guard 2 counts role='owner' rows only). Also seed an attribution post.
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO village_members (village_id, user_id, role) VALUES (${villageId}, ${villagerUserId}, 'owner'), (${villageId}, ${plainUserId}, 'editor')"`, { stdio: 'ignore' });
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO posts (village_id, author_email, body, featured) VALUES (${villageId}, '${VILLAGER_EMAIL}', 'attribution retention probe', 0)"`, { stdio: 'ignore' });
  check('seeded sole-Village-Owner membership + editor row + attribution post', Number(d1(`SELECT COUNT(*) AS n FROM village_members WHERE village_id = ${villageId}`)[0]?.n ?? -1) === 2);

  const refused = await postForm('/api/manage/account/delete', villagerCookie, { confirm_email: VILLAGER_EMAIL });
  check('sole Village Owner cannot self-delete (Guard 2 refuses)', refused.status === 302 && refused.location.includes('only Village Owner'));
  check('refused deletion leaves the account intact', Number(d1(`SELECT COUNT(*) AS n FROM users WHERE email = '${VILLAGER_EMAIL}'`)[0]?.n ?? -1) === 1);

  // Grant COOWNER as co-owner through the real endpoint, then retry: Guard 2 now passes.
  const grant = await postForm('/api/manage/villages/smokeacctdel/members/grant-owner', villagerCookie, { email: COOWNER_EMAIL });
  check('village owner can promote a co-owner (unblocks the guard)', grant.status === 302 && grant.location.startsWith('/manage?ok='));

  const del = await postForm('/api/manage/account/delete', villagerCookie, { confirm_email: VILLAGER_EMAIL });
  check('deletion succeeds once another Village Owner exists', del.status === 200 && del.text.includes('Account deleted'));
  // Governance audit trail (migration 0009): the erasure event rides in the SAME atomic batch as
  // the deletes - it must exist exactly once, naming the erased identity.
  const evErased = d1(`SELECT actor_email, target_type, target_id FROM governance_events WHERE action = 'account_erased' AND actor_email = '${VILLAGER_EMAIL}'`);
  check('erasure writes a governance_events row in the same batch (actor + users.id)', evErased.length === 1 && evErased[0].target_type === 'account' && String(evErased[0].target_id) === String(villagerUserId));
  check('success response clears the session cookie (Max-Age=0)', del.setCookie.some((c) => c.startsWith('vh_session=') && /Max-Age=0/i.test(c)));
  check('users row erased', Number(d1(`SELECT COUNT(*) AS n FROM users WHERE email = '${VILLAGER_EMAIL}'`)[0]?.n ?? -1) === 0);
  check('magic-link history wiped (rate-limit cooldown cannot outlive the account)', Number(d1(`SELECT COUNT(*) AS n FROM magic_links WHERE email = '${VILLAGER_EMAIL}'`)[0]?.n ?? -1) === 0);
  check('village membership erased, editor row untouched', Number(d1(`SELECT COUNT(*) AS n FROM village_members WHERE user_id = ${villagerUserId}`)[0]?.n ?? -1) === 0 && Number(d1(`SELECT COUNT(*) AS n FROM village_members WHERE user_id = ${plainUserId}`)[0]?.n ?? -1) === 1);
  check('attribution retained: post still shows the deleted author email (Decision ②)', d1(`SELECT body FROM posts WHERE author_email = '${VILLAGER_EMAIL}'`).length === 1);

  // Fleet review 2026-12-11 (High): sessions are bound to their users row, so the just-cleared
  // cookie must behave as anonymous everywhere - in particular it must NOT resurrect the erased
  // identity.
  const ghostHome = await vfetch('/', { headers: { cookie: villagerCookie } });
  check('stale cookie is treated as anonymous on the village page (no "Signed in as")', ghostHome.status === 200 && !(await ghostHome.text()).includes('Signed in as'));
  check('stale cookie cannot resurrect the deleted identity (users row stays erased)', Number(d1(`SELECT COUNT(*) AS n FROM users WHERE email = '${VILLAGER_EMAIL}'`)[0]?.n ?? -1) === 0);
  const ghostDash = await fetch(`${BASE}/manage`, { headers: { cookie: villagerCookie }, redirect: 'manual' });
  check('stale cookie gets no ghost /manage danger zone', !(await ghostDash.text()).includes('Danger zone'));
}
// --- 5. happy-path deletion + listing ownership succession (migration 0006 invariant) ----
{
  // L1: PLAIN owns, COOWNER co-owns → after deletion the pointer re-points at the oldest survivor.
  // L2: PLAIN owns alone → after deletion the pointer becomes NULL (empty owner set), per 0006.
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO listings (village_id, category_id, title, description, url, status, featured, kind, owner_user_id) VALUES (${villageId}, NULL, 'L1 succession target', '', '', 'published', 0, 'business', ${plainUserId}), (${villageId}, NULL, 'L2 orphaned pointer', '', '', 'published', 0, 'business', ${plainUserId})"`, { stdio: 'ignore' });
  const l1 = Number(d1(`SELECT id FROM listings WHERE village_id = ${villageId} AND title = 'L1 succession target'`)[0]?.id ?? 0);
  const l2 = Number(d1(`SELECT id FROM listings WHERE village_id = ${villageId} AND title = 'L2 orphaned pointer'`)[0]?.id ?? 0);
  check('seeded two owned listings in the smoke village', l1 > 0 && l2 > 0);
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO listing_owners (listing_id, user_id) VALUES (${l1}, ${plainUserId}), (${l1}, ${coownerUserId}), (${l2}, ${plainUserId})"`, { stdio: 'ignore' });

  const del = await postForm('/api/manage/account/delete', plainCookie, { confirm_email: PLAIN_EMAIL });
  check('plain user can self-delete (happy path)', del.status === 200 && del.text.includes('Account deleted'));
  check('users row erased', Number(d1(`SELECT COUNT(*) AS n FROM users WHERE email = '${PLAIN_EMAIL}'`)[0]?.n ?? -1) === 0);
  check('village memberships erased with the account', Number(d1(`SELECT COUNT(*) AS n FROM village_members WHERE user_id = ${plainUserId}`)[0]?.n ?? -1) === 0);
  const l1rows = d1(`SELECT owner_user_id FROM listings WHERE id = ${l1}`);
  check('L1 ownership re-points at the surviving co-owner (0006 invariant)', l1rows.length === 1 && Number(l1rows[0].owner_user_id ?? -1) === coownerUserId);
  const l2rows = d1(`SELECT owner_user_id FROM listings WHERE id = ${l2}`);
  check('L2 pointer becomes NULL when the owner set empties (0006 invariant)', l2rows.length === 1 && l2rows[0].owner_user_id == null);
  check('listing_owners rows for the deleted user are gone', Number(d1(`SELECT COUNT(*) AS n FROM listing_owners WHERE user_id = ${plainUserId}`)[0]?.n ?? -1) === 0);
  const l1set = d1(`SELECT user_id FROM listing_owners WHERE listing_id = ${l1}`);
  check('L1 owner set retains exactly the surviving co-owner', l1set.length === 1 && Number(l1set[0].user_id ?? -1) === coownerUserId);

  // Re-signing after deletion must work immediately: the handler wipes magic_links rows, so the
  // 60s per-email rate limit (routes/auth.js counts them) cannot block re-registration.
  const rebornCookie = await signIn(PLAIN_EMAIL);
  check('deleted identity can re-register by signing in again', Boolean(rebornCookie));
  const newId = Number(d1(`SELECT id FROM users WHERE email = '${PLAIN_EMAIL}'`)[0]?.id ?? 0);
  check('re-sign-in creates a fresh, role-less identity', newId > 0 && Number(d1(`SELECT is_site_owner AS f FROM users WHERE id = ${newId}`)[0]?.f ?? -1) === 0 && Number(d1(`SELECT COUNT(*) AS n FROM village_members WHERE user_id = ${newId}`)[0]?.n ?? -1) === 0);
}
// --- 6. last-Site-Owner guard (Guard 1) + successful Site Owner self-deletion --------
{
  // The guard counts ALL flagged users - a real local-dev Site Owner (e.g. the developer's own
  // email in SITE_OWNER_EMAILS, flagged by ensureSiteOwner at sign-in) would make OWNER_EMAIL
  // never "the last". Snapshot non-smoke-acct flags, clear them for this one check, then restore
  // exactly so real state is preserved (same pattern as smoke-roles.mjs §5).
  const realOwners = d1(`SELECT email FROM users WHERE is_site_owner = 1 AND email NOT LIKE 'smoke-acct%@example.org'`)
    .map((r) => String(r.email).replace(/'/g, "''"));
  const setFlags = (emails, value) => {
    if (!emails.length) return;
    execSync(`npx wrangler d1 execute village-hub-db --local --command "UPDATE users SET is_site_owner = ${value} WHERE email IN ('${emails.join("','")}')"`, { stdio: 'ignore' });
  };
  setFlags(realOwners, 0);
  const lastGuard = await postForm('/api/manage/account/delete', ownerCookie, { confirm_email: OWNER_EMAIL });
  check('last Site Owner cannot self-delete (Guard 1 refuses)', lastGuard.status === 302 && lastGuard.location.includes('last Site Owner'));
  setFlags(realOwners, 1);

  // Promote COOWNER through the real admin endpoint → OWNER is no longer "the last" and may delete.
  const promote = await postForm('/api/manage/site-owners', ownerCookie, { action: 'add', email: COOWNER_EMAIL });
  check('Site Owner can promote another Site Owner (unblocks Guard 1)', promote.status === 302 && promote.location.startsWith('/manage?ok='));
  const del = await postForm('/api/manage/account/delete', ownerCookie, { confirm_email: OWNER_EMAIL });
  check('Site Owner self-deletes once another Site Owner exists', del.status === 200 && del.text.includes('Account deleted'));
  check('users row erased for the deleted Site Owner', Number(d1(`SELECT COUNT(*) AS n FROM users WHERE email = '${OWNER_EMAIL}'`)[0]?.n ?? -1) === 0);

  // End-to-end proof the platform isn't stranded: the promoted owner still governs.
  const dashCo = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: coownerCookie } })).text();
  check('promoted Site Owner still sees the admin card (platform not stranded)', dashCo.includes('Site Owner admin'));
}

// --- 7. regressions ----------------------------------------------------------------
{
  const res = await fetch(`${BASE}/api/nope`);
  check('unknown /api route still returns 501 JSON', res.status === 501);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);