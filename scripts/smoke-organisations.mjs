// Run only with local Wrangler, console mail and the disposable smoke fixtures.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { villagePrefix } from './village-address.mjs';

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
function home(path = '/', cookie = '', fields = null, status = 200, village = 'smokeorg') {
  return new Promise((resolve, reject) => {
    const req = request({ path: villagePrefix(village) + path, method: fields ? 'POST' : 'GET', hostname: '127.0.0.1', port: base.port, headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' } }, res => {
      if (res.statusCode !== status) reject(Error(path + ' ' + res.statusCode + ' ' + res.headers.location));
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      // Links inside a village carry its address. These checks are about content, so read
      // them as village-relative. Prefixing itself is covered by smoke-location and smoke-village.
      res.on('end', () => resolve(body.replaceAll('="' + villagePrefix(village) + '/', '="/')));
    }).on('error', reject);
    req.end(fields ? new URLSearchParams(fields).toString() : '');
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
  // Without a claim, an account with no display name lands on the name field in Manage.
  assert.ok(['/manage' + claim, claim ? '' : '/manage?account=1#my-account'].includes(verified.headers.get('location')));
  return verified.headers.get('set-cookie').split(';')[0];
}

const admin = await signIn('owner');
const site = await signIn('site');
const editor = await signIn('editor');
const panel = '/manage?listings=smokeorg';
const ownerDashboard = await get('/manage?section=village', admin);
assert.match(ownerDashboard, /Village dashboard[\s\S]*Village owner checklist/);
assert.ok(ownerDashboard.includes('aria-current="page">Village admin') && !ownerDashboard.includes('id="my-account"'));
assert.ok(ownerDashboard.includes(panel + '&amp;edit=new') && !ownerDashboard.includes('>Site admin</a>'));
assert.ok(ownerDashboard.includes('Create a business or club/group page') && !ownerDashboard.includes('Add a group page'));
assert.ok((await get('/manage?section=site', site)).includes('aria-current="page">Site admin'));
assert.ok(!(await get('/manage?section=village', editor)).includes(panel + '&amp;edit=new'));
const form = await get(panel + '&edit=new', admin);
const category = form.match(/value="(\d+)">Societies/)[1];
const hours = { start_0: '09:00', end_0: '12:30', mode_1: 'closed', mode_2: 'arrange' };
const details = { ...hours, label_0: 'Map & directions', link_0: 'https://example.org/map',
  label_1: 'Join', link_1: 'https://example.org/join', title: 'Hill & Dale', kind: 'group', category_id: category,
  description: '<Club>', url: 'https://example.org/club', contact_email: email('match').toUpperCase() };
await action('create', '', details, false);
await action('create', editor, details, false);
for (const bad of [{ start_0: '', end_0: '', mode_2: '' }, { end_0: '08:30' }, { link_0: 'javascript:void(0)' }, { label_1: '' }]) {
  const retry = await post(prefix + 'create', admin, { ...details, ...bad });
  assert.equal(retry.status, 200);
  assert.ok((await retry.text()).includes('value="Hill &amp; Dale"'));
}
for (const bad of [{ kind: 'x' }, { category_id: '-1' }, { contact_email: 'invalid' }]) {
  const retry = await post(prefix + 'create', admin, { ...details, ...bad });
  assert.equal(retry.status, 200);
  const html = await retry.text();
  assert.match(html, /role="alert"[\s\S]*href="#(kind|category|contact)"/);
  assert.ok(html.includes('value="Hill &amp; Dale"'));
}
const preview = await (await post(prefix + 'create', admin, { ...details, preview: 'yes' })).text();
const summary = preview.split('Public preview')[1].split('</article>')[0];
assert.ok(summary.includes('Hill &amp; Dale') && summary.includes('Meeting times'));
assert.ok(!summary.toLowerCase().includes(email('match')));
assert.ok(!(await home()).includes('Hill &amp; Dale'));
await action('create', admin, details);
const first = await home();
assert.ok(first.includes('Hill &amp; Dale') && first.includes('&lt;Club&gt;') && first.includes('Societies'));
assert.ok(!first.includes(email('match')));
assert.ok(!first.includes('Meeting times') && !first.includes('https://example.org/join'));
assert.match(await home('/?q=hill&kind=group&category=Societies'), /Hill &amp; Dale/);
assert.match(await home('/?kind=business'), /No listings match these filters/);
assert.match(await home('/?q=%22%3Cbad%3E'), /value="&quot;&lt;bad&gt;"/);
const id = first.match(/manage\?claim=(\d+)/)[1];
const publicPath = '/listings/' + id;
await action(id + '/pin', editor, {}, false);
assert.ok(!first.includes('Pinned by the village'));
const pin = await post(prefix + id + '/pin', admin, {});
assert.equal(pin.headers.get('location'), panel);
assert.match(await home(), /Pinned by the village[\s\S]*?Hill &amp; Dale[\s\S]*?Local businesses/);
assert.ok((await get(panel, admin)).includes('Unpin from village page'));
assert.ok(!(await home('/', '', null, 200, 'tideswell')).includes(publicPath + '"'));
assert.equal((await post(prefix + id + '/unpin', site, {})).headers.get('location'), panel);
assert.ok(!(await home()).includes('Pinned by the village'));
const cafe = { ...details, kind: 'business', start_0: '08:00', end_0: '16:00', url: 'https://example.org/cafe' };
const editedPreview = await (await post(prefix + id + '/edit', admin, { ...cafe, preview: 'yes', title: 'New draft' })).text();
assert.match(editedPreview, /Public preview[\s\S]*New draft/);
assert.ok(!(await home()).includes('New draft'));
assert.match(await get(panel + '&kind=group&status=published&ownership=unclaimed&category=' + category + '&q=hill', admin), /1 of 1 listings/);
assert.match(await get(panel + '&kind=business', admin), /0 of 1 listings/);
const history = await get(panel + '&history=1', admin);
assert.match(history, /listing pinned/);
assert.ok(!history.includes(email('match')));
const denied = await fetch(new URL(panel + '&history=1', base), { headers: { cookie: editor }, redirect: 'manual' });
assert.equal(denied.status, 302);
const badWebsite = await post(prefix + id + '/edit', admin, { ...cafe, url: 'javascript:void(0)' });
const retryHtml = await badWebsite.text();
assert.ok(retryHtml.includes('Changes were not saved') && retryHtml.includes('value="16:00"'));
assert.ok((await home(publicPath)).includes('https://example.org/club'));
await action(id + '/edit', admin, cafe);
const saved = await get(panel + '&edit=' + id, admin);
assert.ok(saved.includes('value="16:00"') && saved.includes('value="https://example.org/cafe"'));
const cafePage = await home(publicPath);
assert.ok(cafePage.includes('Monday · 08:00-16:00') && cafePage.includes('href="https://example.org/cafe"'));
assert.ok(cafePage.includes('/manage?claim=' + id));
await action(id + '/edit', admin, details);
assert.ok(first.includes('href="' + publicPath + '"'));
const groupPage = await home(publicPath);
assert.ok(groupPage.includes('Monday · 09:00-12:30') && groupPage.includes('Map &amp; directions') && groupPage.includes('https://example.org/join'));
await home(publicPath, '', null, 404, 'tideswell');
assert.ok(groupPage.includes('Hill &amp; Dale') && groupPage.includes('&lt;Club&gt;'));
assert.ok(groupPage.includes('Meeting times') && !groupPage.toLowerCase().includes(email('match')));
const claim = '?claim=' + id;
const invitations = await get(panel, admin);
assert.ok(invitations.includes('Invite someone to claim this listing'));
assert.ok(invitations.includes('/manage' + claim + '</textarea>'));
assert.ok(!invitations.includes('mailto:?subject='));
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
assert.ok((await get('/manage', match)).includes('No village management roles'));
await action(id + '/request-claim', other, {}, false);
const edit = { ...hours, title: 'New name', kind: 'business' };
await action(id + '/edit', other, edit, false);
await action(id + '/edit', match, details, false);
await action(id + '/edit', match, edit);
await home(publicPath, '', null, 404);
assert.ok(!(await home()).includes('New name'));
assert.ok((await get('/manage?section=village', admin)).includes('New name'));
for (const reviewer of [admin, site]) {
  assert.ok((await get('/manage?section=village', reviewer)).includes('Smoke Organisations · 1 pending listing · 0 ownership requests'));
  const queue = await get(panel, reviewer);
  assert.ok(queue.includes(prefix + id + '/approve') && queue.includes(prefix + id + '/reject'));
}
await action(id + '/approve', site);
assert.ok(!(await get(panel, site)).includes('Approve listing'));
assert.ok((await home()).includes('New name'));
assert.ok(!(await home()).includes('Opening hours') && !(await home(publicPath)).includes('https://example.org/join'));
const event = { title: 'Hosted fair', starts_at: '2090-06-01T00:30', listing_id: id };
const eventPath = '/events/manage';
assert.ok((await home(eventPath, admin)).includes('name="listing_id"'));
await home(eventPath, admin, { ...event, listing_id: 999999 }, 302);
await home(eventPath, match, event, 302);
await home('/post', match, { listing_id: id, body: 'News from our cafe' });
assert.ok((await home()).includes('News from our cafe'));
assert.ok((await home(publicPath)).includes('News from our cafe'));
await home(eventPath, admin, { title: 'Other fair', starts_at: '2090-06-02T10:00' }, 302);
const calendar = '/events?month=2090-06&listing_id=' + id;
const businessPage = await home(publicPath);
assert.ok(businessPage.includes('New name') && businessPage.includes('Opening hours'));
const filtered = await home(calendar);
assert.ok(filtered.includes('Hosted by New name') && !filtered.includes('Other fair'));
assert.ok(filtered.includes('2090-07&amp;listing_id=' + id));
const [, eventId, query] = filtered.match(/href="\/events\/(\d+)(\?[^"]+)"/);
assert.equal(query, calendar.slice('/events'.length).replace('&', '&amp;'));
const detail = await home('/events/' + eventId + query.replace('&amp;', '&'));
assert.ok(detail.includes('Hosted by New name'));
assert.ok(detail.includes('href="/events' + query + '#calendar-results"'));
assert.ok((await home('/events.ics')).includes('Hosted by New name'));
assert.ok((await home(eventPath + '/' + eventId, admin)).includes('value="' + id + '" selected'));
await action(id + '/archive', editor, {}, false);
await action(id + '/archive', match);
await home(publicPath, '', null, 404);
assert.ok(!(await home()).includes('New name'));
assert.ok(!(await home('/events/' + eventId)).includes('New name'));
assert.ok((await get('/?q=smokeorg')).includes('0 published listings'));
await action(id + '/edit', match, edit, false);
await action(id + '/restore', match);
assert.ok((await home()).includes('New name'));

await action('create', admin, { ...hours, title: 'Café', kind: 'business' });
const second = (await home()).match(/manage\?claim=(\d+)/)[1];
for (const n of [id, second]) assert.equal((await post(prefix + n + '/pin', admin, {})).headers.get('location'), panel);
const pinned = async () => (await home()).split('Pinned by the village')[1].split('</nav>')[0];
assert.match(await pinned(), /New name.*Café/s);
await action(second + '/move-pin', editor, { move: 'up' }, false);
const moved = await post(prefix + second + '/move-pin', admin, { move: 'up' });
assert.equal(moved.headers.get('location'), panel + '#pins');
assert.match(await pinned(), /Café.*New name/s);
for (const n of [id, second]) await post(prefix + n + '/unpin', admin, {});
await action(second + '/request-claim', other);
assert.ok((await get('/manage?section=business', other)).includes('Claims awaiting review'));
const requestId = async () => (await get(panel, admin)).match(/name="claim_id" value="(\d+)"/)[1];
const review = { decision: 'approve', claim_id: await requestId() };
await action(second + '/review-claim', editor, review, false);
await action(second + '/review-claim', admin, { ...review, decision: 'reject' });
await action(second + '/request-claim', other);
await action(second + '/review-claim', admin, review, false);
review.claim_id = await requestId();
await action(second + '/review-claim', admin, review);
await action(second + '/review-claim', admin, review, false);
assert.ok((await get('/manage?section=business', other)).includes('Café'));
const cross = await post('/api/manage/villages/tideswell/listings/' + second + '/archive', other, {});
assert.match(cross.headers.get('location'), /^\/manage\?err=/);
const records = d1('--command', `SELECT l.id, l.contact_email, u.email, count(o.user_id) AS owners
  FROM listings l JOIN users u ON u.id = l.owner_user_id
  JOIN listing_owners o ON o.listing_id = l.id
  WHERE l.id IN (${id}, ${second}) GROUP BY l.id ORDER BY l.id`);
assert.deepEqual(records.map(r => [r.email, r.owners, r.contact_email]), [[email('match'), 1, ''], [email('other'), 1, '']]);

// Archiving clears unanswered claims. Restoration cannot revive a stale approval.
await action('create', admin, { ...hours, title: 'Valley Works', kind: 'business', contact_email: email('editor') });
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

const registry = '/api/manage/registry/smokeorg';
const change = async (cookie, fields, allowed) => {
  const res = await post(registry, cookie, fields);
  assert.equal(res.status, 302);
  assert.ok(res.headers.get('location').startsWith(allowed ? '/manage?ok=' : '/manage?err='));
};
assert.ok(!(await get('/manage?section=site', admin)).includes('Village registry'));
const dashboard = await get('/manage?section=site', site);
assert.ok(dashboard.includes('Village registry') && dashboard.includes('2 events'));
await change(admin, { action: 'suspend' }, false);
await change(site, { action: 'moderation', level: 'unknown' }, false);
await change(site, { action: 'moderation', level: 'auto' }, true);
assert.ok((await get('/manage?section=village', admin)).includes('value="auto" checked'));
await change(site, { action: 'suspend' }, true);
await home(publicPath, '', null, 403);
assert.ok(!(await get('/?q=smokeorg')).includes('Smoke Organisations'));
assert.ok(!(await get('/sitemap.xml')).includes('/v/smokeorg</loc>'));
assert.ok((await home('/', '', null, 403)).includes('temporarily unavailable'));
await home('/events.ics', '', null, 403);
await home(eventPath, admin, event, 403);
await home('/submit', '', { ...hours, title: 'Blocked' }, 403);
await action(id + '/archive', admin, {}, false);
await action(third + '/request-claim', match, {}, false);
await change(site, { action: 'resume' }, true);
const suggestion = { ...hours, kind: 'group', title: 'Shared library', unclaimed: 'yes' };
assert.ok((await home('/submit', admin, { ...suggestion, end_0: '' })).includes('value="yes" checked'));
await home('/submit', admin, suggestion);
assert.match(await home(), /Shared library[\s\S]*?Unclaimed · <a [^>]*href="\/manage\?claim=/);
assert.equal(d1('--command', "SELECT count(*) AS n FROM listings l JOIN villages v ON l.village_id=v.id WHERE v.slug='smokeorg' AND l.title='Shared library' AND l.owner_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM listing_owners o WHERE o.listing_id=l.id)")[0].n, 1);
assert.ok((await home()).includes('New name'));
assert.ok((await get('/sitemap.xml')).includes('/v/smokeorg</loc>'));
assert.equal(d1('--command', "SELECT count(*) AS n FROM governance_events WHERE village_slug='smokeorg' AND action='village_registry_changed'")[0].n, 3);
console.log('Profiles, event attribution, calendar filtering and village suspension checks passed.');
