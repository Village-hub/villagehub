// Find your village: postcode search, nearest-first ordering and the private home village.
// Runs the Worker against disposable SQLite only. No server, network or deployed database.
import { forward } from '../src/uat-host.mjs';
import worker from '../src/worker/index.js';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  approximateLocation, nearestFirst, parseCoordinates, parseDistricts, postcodeDistrict,
} from '../src/worker/lib/location.js';

// --- Pure helpers ---------------------------------------------------------------------------
for (const [input, district] of [
  ['SK17 8NU', 'SK17'], ['sk178nu', 'SK17'], [' sk17 ', 'SK17'], ['M1 1AA', 'M1'], ['m11aa', 'M1'],
  ['EC1A 1BB', 'EC1A'], ['W1A0AX', 'W1A'], ['Tideswell', ''], ['', ''], ['SK17 8', ''], ['12345', ''],
]) assert.equal(postcodeDistrict(input), district, input);

assert.deepEqual(parseDistricts(' sk17, de45 sk17 '), { districts: 'SK17,DE45' });
assert.deepEqual(parseDistricts(''), { districts: '' });
assert.ok(parseDistricts('SK17 8NU').error);
assert.ok(parseDistricts('A1,B2,C3,D4,E5,F6,G7,H8,J9').error);
assert.deepEqual(parseCoordinates('53.2804', '-1.7716'), { latitude: 53.28, longitude: -1.772 });
assert.deepEqual(parseCoordinates('', ' '), { latitude: null, longitude: null });
for (const [lat, lon] of [['53.28', ''], ['abc', '-1.77'], ['40.7', '-74.0'], ['53.28', '1e2']]) {
  assert.ok(parseCoordinates(lat, lon).error, lat + ',' + lon);
}
assert.equal(approximateLocation(new Request('http://localhost/')), null);
assert.equal(approximateLocation({ cf: { latitude: 'north', longitude: '0' } }), null);
assert.deepEqual(approximateLocation({ cf: { latitude: '53.48', longitude: '-2.24' } }), { latitude: 53.48, longitude: -2.24 });
const unplaced = [{ slug: 'a', latitude: null, longitude: null }, { slug: 'b', latitude: null, longitude: null }];
assert.equal(nearestFirst(unplaced, { latitude: 53, longitude: -1 }), unplaced);

// --- Worker against in-memory SQLite ----------------------------------------------------------
const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
db.exec(`INSERT INTO villages (slug, name, moderation_level, postcode_districts, latitude, longitude) VALUES
  ('ashford', 'Ashford in the Water', 'auto', '', NULL, NULL),
  ('bakewell', 'Bakewell', 'auto', 'DE45', 53.21, -1.68),
  ('tideswell', 'Tideswell', 'auto', 'SK17', 53.28, -1.77),
  ('hidden', 'Hidden', 'auto', 'SK17', 53.28, -1.77);
  UPDATE villages SET status = 'suspended' WHERE slug = 'hidden';`);
const bound = (sql, args) => {
  const statement = db.prepare(sql);
  return {
    first: () => statement.get(...args) ?? null,
    all: () => ({ results: statement.all(...args) }),
    run: () => ({ meta: statement.run(...args) }),
    read: statement.columns().length > 0,
  };
};
const env = {
  SESSION_SECRET: 'fixture-only', SITE_OWNER_EMAILS: 'site@example.org', DISPLAY_MAGIC_LINKS: '1',
  DB: {
    prepare: sql => ({ bind: (...args) => bound(sql, args) }),
    batch: statements => statements.map(statement => statement.read ? statement.all() : statement.run()),
  },
};
const preview = 'https://uat.villagehub.uk';
const previewHome = await (await forward(new Request(preview + '/?q=Tideswell'), req => worker.fetch(req, env))).text();
assert.ok(previewHome.includes('rel="canonical" href="' + preview + '/"'));
assert.ok(previewHome.includes('property="og:url" content="' + preview + '/"'));
const linkPage = await forward(new Request(preview + '/api/auth/request-link', {
  method: 'POST', headers: { origin: preview },
  body: new URLSearchParams({ email: 'preview@example.org' }),
}), req => worker.fetch(req, env));
assert.ok((await linkPage.text()).includes(preview + '/api/auth/verify?token='));
const base = 'http://localhost';
const value = (sql, ...args) => Object.values(db.prepare(sql).get(...args) ?? {})[0];

