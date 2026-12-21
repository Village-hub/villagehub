#!/usr/bin/env node
/**
 * Roles & governance smoke test (Phase 5). Requires a running dev server whose stdout is
 * captured to dev-server.log (the console mail provider prints magic links there):
 *
 *   npm run db:migrate:local          # 0004_roles.sql must be applied first
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   node scripts/smoke-roles.mjs      (or: npm run smoke:roles)
 *
 * The script ensures SITE_OWNER_EMAILS is present in .dev.vars itself. If the running
 * wrangler dev did not hot-reload that change, it says so and exits - restart once, re-run.
 * Deterministic across runs: scripts/reset-smoke-roles.sql wipes smoke-pattern state first.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const LOG = join(ROOT, 'dev-server.log');
const DEV_VARS = join(ROOT, '.dev.vars');

// Fixed smoke identities (all match the reset SQL's LIKE 'smoke-%@example.org' pattern).
const OWNER_EMAIL = 'smoke-siteowner@example.org'; // bootstrapped via SITE_OWNER_EMAILS env allowlist
const VILLAGER_EMAIL = 'smoke-villager@example.org'; // requester of the approved village request → Village Owner
const PLAIN_EMAIL = 'smoke-plainroles@example.org'; // signed in, holds no roles at all
const COOWNER_EMAIL = 'smoke-coowner@example.org'; // granted co-owner, but only after signing in once
const ADDED_EMAIL = 'smoke-addedowner@example.org'; // added then removed via the admin card path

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

// Migration precheck: 0004 must be applied before anything else makes sense.
try {
  d1(`SELECT is_site_owner FROM users LIMIT 1`);
} catch {
  console.error('users.is_site_owner missing - run `npm run db:migrate:local` first (migration 0004_roles.sql).');
  process.exit(1);
}

// Deterministic state: wipe smoke-pattern roles/villages/requests from previous runs.
execSync(`npx wrangler d1 execute village-hub-db --local --file="${join(ROOT, 'scripts', 'reset-smoke-roles.sql')}"`, { stdio: 'ignore' });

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
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
    redirect: 'manual',
  });
  return { status: res.status, location: decodeURIComponent(res.headers.get('location') || '') };
}

// --- 1. env-allowlisted bootstrap + admin card visibility ------------------------
const ownerCookie = await signIn(OWNER_EMAIL);
check('env-allowlisted email signs in (session cookie issued)', Boolean(ownerCookie));
if (!ownerCookie) process.exit(1);
const dashOwnerHtml = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: ownerCookie } })).text();
const hasAdminCard = dashOwnerHtml.includes('Site Owner admin');
check('Site Owner sees the admin card on /manage', hasAdminCard);
if (!hasAdminCard) {
  console.error('\nSITE_OWNER_EMAILS is set but the running dev server did not pick it up.\nRestart `wrangler dev` once (it may not hot-reload .dev.vars) and re-run.');
  process.exit(1);
}

// --- 2. a signed-in user with no roles sees no admin card, and is blocked --------
const plainCookie = await signIn(PLAIN_EMAIL);
check('plain signer gets a session', Boolean(plainCookie));
const dashPlainHtml = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: plainCookie } })).text();
check('plain user does NOT see the admin card', !dashPlainHtml.includes('Site Owner admin'));
{
  const r = await postForm('/api/manage/site-owners', plainCookie, { action: 'add', email: COOWNER_EMAIL });
  check('non-Site-Owner POST to /api/manage/site-owners is refused (err banner)', r.status === 302 && r.location.includes('/manage?err=') && r.location.includes('Site Owner approval required'));
}

const firstGrant = '/api/manage/villages/smokefirst/members/grant-owner';
check('only Site Owners see the vacant village form', dashOwnerHtml.includes(firstGrant) && !dashPlainHtml.includes(firstGrant));
const denied = await postForm(firstGrant, plainCookie, { email: PLAIN_EMAIL });
check('an ownerless village still requires approval', denied.location.includes('Only an owner'));
await postForm(firstGrant.replace('grant-owner', 'grant-editor'), ownerCookie, { email: PLAIN_EMAIL });
const appointed = await postForm(firstGrant, ownerCookie, { email: PLAIN_EMAIL });
check('Site Owner can appoint the first owner', appointed.location.includes('is now a Village owner'));
check('filled vacancy disappears', !(await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: ownerCookie } })).text()).includes(firstGrant));

// --- 3. Site Owner approves a village request → village + owner are created ------
{
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO village_requests (requested_slug, contact_email, note) VALUES ('smokeshire', '${VILLAGER_EMAIL}', 'from smoke test')"`, { stdio: 'ignore' });
  const rows = d1(`SELECT id FROM village_requests WHERE requested_slug = 'smokeshire' AND status = 'pending'`);
  check('seeded pending village request is visible in D1', rows.length === 1);
  const reqId = rows[0]?.id;

  // The admin card lists it with approve/reject forms.
  const dashHtml = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: ownerCookie } })).text();
  check('admin card lists the pending request with Approve/Reject forms', dashHtml.includes(`/api/manage/village-requests/${reqId}/approve`) && dashHtml.includes(`/api/manage/village-requests/${reqId}/reject`));

  const r = await postForm(`/api/manage/village-requests/${reqId}/approve`, ownerCookie, {});
  check('approve redirects back to /manage with an ok banner', r.status === 302 && r.location.startsWith('/manage?ok='));

  const village = d1(`SELECT id, name FROM villages WHERE slug = 'smokeshire'`);
  check('approval created the village row (name title-cased from slug)', village.length === 1 && village[0].name === 'Smokeshire');
  const membership = d1(`SELECT vm.role FROM village_members vm JOIN users u ON u.id = vm.user_id WHERE vm.village_id = ${village[0]?.id ?? 0} AND u.email = '${VILLAGER_EMAIL}'`);
  check('requester was granted Village Owner', membership.length === 1 && membership[0].role === 'owner');
  const stamped = d1(`SELECT status, reviewed_by FROM village_requests WHERE id = ${reqId}`);
  check('request stamped approved + reviewed_by audit columns', stamped.length === 1 && stamped[0].status === 'approved' && stamped[0].reviewed_by === OWNER_EMAIL);

  // Governance audit trail (migration 0009): the approval is recorded with the new village's slug.
  const evApproved = d1(`SELECT actor_email, target_type, target_id, village_slug FROM governance_events WHERE action = 'village_request_approved' AND actor_email = '${OWNER_EMAIL}'`);
  check('approval writes a governance_events row (actor + request id + village slug)', evApproved.length === 1 && evApproved[0].target_type === 'village_request' && String(evApproved[0].target_id) === String(reqId) && evApproved[0].village_slug === 'smokeshire');

  // Double-review guard: the request is no longer pending.
  const again = await postForm(`/api/manage/village-requests/${reqId}/approve`, ownerCookie, {});
  check('re-approving a reviewed request is refused', again.status === 302 && again.location.includes('already been reviewed'));
}

// --- 4. Site Owner rejects a village request → audit stamped, no village ---------
{
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO village_requests (requested_slug, contact_email) VALUES ('rejectshire', '${VILLAGER_EMAIL}')"`, { stdio: 'ignore' });
  const rows = d1(`SELECT id FROM village_requests WHERE requested_slug = 'rejectshire' AND status = 'pending'`);
  check('seeded second request is pending', rows.length === 1);
  const r = await postForm(`/api/manage/village-requests/${rows[0]?.id}/reject`, ownerCookie, {});
  check('reject redirects back to /manage with an ok banner', r.status === 302 && r.location.startsWith('/manage?ok='));
  const stamped = d1(`SELECT status, reviewed_by, reviewed_at FROM village_requests WHERE id = ${rows[0]?.id}`);
  check('rejection stamps status + reviewed_by/reviewed_at audit columns', stamped.length === 1 && stamped[0].status === 'rejected' && stamped[0].reviewed_by === OWNER_EMAIL && Boolean(stamped[0].reviewed_at));
  check('no village created for the rejected request', d1(`SELECT id FROM villages WHERE slug = 'rejectshire'`).length === 0);

  // Governance audit trail (migration 0009): rejection recorded too - no village_slug (none exists).
  const evRejected = d1(`SELECT actor_email, target_type, target_id, village_slug FROM governance_events WHERE action = 'village_request_rejected' AND actor_email = '${OWNER_EMAIL}'`);
  check('rejection writes a governance_events row (no village slug)', evRejected.length === 1 && evRejected[0].target_type === 'village_request' && String(evRejected[0].target_id) === String(rows[0]?.id) && evRejected[0].village_slug === '');
}

// --- 5. Site Owner management: add, end-to-end sign-in, remove, last-owner guard --
{
  const add = await postForm('/api/manage/site-owners', ownerCookie, { action: 'add', email: ADDED_EMAIL });
  check('Site Owner can add another Site Owner by email', add.status === 302 && add.location.startsWith('/manage?ok='));
  const flag = d1(`SELECT is_site_owner FROM users WHERE email = '${ADDED_EMAIL}'`);
  check('added owner has a users row flagged is_site_owner=1', flag.length === 1 && Number(flag[0].is_site_owner) === 1);
  // Governance audit trail (migration 0009): add + remove each leave an event naming the target.
  const evAdded = d1(`SELECT actor_email FROM governance_events WHERE action = 'site_owner_added' AND detail = '${ADDED_EMAIL}'`);
  check('Site Owner addition writes a governance_events row', evAdded.length === 1 && evAdded[0].actor_email === OWNER_EMAIL);

  // End-to-end proof: the admin-added Site Owner can sign in and sees the admin card.
  const addedCookie = await signIn(ADDED_EMAIL);
  const dashAdded = await (await fetch(`${BASE}/manage?section=site`, { headers: { cookie: addedCookie } })).text();
  check('admin-added Site Owner sees the admin card after signing in', dashAdded.includes('Site Owner admin'));

  const rm = await postForm('/api/manage/site-owners', ownerCookie, { action: 'remove', email: ADDED_EMAIL });
  check('Site Owner can remove another Site Owner', rm.status === 302 && rm.location.startsWith('/manage?ok='));
  const evRemoved = d1(`SELECT actor_email FROM governance_events WHERE action = 'site_owner_removed' AND detail = '${ADDED_EMAIL}'`);
  check('Site Owner removal writes a governance_events row', evRemoved.length === 1 && evRemoved[0].actor_email === OWNER_EMAIL);

  // The last-owner guard counts ALL flagged users - a real local-dev Site Owner (e.g. the
  // developer's own email in SITE_OWNER_EMAILS, flagged by ensureSiteOwner at sign-in) would
  // make OWNER_EMAIL never "the last". Snapshot non-smoke flags, clear them for this one check,
  // then restore exactly so real state is preserved.
  const realOwners = d1(`SELECT email FROM users WHERE is_site_owner = 1 AND email NOT LIKE 'smoke-%@example.org'`)
    .map((r) => String(r.email).replace(/'/g, "''"));
  const setFlags = (emails, value) => {
    if (!emails.length) return;
    execSync(`npx wrangler d1 execute village-hub-db --local --command "UPDATE users SET is_site_owner = ${value} WHERE email IN ('${emails.join("','")}')`, { stdio: 'ignore' });
  };
  setFlags(realOwners, 0);
  const lastGuard = await postForm('/api/manage/site-owners', ownerCookie, { action: 'remove', email: OWNER_EMAIL });
  check('removing the last remaining Site Owner is refused', lastGuard.status === 302 && lastGuard.location.includes('Cannot remove the last Site Owner'));
  setFlags(realOwners, 1);
}

// --- 6. co-owner granting rules (v1: target must have signed in once) --------------
{
  const villageId = d1(`SELECT id FROM villages WHERE slug = 'smokeshire'`)[0]?.id;
  const noPriv = await postForm(`/api/manage/villages/smokeshire/members/grant-owner`, plainCookie, { email: COOWNER_EMAIL });
  check('user with no role cannot grant co-owners', noPriv.status === 302 && noPriv.location.includes('Only an owner'));

  const beforeRow = await postForm(`/api/manage/villages/smokeshire/members/grant-owner`, ownerCookie, { email: COOWNER_EMAIL });
  check('granting to an email that never signed in is refused (v1 rule)', beforeRow.status === 302 && beforeRow.location.includes('has not signed in yet'));

  await signIn(COOWNER_EMAIL); // now COOWNER_EMAIL has a users row
  const villagerCookie = await signIn(VILLAGER_EMAIL); // approved requester → Village Owner of smokeshire
  const okGrant = await postForm(`/api/manage/villages/smokeshire/members/grant-owner`, villagerCookie, { email: COOWNER_EMAIL });
  check('village owner can grant a co-owner who has an account', okGrant.status === 302 && okGrant.location.startsWith('/manage?ok='));
  const owners = d1(`SELECT COUNT(*) AS n FROM village_members vm JOIN users u ON u.id = vm.user_id WHERE vm.village_id = ${villageId} AND vm.role = 'owner'`);
  check('smokeshire now has exactly two Village Owners', Number(owners[0]?.n) === 2);

  // Governance audit trail (migration 0009): the grant names actor, village and target in detail.
  const evGrant = d1(`SELECT actor_email, village_slug, detail FROM governance_events WHERE action = 'village_role_granted' AND village_slug = 'smokeshire'`);
  check('role grant writes a governance_events row (actor + village + role/target detail)', evGrant.length === 1 && evGrant[0].actor_email === VILLAGER_EMAIL && evGrant[0].village_slug === 'smokeshire' && String(evGrant[0].detail).includes(COOWNER_EMAIL));
}

// --- 7. regressions ----------------------------------------------------------------
{
  const res = await fetch(`${BASE}/api/nope`);
  check('unknown /api route still returns 501 JSON', res.status === 501);
  const getRes = await fetch(`${BASE}/api/manage/site-owners`, { redirect: 'manual' });
  check('GET on an admin endpoint is refused (method guard)', getRes.status === 302 && decodeURIComponent(getRes.headers.get('location') || '').includes('Method not allowed'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
