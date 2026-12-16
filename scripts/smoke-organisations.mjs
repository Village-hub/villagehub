// Run only with local Wrangler, console mail and the disposable smoke fixtures.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8787');
assert.equal(base.hostname, '127.0.0.1');
const cli = fileURLToPath(new URL('../bin/wrangler.js', import.meta.resolve('wrangler')));
function d1(...args) {
  const output = execFileSync(process.execPath, [cli, 'd1', 'execute', 'village-hub-db', '--local', '--json', ...args],
    { encoding: 'utf8' });
  return JSON.parse(output)[0].results;
}
d1('--file=scripts/reset-smoke-organisations.sql');

const prefix = '/api/manage/villages/smokeorg/listings/';
const email = name => 'smoke-org-' + name + '@example.org';
const get = async (path, cookie = '') => {
  const res = await fetch(new URL(path, base), { headers: { cookie }, redirect: 'manual' });
  assert.equal(res.status, 200, path);
  return res.text();
};
const post = (path, cookie, fields) => fetch(new URL(path, base), {
  method: 'POST', headers: { cookie }, body: new URLSearchParams(fields), redirect: 'manual',
});
async function action(path, cookie, fields = {}, allowed = true) {
  const res = await post(prefix + path, cookie, fields);
  assert.equal(res.status, 302, path);
  const location = res.headers.get('location');
  assert.ok(location.startsWith(allowed ? '/manage?ok=' : '/manage?err='), path + ' ' + location);
}
function home() {
  return new Promise((resolve, reject) => {
    request({ hostname: '127.0.0.1', port: base.port, headers: { host: 'smokeorg.localhost:' + base.port } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve(body));
    }).on('error', reject).end();
  });
}
function log() {
  const bytes = readFileSync('dev-server.log');
  return bytes.toString(bytes[0] === 255 ? 'utf16le' : 'utf8');
}
async function signIn(name, claim = '') {
  const offset = log().length;
  const res = await post('/api/auth/request-link' + claim, '', { email: email(name) });
  assert.equal(res.status, 302);
  let link;
  for (let i = 0; i < 50 && !link; i++) {
    await delay(100);
    link = log().slice(offset).match(/\/api\/auth\/verify\?token=[\w-]+(?:&claim=\d+)?/)?.[0];
  }
  assert.ok(link, 'No local console link');
  const preview = await get(link);
  assert.ok(preview.includes('action="/api/auth/verify' + claim + '"'));
  const token = new URL(link, base).searchParams.get('token');
  const verified = await post('/api/auth/verify' + claim, '', { token });
  assert.equal(verified.headers.get('location'), '/manage' + claim);
  return verified.headers.get('set-cookie').split(';')[0];
}

const admin = await signIn('owner');
const editor = await signIn('editor');
const panel = '/manage?listings=smokeorg';
const form = await get(panel + '&edit=new', admin);
const category = form.match(/value="(\d+)">Societies/)[1];
const details = { title: 'Hill & Dale', kind: 'group', category_id: category,
  description: '<Club>', url: 'https://example.org/club', contact_email: email('match').toUpperCase() };
