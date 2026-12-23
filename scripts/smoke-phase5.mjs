#!/usr/bin/env node
/**
 * Phase 5 self-serve smoke test - feed posting, pinning exclusivity, group pages,
 * editor-role limits and owner-mediated listing claims. Requires a running dev server
 * whose stdout is captured to dev-server.log (the console mail provider prints magic
 * links there):
 *
 *   npm run db:migrate:local          # 0003/0004 columns must exist
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   node scripts/smoke-phase5.mjs     (or: npm run smoke:phase5)
 *
 * Runs against a dedicated village ('smokephase5', moderation_level='auto') that the
 * script seeds itself; scripts/reset-smoke-phase5.sql wipes its state first, so every
 * run is deterministic. Village-subdomain requests go through vfetch(), which overrides
 * DNS lookup per-request (same pattern as smoke-village.mjs - Node on Windows does not
 * resolve *.localhost). Session cookies are stateless HMAC values verified by email only,
 * so the apex sign-in cookie works unchanged on the subdomain host.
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
const VILLAGE_SLUG = 'smokephase5';
const VILLAGE_HOST = process.env.VILLAGE_HOST || `${VILLAGE_SLUG}.localhost`;

// Fixed smoke identities (all match the reset SQL's LIKE 'smoke-%@example.org' pattern).
const OWNER_EMAIL = 'smoke-p5owner@example.org';
const EDITOR_EMAIL = 'smoke-p5editor@example.org'; // granted Village Editor mid-run by the owner
const PLAIN_EMAIL = 'smoke-p5plain@example.org';   // signed in, holds no roles - negative checks
const GHOST_EMAIL = 'smoke-p5ghost@example.org';   // never signs in - v1 grant-rule target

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

// Encoding-aware log read: Windows PowerShell 5.1 redirects stdout as UTF-16LE *with BOM*;
// reading those bytes as utf8 yields NUL-interleaved text in which the token regex never
// matches. Detect the BOM and decode accordingly (same fix as the other suites).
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

// D1 access for state checks/seeding (same local DB the dev server uses).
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

/**
 * fetch-alike for village-subdomain hosts: resolves any hostname to loopback via a custom
 * DNS lookup, so <slug>.localhost works without OS-level resolution (smoke-village.mjs
 * pattern - Node on Windows does not resolve *.localhost natively).
 */