function call(path, { cookie, form, cf } = {}) {
  const headers = cookie ? { cookie } : {};
  const request = new Request(base + path, form
    ? { method: 'POST', headers, body: new URLSearchParams(form) } : { headers });
  if (cf) Object.defineProperty(request, 'cf', { value: cf });
  return worker.fetch(request, env);
}
const page = async (path, options) => (await call(path, options)).text();
const cards = html => [...html.matchAll(/<h3><a href="[^"]*">([^<]+)<\/a>/g)].map(m => m[1]);

async function signIn(email, query = '') {
  db.prepare('DELETE FROM magic_links WHERE email = ?').run(email); // skip the 60-second cooldown
  const requested = await worker.fetch(new Request(base + '/api/auth/request-link' + query, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }),
  }), env);
  const link = new URL((await requested.json()).magicLink);
  assert.equal(link.origin, base);
  const confirmation = await page(link.pathname + link.search);
  const action = confirmation.match(/action="(\/api\/auth\/verify[^"]*)"/)?.[1];
  const token = confirmation.match(/name="token" value="([^"]+)"/)?.[1];
  assert.ok(action && token && token === link.searchParams.get('token'));
  link.searchParams.delete('token');
  assert.equal(link.search, query);
  assert.equal(action, '/api/auth/verify' + query);
  const verified = await call(action, { form: { token } });
  assert.equal(verified.status, 302);
  return { location: verified.headers.get('location'), cookie: verified.headers.getSetCookie()[0].split(';')[0] };
}

// Search by name, postcode or district. Suspended villages never appear.
assert.deepEqual(cards(await page('/')), ['Ashford in the Water', 'Bakewell', 'Tideswell']);
assert.deepEqual(cards(await page('/?q=SK17%208NU')), ['Tideswell']);
assert.deepEqual(cards(await page('/?q=de45')), ['Bakewell']);
assert.deepEqual(cards(await page('/?q=well')), ['Bakewell', 'Tideswell']);
assert.deepEqual(cards(await page('/?q=S1%201AA')), []);
assert.ok((await page('/?q=S1%201AA')).includes('first half of your postcode'));

// A rough location lists nearer villages first while browsing. It never affects a search.
const manchester = { latitude: '53.48', longitude: '-2.24' };
const derby = { latitude: '52.92', longitude: '-1.48' };
const nearManchester = await page('/', { cf: manchester });
assert.deepEqual(cards(nearManchester), ['Tideswell', 'Bakewell', 'Ashford in the Water']);
assert.ok(nearManchester.includes('Nearer villages are listed first'));
assert.deepEqual(cards(await page('/', { cf: derby })), ['Bakewell', 'Tideswell', 'Ashford in the Water']);
assert.deepEqual(cards(await page('/?q=well', { cf: manchester })), ['Bakewell', 'Tideswell']);
assert.ok(!(await page('/')).includes('Nearer villages are listed first'));

// Until the account has a display name, sign-in lands on the name field in Manage. Afterwards
// it goes where it was heading. Claims keep their own destination either way.
const nameField = '/manage?account=1#my-account';
const resident = await signIn('resident@example.org');
assert.equal(resident.location, nameField);
assert.equal((await signIn('resident@example.org', '?home=1')).location, nameField);
db.prepare("UPDATE users SET display_name = 'Pat' WHERE email = 'resident@example.org'").run();
assert.equal((await signIn('resident@example.org')).location, '/manage');
assert.equal((await signIn('resident@example.org', '?home=1')).location, '/');
db.prepare("UPDATE users SET display_name = NULL WHERE email = 'resident@example.org'").run();
assert.equal((await signIn('claimant@example.org', '?claim=5')).location, '/manage?claim=5');
const other = await signIn('other@example.org');

const chooser = await page('/manage?home-village=1', resident);
for (const name of ['Choose Ashford in the Water', 'Choose Bakewell', 'Choose Tideswell', 'Skip for now', '/request-village']) {
  assert.ok(chooser.includes(name), name);
}
assert.ok(!chooser.includes('Hidden'));
const byPostcode = await page('/manage?home-village=1&q=DE45%201AB', resident);
assert.ok(byPostcode.includes('Choose Bakewell') && !byPostcode.includes('Choose Tideswell'));
assert.ok((await page('/manage?home-village=1', { ...resident, cf: derby })).includes('Nearer villages are listed first'));
assert.ok((await page('/manage?home-village=1')).includes('<h1>Sign in</h1>'));