await action('create', '', details, false);
await action('create', editor, details, false);
for (const bad of [{ kind: 'x' }, { url: 'javascript:void(0)' }, { category_id: '-1' }, { contact_email: 'invalid' }]) {
  await action('create', admin, { ...details, ...bad }, false);
}
await action('create', admin, details);
const first = await home();
assert.ok(first.includes('Hill &amp; Dale') && first.includes('&lt;Club&gt;') && first.includes('Societies'));
assert.ok(!first.includes(email('match')));
const id = first.match(/manage\?claim=(\d+)/)[1];
const claim = '?claim=' + id;
assert.ok((await get('/manage' + claim)).includes('/api/auth/request-link' + claim));
const match = await signIn('match', claim);
const other = await signIn('other');
assert.ok((await get('/manage' + claim, match)).includes('Claim this listing'));
await action(id + '/request-claim', '', {}, false);
await action(id + '/request-claim', other);
await action(id + '/request-claim', other, {}, false);
assert.ok((await get(panel, admin)).includes(email('other')));
await action(id + '/request-claim', match);
assert.ok(!(await home()).includes('Claim this listing'));
assert.ok(!(await get(panel, admin)).includes(email('other')));
assert.ok((await get('/manage', match)).includes('No village memberships yet'));
await action(id + '/request-claim', other, {}, false);
const edit = { title: 'New name', kind: 'business' };
await action(id + '/edit', other, edit, false);
await action(id + '/edit', match, details, false);
await action(id + '/edit', match, edit);
assert.ok(!(await home()).includes('New name'));
assert.ok((await get('/manage', admin)).includes('New name'));
await action(id + '/approve', admin);
assert.ok((await home()).includes('New name'));
await action(id + '/archive', editor, {}, false);
await action(id + '/archive', match);
assert.ok(!(await home()).includes('New name'));
assert.ok((await get('/?q=smokeorg')).includes('0 published listings'));
await action(id + '/edit', match, edit, false);
await action(id + '/restore', match);
assert.ok((await home()).includes('New name'));

await action('create', admin, { title: 'Café', kind: 'business' });
const second = (await home()).match(/manage\?claim=(\d+)/)[1];
await action(second + '/request-claim', other);
assert.ok((await get('/manage', other)).includes('Claims awaiting review'));
const requestId = async () => (await get(panel, admin)).match(/name="claim_id" value="(\d+)"/)[1];
const review = { decision: 'approve', claim_id: await requestId() };
await action(second + '/review-claim', editor, review, false);
await action(second + '/review-claim', admin, { ...review, decision: 'reject' });
await action(second + '/request-claim', other);
await action(second + '/review-claim', admin, review, false);
review.claim_id = await requestId();
await action(second + '/review-claim', admin, review);
await action(second + '/review-claim', admin, review, false);
assert.ok((await get('/manage', other)).includes('Café'));
const cross = await post('/api/manage/villages/tideswell/listings/' + second + '/archive', other, {});
assert.match(cross.headers.get('location'), /^\/manage\?err=/);
const records = d1('--command', `SELECT l.id, l.contact_email, u.email, count(o.user_id) AS owners
  FROM listings l JOIN users u ON u.id = l.owner_user_id
  JOIN listing_owners o ON o.listing_id = l.id
  WHERE l.id IN (${id}, ${second}) GROUP BY l.id ORDER BY l.id`);
assert.deepEqual(records.map(r => [r.email, r.owners, r.contact_email]), [[email('match'), 1, ''], [email('other'), 1, '']]);

// Archiving clears unanswered claims. Restoration cannot revive a stale approval.
await action('create', admin, { title: 'Valley Works', kind: 'business', contact_email: email('editor') });
const third = (await home()).match(/manage\?claim=(\d+)/)[1];
await action(third + '/request-claim', match);
const stale = { decision: 'approve', claim_id: await requestId() };
await action(third + '/archive', admin);
await action(third + '/request-claim', editor, {}, false);
await action(third + '/restore', admin);
await action(third + '/review-claim', admin, stale, false);
await action(third + '/request-claim', other);
const deleted = await post('/api/manage/account/delete', other, { confirm_email: email('other') });
assert.ok((await deleted.text()).includes('Account deleted'));
assert.ok(!(await get(panel, admin)).includes('Ownership requests'));
const cleared = await post('/api/manage/account/delete', editor, { confirm_email: email('editor') });
assert.ok((await cleared.text()).includes('Account deleted'));
assert.ok(!(await get(panel + '&edit=' + third, admin)).includes(email('editor')));
const audit = d1('--command', "SELECT DISTINCT action FROM governance_events WHERE village_slug = 'smokeorg'");
for (const action of ['listing_edited', 'listing_archived', 'listing_restored', 'listing_claimed',
  'listing_claim_approved', 'listing_claim_declined']) {
  assert.ok(audit.some(row => row.action === action), action);
}
console.log('Organisation management, moderation, claims, erasure and audit checks passed.');