function vfetch(pathname, { host = VILLAGE_HOST, method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = nodeRequest(
      {
        hostname: '127.0.0.1',
        port: Number(new URL(BASE).port || (new URL(BASE).protocol === 'https:' ? 443 : 80)),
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

// SQL fragment: the smoke village's id, resolved inline so every query is self-contained.
const VID = `(SELECT id FROM villages WHERE slug = '${VILLAGE_SLUG}')`;

// Migration precheck: Phase 5 columns must exist before anything else makes sense.
try {
  d1(`SELECT featured FROM posts LIMIT 1`);
  d1(`SELECT owner_user_id, kind FROM listings LIMIT 1`);
  d1(`SELECT COUNT(*) AS n FROM group_pages`);
} catch {
  console.error('Phase 5 schema missing - run `npm run db:migrate:local` first (migrations 0003/0004).');
  process.exit(1);
}

// Deterministic state: wipe the smoke village's child rows + magic-link rate-limit counters.
execSync(`npx wrangler d1 execute village-hub-db --local --file="${join(ROOT, 'scripts', 'reset-smoke-phase5.sql')}"`, { stdio: 'ignore' });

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

/** POST a form to a village-subdomain path (feed posting lives on the subdomain host). */
async function vpost(pathname, cookie, fields) {
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (cookie) headers.cookie = cookie;
  return vfetch(pathname, { method: 'POST', headers, body: new URLSearchParams(fields).toString() });
}

// --- 1. explicit owner grant + moderator UI visibility --------------------------------
const ownerCookie = await signIn(OWNER_EMAIL);
check('owner identity signs in (session cookie issued)', Boolean(ownerCookie));
if (!ownerCookie) { console.error(`No session for ${OWNER_EMAIL} - is ${LOG} being written?`); process.exit(1); }
{
  const anonHtml = await (await vfetch('/')).text();
  check('village home renders for anonymous visitors', anonHtml.includes('Smoke Phase Five'));
  check('anonymous visitor sees no Post-to-feed button', !anonHtml.includes('/post"'));

  const ownerHome = await (await vfetch('/', { headers: { cookie: ownerCookie } })).text();
  check('signed-in village home greets the user', ownerHome.includes('Signed in as'));
  check('owner sees the Post-to-feed button on village home', ownerHome.includes(`href="${villagePrefix(VILLAGE_HOST)}/post"`));

  const membership = d1(`SELECT vm.role FROM village_members vm JOIN users u ON u.id = vm.user_id WHERE vm.village_id = ${VID} AND u.email = '${OWNER_EMAIL}'`);
  check('owner fixture has Village Owner membership', membership.length === 1 && membership[0].role === 'owner');

  const dashHtml = await (await fetch(`${BASE}/manage?section=account`, { headers: { cookie: ownerCookie } })).text();
  check('/manage dashboard lists the owned village for its owner', dashHtml.includes('Smoke Phase Five') || dashHtml.includes(VILLAGE_SLUG));
}

// --- 2. feed posting gating --------------------------------------------------------
let plainCookie;
{
  const anonRes = await vpost('/post', undefined, { body: 'anonymous attempt' });
  check('anonymous POST /post is refused with the role banner', (await anonRes.text()).includes('Only Village Owners and listing owners can post here'));

  plainCookie = await signIn(PLAIN_EMAIL);
  check('plain signer gets a session', Boolean(plainCookie));
  const plainHtml = await (await vpost('/post', plainCookie, { body: 'plain attempt' })).text();
  check('signed-in user with no role cannot post to the feed', plainHtml.includes('Only Village Owners and listing owners can post here'));

  const refused = d1(`SELECT COUNT(*) AS n FROM posts WHERE village_id = ${VID}`);
  check('no posts row created for refused attempts', Number(refused[0]?.n ?? -1) === 0);

  const ownerPost = await vpost('/post', ownerCookie, { body: `Owner feed post ${Date.now()}` });
  check('owner POST /post publishes (Posted! banner)', (await ownerPost.text()).includes('Your post is live'));

  const emptyRes = await vpost('/post', ownerCookie, { body: '   ' });
  check('empty feed post is refused with a form error', (await emptyRes.text()).includes('Please write something first'));

  const one = d1(`SELECT COUNT(*) AS n FROM posts WHERE village_id = ${VID}`);
  check('exactly one posts row exists after the owner post', Number(one[0]?.n) === 1);
}

// --- 3. editor grant flow and its governance limits ----------------------------------
let editorCookie;
{
  const noPriv = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/members/grant-editor`, plainCookie, { email: EDITOR_EMAIL });
  check('user with no role cannot grant village roles', noPriv.status === 302 && noPriv.location.includes('Only an owner'));

  const ghostGrant = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/members/grant-editor`, ownerCookie, { email: GHOST_EMAIL });
  check('granting to an email that never signed in is refused (v1 rule)', ghostGrant.status === 302 && ghostGrant.location.includes('has not signed in yet'));

  editorCookie = await signIn(EDITOR_EMAIL); // creates the users row → grantable now
  check('editor identity signs in', Boolean(editorCookie));
  const okGrant = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/members/grant-editor`, ownerCookie, { email: EDITOR_EMAIL });
  check('owner can grant a Village Editor who has an account', okGrant.status === 302 && okGrant.location.startsWith('/manage?ok='));

  const membership = d1(`SELECT vm.role FROM village_members vm JOIN users u ON u.id = vm.user_id WHERE vm.village_id = ${VID} AND u.email = '${EDITOR_EMAIL}'`);
  check('editor identity holds the editor role in D1', membership.length === 1 && membership[0].role === 'editor');

  const edDash = await (await fetch(`${BASE}/manage?section=account`, { headers: { cookie: editorCookie } })).text();
  check('editor dashboard lists the moderatable village', edDash.includes('Smoke Phase Five') || edDash.includes(VILLAGE_SLUG));

  // Editor privileges alone do not confer publishing rights.
  await sleep(1100); // ensure a distinct created_at second from the owner's post (ordering check below)
  const edPost = await vpost('/post', editorCookie, { body: `Editor feed post ${Date.now()}` });
  check('Village Editor cannot publish', (await edPost.text()).includes('Only Village Owners and listing owners'));
  await vpost('/post', ownerCookie, { body: 'Second owner announcement' });

  // ...but governance endpoints stay owner-only.
  const edGrant = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/members/grant-owner`, editorCookie, { email: PLAIN_EMAIL });
  check('editor cannot grant village roles (governance stays owner-only)', edGrant.status === 302 && edGrant.location.includes('Only an owner'));

  const edSettings = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/settings`, editorCookie, { moderation_level: 'approve_all' });
  check('editor cannot change the moderation level', edSettings.status === 302 && edSettings.location.includes('Only an owner'));
  const level = d1(`SELECT moderation_level FROM villages WHERE slug = '${VILLAGE_SLUG}'`);
  check('village moderation level unchanged after editor attempt', String(level[0]?.moderation_level) === 'auto');

  // Owner CAN change it - and we restore 'auto' for the next run.
  const ownSettings = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/settings`, ownerCookie, { moderation_level: 'approve_all' });
  check('owner can change the moderation level', ownSettings.status === 302 && ownSettings.location.startsWith('/manage?ok='));
  const back = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/settings`, ownerCookie, { moderation_level: 'auto' });
  const restored = d1(`SELECT moderation_level FROM villages WHERE slug = '${VILLAGE_SLUG}'`);
  check('moderation level restored to auto for repeatability', back.status === 302 && String(restored[0]?.moderation_level) === 'auto');
}

// --- 4. listing review queue + owner-mediated claims -----------------------------------
{
  // Seed an unowned pending listing directly in D1: anonymous /submit submissions leave
  // owner_user_id NULL - that is the claimable state this endpoint mediates.
  execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO listings (village_id, category_id, title, description, url, status, featured, kind, owner_user_id) VALUES (${VID}, NULL, 'P5 claim target', '', '', 'pending', 0, 'business', NULL)"`, { stdio: 'ignore' });
  const rows = d1(`SELECT id FROM listings WHERE village_id = ${VID} AND status = 'pending'`);
  check('seeded pending listing is visible in D1', rows.length === 1);
  const listingId = rows[0]?.id;

  // Governance stays owner-only: editor cannot review the queue…
  const edApprove = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/${listingId}/approve`, editorCookie, {});
  check('editor cannot approve listings', edApprove.status === 302 && edApprove.location.includes('Only an owner'));
  const stillPending = d1(`SELECT status FROM listings WHERE id = ${listingId}`);
  check('listing stays pending after the refused editor approval', String(stillPending[0]?.status) === 'pending');

  // …and cannot record a claim either (the self-elevation hole fixed today).
  const plainClaim = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/claim`, plainCookie, { listing_id: String(listingId) });
  check('signed-in user with no role cannot record a listing claim', plainClaim.status === 302 && plainClaim.location.includes('Only an owner of that village'));
  const edClaim = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/claim`, editorCookie, { listing_id: String(listingId) });
  check('Village Editor cannot record a listing claim (no self-elevation path)', edClaim.status === 302 && edClaim.location.includes('Only an owner of that village'));
  const unowned = d1(`SELECT owner_user_id FROM listings WHERE id = ${listingId}`);
  check('listing remains unowned after refused claims', unowned.length === 1 && unowned[0].owner_user_id == null);

  // Owner claim succeeds and stamps the emergent business/group-owner identity.
  const ownClaim = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/claim`, ownerCookie, { listing_id: String(listingId) });
  check('village owner can record a listing claim', ownClaim.status === 302 && ownClaim.location.includes('Claim recorded'));
  const claimed = d1(`SELECT l.owner_user_id, u.email FROM listings l JOIN users u ON u.id = l.owner_user_id WHERE l.id = ${listingId}`);
  check('claim stamps owner_user_id with the owner identity', claimed.length === 1 && String(claimed[0].email) === OWNER_EMAIL);

  // Migration 0006 invariant: the claim also seeds the listing_owners set.
  const loAfterClaim = d1(`SELECT COUNT(*) AS n FROM listing_owners WHERE listing_id = ${listingId}`);
  check('claim seeds exactly one listing_owners row', Number(loAfterClaim[0]?.n) === 1);

  // The claim's grantVillageRole call must be a no-op for an existing owner (no duplicate row).
  const memberships = d1(`SELECT COUNT(*) AS n FROM village_members WHERE village_id = ${VID} AND user_id = (SELECT id FROM users WHERE email = '${OWNER_EMAIL}')`);
  check('owner claim does not duplicate the owner membership row', Number(memberships[0]?.n) === 1);

  // Re-claiming an owned listing is refused.
  const reClaim = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/claim`, ownerCookie, { listing_id: String(listingId) });
  check('re-claiming an already-owned listing is refused', reClaim.status === 302 && reClaim.location.includes('already has an owner'));

  // Owner approval of the (now claimed) pending listing still works - claims don't touch review.
  const approve = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/${listingId}/approve`, ownerCookie, {});
  check('owner can approve a listing', approve.status === 302 && approve.location.startsWith('/manage?ok='));
}