// The main page shows who is signed in behind a person icon, with Sign out and, for an account
// that belongs to no village, Find My Village.
const signedOut = await page('/');
assert.ok(signedOut.includes('href="/manage?home=1">Sign in</a>') && !signedOut.includes('account-menu'));
const welcome = await page('/', resident);
for (const part of ['<details class="account-menu">', '<svg ',
  'Signed in as <strong>a Village Hub member</strong>', 'href="/manage?account=1#my-account">Set display name</a>', 'href="/manage">Manage</a>',
  'action="/api/auth/logout"', '>Sign out</button>']) assert.ok(welcome.includes(part), part);
assert.equal(welcome.split('href="/manage?home-village=1">Find My Village</a>').length, 3); // menu and directory
assert.ok(!welcome.includes('>Sign in</a>'));
// The menu shows a display name once set, and never the email address.
assert.ok(!welcome.includes('resident@example.org'));
db.prepare("UPDATE users SET display_name = 'Pat & Jo' WHERE email = 'resident@example.org'").run();
const named = await page('/', resident);
assert.ok(named.includes('Signed in as <strong>Pat &amp; Jo</strong>') && !named.includes('Set display name') && !named.includes('resident@example.org'));
db.prepare("UPDATE users SET display_name = NULL WHERE email = 'resident@example.org'").run();
// The menu closes on an outside click or Escape through the shared script.
assert.ok(welcome.includes('<script src="/app.js" defer></script>'));
assert.ok(readFileSync('public/app.js', 'utf8').includes("document.querySelectorAll('details.account-menu')"));

// Choosing is immediate, private to the account and grants no role.
const home = email => value(`SELECT v.slug FROM village_residents r JOIN users u ON u.id = r.user_id
  JOIN villages v ON v.id = r.village_id WHERE r.is_home = 1 AND u.email = ?`, email) ?? null;
const choose = (village, who = resident) => call('/api/manage/home-village', { ...who, form: { village } });
const chosen = await choose('tideswell');
assert.equal(chosen.headers.get('location'), '/manage?ok=' + encodeURIComponent('Tideswell is now your home village.'));
assert.equal(home('resident@example.org'), 'tideswell');
assert.equal(value('SELECT COUNT(*) FROM village_members'), 0);
const mine = await page('/', resident);
// Choosing joins the village, so the resident panel shows it as home and the offer disappears.
assert.equal(value('SELECT COUNT(*) FROM village_residents'), 1);
assert.ok(mine.includes('Tideswell · Home') && mine.includes('account-menu') && !mine.includes('Find My Village'));
const theirs = await page('/', other);
assert.ok(!theirs.includes('· Home') && theirs.includes('Find My Village'));
// An owner or editor already belongs to a village, so the offer disappears for them too.
db.exec(`INSERT INTO village_members (village_id, user_id, role)
  SELECT v.id, u.id, 'editor' FROM villages v, users u WHERE v.slug = 'ashford' AND u.email = 'other@example.org'`);
assert.ok(!(await page('/', other)).includes('Find My Village'));
db.exec('DELETE FROM village_members');
assert.equal(home('other@example.org'), null);
assert.ok(!(await page('/')).includes('· Home'));
assert.ok((await page('/manage?residents=1', resident)).includes('<strong>Home village</strong>'));
assert.ok((await page('/manage?home-village=1', resident)).includes('Your home village is <strong>Tideswell</strong>'));

const signedOutAgain = await call('/api/auth/logout', { ...other, form: {} });
assert.equal(signedOutAgain.headers.get('location'), '/');
assert.match(signedOutAgain.headers.get('set-cookie'), /Max-Age=0/);

// Suspended, unknown and malformed villages are refused and leave the choice unchanged.
for (const village of ['hidden', 'nowhere', 'Not A Slug!']) {
  assert.match((await choose(village)).headers.get('location'), /^\/manage\?home-village=1&err=/, village);
}
assert.equal(home('resident@example.org'), 'tideswell');
assert.match((await call('/api/manage/home-village', { form: { village: 'bakewell' } })).headers.get('location'), /^\/manage\?err=/);
assert.equal((await call('/api/manage/home-village', resident)).headers.get('location'), '/manage?err=' + encodeURIComponent('Method not allowed.'));

// Change, then remove.
await choose('bakewell');
assert.equal(home('resident@example.org'), 'bakewell');
// A suspended home village reads as no choice until it is restored.
db.exec("UPDATE villages SET status = 'suspended' WHERE slug = 'bakewell'");
assert.ok(!(await page('/manage?home-village=1', resident)).includes('Your home village is'));
assert.ok(!(await page('/', resident)).includes('Bakewell · Home'));
db.exec("UPDATE villages SET status = 'active' WHERE slug = 'bakewell'");
const removed = await choose('');
assert.equal(removed.headers.get('location'), '/manage?ok=' + encodeURIComponent('Your home village has been removed.'));
assert.equal(home('resident@example.org'), null);

// Only a village owner or Site Owner can set a village's postcode and location.
const site = await signIn('site@example.org');
const account = await page('/manage', site);
assert.match(account, /aria-current="page">My account/);
assert.match(account, /section=village">Village admin/);
assert.match(account, /section=site">Site admin/);
assert.doesNotMatch(account, /Village registry|Site Owner admin|Village locations and listings|Joined villages/);
const registry = await page('/manage?section=site', site);
assert.match(registry, /aria-current="page">Site admin/);
assert.match(registry, /Village registry/);
assert.doesNotMatch(registry, /Danger zone|Village locations and listings|Joined villages/);
assert.doesNotMatch(await page('/manage?section=site', resident), /Site admin|Village admin|Village registry/);
assert.match(await page('/manage?section=unknown', site), /aria-current="page">My account/);
const locate = (who, form) => call('/api/manage/villages/ashford/location', { ...who, form });
const location = () => db.prepare("SELECT postcode_districts AS d, latitude AS lat, longitude AS lon FROM villages WHERE slug = 'ashford'").get();
const details = { postcode_districts: 'de45, sk17', latitude: '53.2242', longitude: '-1.7081' };
assert.match((await locate(resident, details)).headers.get('location'), /^\/manage\?err=/);
assert.deepEqual({ ...location() }, { d: '', lat: null, lon: null });
assert.match((await locate(site, { ...details, section: 'site' })).headers.get('location'), /^\/manage\?ok=.*&section=site$/);
assert.deepEqual({ ...location() }, { d: 'DE45,SK17', lat: 53.224, lon: -1.708 });
assert.deepEqual(cards(await page('/?q=SK17')), ['Ashford in the Water', 'Tideswell']);
for (const bad of [{ ...details, postcode_districts: 'DE45 1AB' }, { ...details, latitude: '' }, { ...details, longitude: '-74' }]) {
  assert.match((await locate(site, bad)).headers.get('location'), /^\/manage\?err=/);
}
assert.deepEqual({ ...location() }, { d: 'DE45,SK17', lat: 53.224, lon: -1.708 });
const adminPage = () => page('/manage?section=village', site);
const villageAdmin = await adminPage();
assert.ok(villageAdmin.includes('County not set'));
assert.ok(!villageAdmin.includes('county-hidden'));
const ashfordForm = villageAdmin.split('action="/api/manage/villages/ashford/location"')[1].split('</form>')[0];
for (const field of ['name="section" value="village"', 'id="county-ashford"', 'value="DE45,SK17"', 'value="53.224"', 'value="-1.708"']) {
  assert.ok(ashfordForm.includes(field), field);
}
db.exec('SAVEPOINT countyForm');
const changed = await locate(site, { ...details, section: 'village', county: 'derbyshire' });
assert.match(changed.headers.get('location'), /^\/manage\?ok=.*&section=village$/);
assert.deepEqual({ ...location() }, { d: 'DE45,SK17', lat: 53.224, lon: -1.708 });
assert.ok((await adminPage()).includes('<option value="derbyshire" selected>Derbyshire</option>'));
db.exec('ROLLBACK TO countyForm; RELEASE countyForm');
assert.ok(registry.includes('action="/api/manage/villages/ashford/location"'));
assert.match((await locate(site, { postcode_districts: '', latitude: '', longitude: '' })).headers.get('location'), /^\/manage\?ok=/);
assert.deepEqual({ ...location() }, { d: '', lat: null, lon: null });

// County (0027). Only a Site Owner sets a village's county, from the fixed list, and it is audited.
const county = slug => db.prepare('SELECT county, place FROM villages WHERE slug = ?').get(slug);
const blank = { postcode_districts: '', latitude: '', longitude: '' };
const place = (slug, who, name) => call('/api/manage/villages/' + slug + '/location', { ...who, form: { ...blank, section: 'site', county: name } });
assert.ok(registry.includes('<optgroup label="Scotland">') && registry.includes('<option value="derbyshire">Derbyshire</option>'));
const owner = await signIn('owner@example.org');
db.prepare("INSERT INTO village_members (village_id, user_id, role) SELECT v.id, u.id, 'owner' FROM villages v, users u WHERE v.slug = 'tideswell' AND u.email = 'owner@example.org'").run();
const villageOwnerPage = await page('/manage?section=village', owner);
assert.ok(villageOwnerPage.includes('id="districts-tideswell"'));
assert.ok(!villageOwnerPage.includes('name="county"'));
assert.match((await place('tideswell', owner, 'derbyshire')).headers.get('location'), /^\/manage\?ok=/);
assert.deepEqual({ ...county('tideswell') }, { county: '', place: '' });
assert.match((await place('tideswell', site, 'atlantis')).headers.get('location'), /^\/manage\?err=Choose/);
assert.match((await place('tideswell', site, 'derbyshire')).headers.get('location'), /^\/manage\?ok=/);
assert.deepEqual({ ...county('tideswell') }, { county: 'derbyshire', place: 'tideswell' });
assert.equal(value("SELECT detail FROM governance_events WHERE village_slug = 'tideswell' ORDER BY id DESC"), 'county derbyshire');
assert.ok((await page('/')).includes('<a href="/derbyshire/tideswell">Tideswell</a>'));
assert.match(await page('/'), /href="\/derbyshire\/tideswell">Tideswell<\/a><\/h3>\s*<p class="village-county">Derbyshire<\/p>/);
db.exec('SAVEPOINT countyCards');
db.prepare('UPDATE villages SET content_json=? WHERE slug=?').run(JSON.stringify({description:'Hills & <fields>'}), 'tideswell');
for (const path of ['/', '/derbyshire']) {
  const cards = await page(path);
  assert.doesNotMatch(cards, /Hills &|Explore local news, events and groups/);
  assert.match(cards, /Tideswell<\/a><\/h[23]>\s*<p class="village-county">Derbyshire<\/p>\s*<p>\d+ published listings?<\/p>/);
  assert.ok(!cards.includes('Derbyshire · villagehub.uk/derbyshire/tideswell'));
}
assert.ok((await page('/derbyshire/tideswell')).includes('Hills &amp; &lt;fields&gt;'));
assert.ok((await page('/counties')).includes('href="/derbyshire"'));
assert.ok((await page('/cheshire')).includes('No villages listed here yet'));
db.exec("UPDATE villages SET status='suspended' WHERE slug='tideswell'");
assert.ok(!(await page('/derbyshire')).includes('href="/derbyshire/tideswell"'));
db.exec('ROLLBACK TO countyCards; RELEASE countyCards');
// The county address serves the village. The slug address redirects to it once a county is set.
const moved = await call('/v/tideswell/events?month=2027-01');
assert.equal(moved.status, 308);
assert.equal(moved.headers.get('location'), '/derbyshire/tideswell/events?month=2027-01');
assert.match(await page('/derbyshire/tideswell'), /<h1[^>]*>\s*Tideswell/);
assert.ok((await page('/derbyshire/tideswell')).includes('href="/derbyshire/tideswell/events"'));
assert.equal((await call('/v/ashford')).status, 200);
assert.ok((await page('/')).includes('<a href="/v/ashford">Ashford in the Water</a>'));
for (const missing of ['/cheshire/tideswell', '/derbyshire/ashford', '/atlantis']) assert.equal((await call(missing)).status, 404, missing);

// A request needs a county. The same name in another county is a new place with its own slug.
const ask = (who, form) => call('/api/village-requests', { ...who, form });
const asked = async (who, form) => decodeURIComponent((await ask(who, form)).headers.get('location'));
const starter = await signIn('starter@example.org');
assert.match(await asked(starter, { name: 'Tideswell' }), /err=Please choose the county/);
assert.match(await asked(starter, { name: 'Tideswell', county: 'atlantis' }), /err=Please choose the county/);
assert.match(await asked(starter, { name: 'Tideswell', county: 'derbyshire' }), /already exists in Derbyshire.*add somewhere nearby/);
assert.match(await asked(starter, { name: 'Tideswell', county: 'cheshire' }), /^\/manage\?ok=Tideswell is now live/);
assert.deepEqual({ ...county('tideswell-cheshire') }, { county: 'cheshire', place: 'tideswell' });
assert.equal((await call('/cheshire/tideswell')).status, 200);
assert.ok((await page('/manage', starter)).includes('href="/cheshire/tideswell">Tideswell'));
assert.ok((await page('/manage?section=village', starter)).includes('href="/cheshire/tideswell/reviews"'));
assert.ok((await page('/manage?listings=tideswell-cheshire', starter)).includes('href="/cheshire/tideswell/">View village'));
assert.equal((await call('/v/tideswell-cheshire')).headers.get('location'), '/cheshire/tideswell');
assert.equal(value("SELECT m.role FROM village_members m JOIN users u ON u.id = m.user_id WHERE u.email = 'starter@example.org'"), 'owner');
// A lookalike in the same county waits for review, and approval keeps the county.
const second = await signIn('second@example.org');
assert.match(await asked(second, { name: 'Tideswel', county: 'derbyshire' }), /sent=1&like=Tideswell/);
assert.equal(value("SELECT requested_county FROM village_requests WHERE contact_email = 'second@example.org'"), 'derbyshire');
assert.ok((await page('/manage?section=site', site)).includes('<strong>tideswel</strong>, Derbyshire'));
const queued = value("SELECT id FROM village_requests WHERE status = 'pending'");
assert.match((await call('/api/manage/village-requests/' + queued + '/approve', { ...site, form: {} })).headers.get('location'), /ok=/);
assert.deepEqual({ ...county('tideswel') }, { county: 'derbyshire', place: 'tideswel' });
// A namesake in the same county adds somewhere nearby to its address and a Site Owner checks it.
assert.match(await asked(await signIn('third@example.org'), { name: 'Tideswell', slug: 'tideswell-litton', county: 'derbyshire' }), /sent=1&like=Tideswell/);
assert.equal(value("SELECT requested_slug FROM village_requests WHERE status = 'pending'"), 'tideswell-litton');
// Two villages in one county cannot share a place.
assert.match((await place('tideswell-cheshire', site, 'derbyshire')).headers.get('location'), /err=Derbyshire%20already%20has/);
assert.deepEqual({ ...county('tideswell-cheshire') }, { county: 'cheshire', place: 'tideswell' });
db.prepare("DELETE FROM villages WHERE slug IN ('tideswell-cheshire', 'tideswel')").run();

// Account deletion removes the home village with the account. The notice explains all of this.
await choose('tideswell');
const erased = await call('/api/manage/account/delete', { ...resident, form: { confirm_email: 'resident@example.org' } });
assert.equal(erased.status, 200);
assert.equal(value("SELECT COUNT(*) FROM users WHERE email = 'resident@example.org'"), 0);
assert.equal(value('SELECT COUNT(*) FROM village_residents'), 0);
const privacy = await page('/privacy');
assert.ok(privacy.includes('home village') && privacy.includes('never store it'));
// Follow the actual signed-out form, email preview and POST. Carry only the page choice.
for (const [key, heading] of [['saved', 'Saved items'], ['weekend', 'My weekend']]) {
  const destination = '/manage?' + key + '=1';
  const entry = await page(destination + '&results=42&q=private-example&village=hill&day=sunday&download=1');
  const action = entry.match(/action="(\/api\/auth\/request-link[^"]*)"/)?.[1];
  assert.equal(action, '/api/auth/request-link?' + key + '=1');
  const session = await signIn(key + '@example.org', new URL(action, base).search);
  assert.equal(session.location, destination);
  const returned = await call(session.location, session);
  assert.equal(returned.headers.get('cache-control'), 'no-store');
  assert.ok((await returned.text()).includes('<h1>' + heading + '</h1>'));
}
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
db.close();
console.log('Village search, nearest-first ordering and home village checks pass.');