// --- 4b. listing ownership succession (migration 0006) -----------------------------------
{
  // A second listing owned by the plain user - seeded via /submit on the auto village, which
  // stamps owner_user_id AND (new invariant) a matching listing_owners row.
  const submit = await vpost('/submit', plainCookie, { mode_0: 'arrange', title: 'P5 succession target', description: '', url: '' });
  check('plain user can submit a listing on the auto village', (await submit.text()).includes('is live'));
  const rows = d1(`SELECT id FROM listings WHERE village_id = ${VID} AND title = 'P5 succession target'`);
  check('submitted listing is visible in D1', rows.length === 1);
  const listingId = rows[0]?.id;
  const loSeed = d1(`SELECT COUNT(*) AS n FROM listing_owners WHERE listing_id = ${listingId}`);
  check('/submit stamps the submitter into listing_owners (migration 0006 invariant)', Number(loSeed[0]?.n) === 1);

  // v1 rule: ownership targets must already have signed in once.
  const ghostAdd = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'add', email: GHOST_EMAIL });
  check('adding an owner who never signed in is refused (v1 rule)', ghostAdd.status === 302 && ghostAdd.location.includes('has not signed in yet'));

  // Governance override: the Village Owner CAN manage ownership of any listing in their village…
  const govAdd = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, ownerCookie, { listing_id: String(listingId), action: 'add', email: EDITOR_EMAIL });
  check('village owner can manage ownership via the governance override', govAdd.status === 302 && govAdd.location.includes('is now an owner'));
  const loAfterGov = d1(`SELECT COUNT(*) AS n FROM listing_owners WHERE listing_id = ${listingId}`);
  check('governance override adds the editor to the owner set', Number(loAfterGov[0]?.n) === 2);

  // …but self-serve add by the actual listing owner works too.
  const plainAdd = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'add', email: OWNER_EMAIL });
  check('listing owner can add a co-owner self-serve', plainAdd.status === 302 && plainAdd.location.includes('is now an owner'));

  // Self-serve removal of the governance-added editor; set returns to two.
  const edRemove = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'remove', email: EDITOR_EMAIL });
  check('current listing owner can remove a co-owner self-serve', edRemove.status === 302 && edRemove.location.includes('is no longer an owner'));
  const loAfterRemove = d1(`SELECT COUNT(*) AS n FROM listing_owners WHERE listing_id = ${listingId}`);
  check('owner set is back to two after the removal', Number(loAfterRemove[0]?.n) === 2);

  // Removing a registered user who is not in the owner set is refused. Target must be a signed-in
  // user (the v1-rule guard at admin.js rejects unknown emails earlier with 'has not signed in yet');
  // EDITOR was removed from this listing's owners just above, so they are exactly that case.
  const notMember = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'remove', email: EDITOR_EMAIL });
  check('removing someone who is not an owner is refused', notMember.status === 302 && notMember.location.includes('is not currently an owner'));

  // Last-owner guard: with two owners left, one removal succeeds and the next refuses.
  const firstRemove = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'remove', email: OWNER_EMAIL });
  check('co-owner can be removed while another owner remains', firstRemove.status === 302 && firstRemove.location.includes('is no longer an owner'));
  const lastRemove = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'remove', email: PLAIN_EMAIL });
  check('removing the last owner is refused - add a replacement first', lastRemove.status === 302 && lastRemove.location.includes('Cannot remove the last owner'));

  // Transfer: primary ownership moves to a new co-owner and the old primary is demoted out.
  const transferAdd = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'add', email: EDITOR_EMAIL });
  check('owner can add a replacement before transferring', transferAdd.status === 302 && transferAdd.location.includes('is now an owner'));
  const transfer = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'transfer', email: EDITOR_EMAIL });
  check('primary owner can transfer ownership to a co-owner', transfer.status === 302 && transfer.location.includes('transferred'));
  const afterTransfer = d1(`SELECT l.owner_user_id, u.email FROM listings l JOIN users u ON u.id = l.owner_user_id WHERE l.id = ${listingId}`);
  check('transfer moves the primary pointer to the new owner', afterTransfer.length === 1 && String(afterTransfer[0].email) === EDITOR_EMAIL);
  const loAfterTransfer = d1(`SELECT COUNT(*) AS n FROM listing_owners WHERE listing_id = ${listingId}`);
  check('old primary is demoted out of the set on transfer', Number(loAfterTransfer[0]?.n) === 1);

  // The demoted user can no longer manage ownership; the new owner's dashboard shows the card.
  const refusedAdd = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/listings/owners`, plainCookie, { listing_id: String(listingId), action: 'add', email: PLAIN_EMAIL });
  check('demoted user cannot manage ownership after transfer', refusedAdd.status === 302 && refusedAdd.location.includes('Only an owner of that listing'));
  const edDash = await (await fetch(`${BASE}/manage?section=business`, { headers: { cookie: editorCookie } })).text();
  check('new primary owner sees their pages with succession forms', edDash.includes('My businesses and groups') && edDash.includes('Transfer ownership to them'));
  // …and the demoted user's dashboard shows no such card (it renders only for listing owners).
  const plainDash = await (await fetch(`${BASE}/manage?section=business`, { headers: { cookie: plainCookie } })).text();
  check('demoted user sees no owned pages', !plainDash.includes('My businesses and groups'));

  // Cleanup so later sections/runs start clean: remove the succession listing (cascades owners).
  execSync(`npx wrangler d1 execute village-hub-db --local --command "DELETE FROM listings WHERE id = ${listingId}"`, { stdio: 'ignore' });
}

// --- 5. feed moderation: pinning exclusivity, unpin, delete ------------------------------
{
  const posts = d1(`SELECT id, author_email, body FROM posts WHERE village_id = ${VID} ORDER BY id ASC`);
  check('two feed posts exist (both by owner)', posts.length === 2);
  const postA = posts[0]; // owner's - older created_at
  const postB = posts[1]; // second announcement
  check('moderation keeps author identities', postA.author_email === OWNER_EMAIL && postB.author_email === OWNER_EMAIL);

  const featureA = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/posts/${postA.id}/feature`, ownerCookie, {});
  check('owner can pin a feed post', featureA.status === 302 && featureA.location.includes('Pinned'));
  let featured = d1(`SELECT COUNT(*) AS n FROM posts WHERE village_id = ${VID} AND featured = 1`);
  check('exactly one post is featured after pinning', Number(featured[0]?.n) === 1);

  // Home orders the pinned post first and shows the 📌 marker.
  const homeHtml = await (await vfetch('/')).text();
  check('village home shows the pin marker on the featured post', homeHtml.includes('📌'));
  const rss = await (await vfetch('/feed')).text();
  for (const [surface, text] of [['village', homeHtml], ['RSS', rss]]) {
    check(surface + ' contains both posts', posts.every(p => text.includes(p.body)));
    check(surface + ' omits private author addresses', !text.includes(OWNER_EMAIL) && !text.includes(EDITOR_EMAIL));
  }
  check('featured post is ordered above the unpinned one', homeHtml.indexOf(String(postA.body)) < homeHtml.indexOf(String(postB.body)));

  // Pinning is exclusive per village: featuring B unfeatures A.
  const featureB = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/posts/${postB.id}/feature`, ownerCookie, {});
  check('owner can pin a second feed post', featureB.status === 302 && featureB.location.includes('Pinned'));
  const flags = d1(`SELECT id, featured FROM posts WHERE village_id = ${VID} ORDER BY id ASC`);
  const flagA = Number(flags.find((p) => String(p.id) === String(postA.id))?.featured ?? -1);
  const flagB = Number(flags.find((p) => String(p.id) === String(postB.id))?.featured ?? -1);
  check('pinning is exclusive - only the newest pin stays featured', flagA === 0 && flagB === 1);

  // Unpin clears it; the marker disappears from home.
  const unfeature = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/posts/${postB.id}/unfeature`, ownerCookie, {});
  check('owner can unpin a feed post', unfeature.status === 302 && unfeature.location.includes('Unpinned'));
  featured = d1(`SELECT COUNT(*) AS n FROM posts WHERE village_id = ${VID} AND featured = 1`);
  check('no post is featured after unpinning', Number(featured[0]?.n) === 0);
  const homeAfter = await (await vfetch('/')).text();
  check('home no longer shows the pin marker', !homeAfter.includes('📌'));

  // Content moderation accepts owner OR editor - the editor can pin too.
  const edFeature = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/posts/${postA.id}/feature`, editorCookie, {});
  check('Village Editor can pin a feed post', edFeature.status === 302 && edFeature.location.includes('Pinned'));

  // Delete removes the row and its home rendering.
  const del = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/posts/${postB.id}/delete`, ownerCookie, {});
  check('owner can delete a feed post', del.status === 302 && del.location.includes('Deleted'));
  const left = d1(`SELECT COUNT(*) AS n FROM posts WHERE village_id = ${VID}`);
  check('deleted post is gone from D1', Number(left[0]?.n) === 1);
  const homeDel = await (await vfetch('/')).text();
  check('home no longer renders the deleted post body', !homeDel.includes(String(postB.body)));

  // Governance audit trail (migration 0009): the post row is gone, so this event IS the record -
  // actor, target post id and the author's email survive in detail.
  const evDeleted = d1(`SELECT actor_email, target_type, target_id, village_slug, detail FROM governance_events WHERE action = 'post_deleted'`);
  check('feed-post deletion writes a governance_events row (actor + post id + author detail)', evDeleted.length === 1 && evDeleted[0].actor_email === OWNER_EMAIL && evDeleted[0].target_type === 'post' && String(evDeleted[0].target_id) === String(postB.id) && evDeleted[0].village_slug === VILLAGE_SLUG && String(evDeleted[0].detail).includes(String(postB.author_email)));

  // A user with no role cannot moderate the feed.
  const plainFeature = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/posts/${postA.id}/unfeature`, plainCookie, {});
  check('user with no role cannot moderate the feed', plainFeature.status === 302 && plainFeature.location.includes('Only an owner or editor'));
}

// --- 6. group pages: CRUD + public rendering -------------------------------------------
{
  // Editor creates a structured group page (content endpoint accepts owner OR editor).
  const create = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/groups`, editorCookie, {
    slug: 'smoke-walkers', title: 'Smoke Walkers', about: 'A friendly walking group.',
    meets: '2nd Tuesday, Village Hall, 7:30pm', activities: 'Rambling', contacts: 'hello@example.org', how_to_join: 'Just turn up',
  });
  check('editor can create a group page', create.status === 302 && create.location.includes('Created'));

  const row = d1(`SELECT id, title FROM group_pages WHERE village_id = ${VID} AND slug = 'smoke-walkers'`);
  check('group page row exists in D1 with structured fields', row.length === 1 && String(row[0].title) === 'Smoke Walkers');

  const dupe = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/groups`, editorCookie, { slug: 'smoke-walkers', title: 'Dupe' });
  check('duplicate group slug is refused', dupe.status === 302 && dupe.location.includes('already exists'));
  const badSlug = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/groups`, ownerCookie, { slug: 'Bad Slug!', title: 'Nope' });
  check('invalid group slug is refused', badSlug.status === 302 && badSlug.location.includes('must be lowercase letters'));

  const plainGroup = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/groups`, plainCookie, { slug: 'plain-group', title: 'Nope' });
  check('user with no role cannot create a group page', plainGroup.status === 302 && plainGroup.location.includes('Only an owner or editor'));

  // Public rendering at /groups/<slug> on the village subdomain.
  const pubHtml = await (await vfetch('/groups/smoke-walkers')).text();
  check('public group page renders structured fields', pubHtml.includes('Smoke Walkers') && pubHtml.includes('2nd Tuesday, Village Hall'));

  const homeHtml = await (await vfetch('/')).text();
  check('village home lists the group page link', homeHtml.includes('/groups/smoke-walkers'));

  // Owner updates the title; the public page follows.
  const gid = row[0].id;
  const upd = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/groups/${gid}`, ownerCookie, { title: 'Smoke Walkers Updated', about: 'Updated about text.', meets: '', activities: '', contacts: '', how_to_join: '' });
  check('owner can update a group page', upd.status === 302 && upd.location.includes('Updated'));
  const pub2 = await (await vfetch('/groups/smoke-walkers')).text();
  check('updated title appears on the public group page', pub2.includes('Smoke Walkers Updated') && !pub2.includes('A friendly walking group.'));

  // Delete via _action=delete; the public route then falls back to the village not-found page.
  const del = await postForm(`/api/manage/villages/${VILLAGE_SLUG}/groups/${gid}`, ownerCookie, { _action: 'delete' });
  check('owner can delete a group page', del.status === 302 && del.location.includes('Deleted'));
  check('group_pages row is gone from D1', d1(`SELECT id FROM group_pages WHERE village_id = ${VID}`).length === 0);
  const pub404 = await vfetch('/groups/smoke-walkers');
  check('deleted group shows a group-specific 404', pub404.status === 404 && (await pub404.text()).includes('Group not found'));
}

// --- 7. method guard regression ---------------------------------------------------------
{
  const getRes = await fetch(`${BASE}/api/manage/villages/${VILLAGE_SLUG}/groups`, { redirect: 'manual' });
  check('GET on an admin endpoint is refused', getRes.status === 302 && decodeURIComponent(getRes.headers.get('location') || '').includes('Method not allowed'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
