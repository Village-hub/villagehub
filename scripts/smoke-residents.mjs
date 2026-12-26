import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker/index.js';
import { createSession } from '../src/worker/lib/auth.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  if (file.startsWith('0020')) db.exec(`
    INSERT INTO users (email,role_intent) VALUES ('a@example.org','resident'),('b@example.org','');
    INSERT INTO villages (slug,name) VALUES ('hill','Hill'),('vale','Vale');
    INSERT INTO village_members (user_id,village_id,role) VALUES (2,1,'owner');
    INSERT INTO listings (village_id,title,status) VALUES (1,'Cafe','published'),(1,'Hidden','pending');
    INSERT INTO events (village_id,title,starts_at) VALUES (2,'Picnic','2099-01-02 10:00:00');
    INSERT INTO posts (village_id,body,listing_id) VALUES (1,'Cafe news',1),(1,'Secret',2),(2,'Vale update',NULL);
  `);
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
const env = { SESSION_SECRET: 'residents-test', DISPLAY_MAGIC_LINKS: '1', DB: {
  prepare(sql) {
    const statement = db.prepare(sql);
    return { bind: (...args) => ({
      first: () => statement.get(...args), all: () => ({ results: statement.all(...args) }),
      run: () => ({ meta: statement.run(...args) }),
      read: statement.columns().length > 0,
    }) };
  },
  batch: statements => statements.map(stmt => stmt.read ? stmt.all() : stmt.run()),
} };
const origin = 'https://village-hub.askewholdings.workers.dev';
const cookie = async (name, id) => 'vh_session=' + (await createSession(env, name + '@example.org', id)).value;
const a = await cookie('a', 1);
const b = await cookie('b', 2);
const request = (path, user, body) => worker.fetch(new Request(origin + path, {
  method: body ? 'POST' : 'GET', headers: { cookie: user, origin }, body,
}), env);
async function get(path, user = a) {
  const res = await request(path, user);
  assert.equal(res.status, 200, path);
  return res.text();
}
async function change(path, user = a) {
  const res = await request('/api/manage/residents/' + path, user, new URLSearchParams({ user_id: '2' }));
  assert.equal(res.status, 302, path);
  return res.headers.get('Location');
}
assert.match(await get('/', a), /Every village deserves/);
assert.match(await get('/v/hill', ''), /Sign in to join/);
assert.match(await get('/v/hill'), /Joining gives no management access/);
await change('join/hill', '');
assert.match(await get('/v/hill'), /0 residents joined/);
const joinToReview = await request('/v/hill/api/manage/residents/join/hill', a, new URLSearchParams({ review: '1' }));
assert.equal(joinToReview.headers.get('location'), '/v/hill/listings/1#reviews');
assert.match(await get('/'), /<img class="hero-art" src="\/img\/hero-village\.webp"/);
await change('join/hill');
assert.match(await get('/v/hill', ''), /1 resident joined/);
assert.doesNotMatch(await get('/v/hill', ''), /a@example.org/);
assert.doesNotMatch(await get('/v/hill'), /Post to feed|Manage events/);
const denied = await request('/v/hill/post', a, new URLSearchParams({ body: 'Resident post' }));
assert.match(await denied.text(), /Only Village Owners and listing owners/);
assert.equal(db.prepare('SELECT count(*) n FROM village_members WHERE user_id=1').get().n, 0);
assert.doesNotMatch(await get('/', b), /Cafe news/);
await change('home/hill');
await change('home/vale');
assert.match(await get('/'), /Hill · Home/);
await change('join/vale');
await change('home/vale');
const home = await get('/');
assert.match(home, /Vale · Home/);
assert.doesNotMatch(home, /Hill · Home|Secret/);
assert.match(home, /href="\/v\/hill\/posts\/1">Cafe news/);
assert.match(home, /href="\/v\/vale\/events\/1">Picnic/);
assert.match(await get('/v/hill/listings/1'), /Add to favourites/);
assert.match(await get('/v/vale/events/1'), /Save event/);
await change('save/listing/1');
await change('save/listing/1');
await change('save/listing/2');
assert.match(await get('/v/vale/events/1'), /does not add this to your calendar/);
await change('save/event/1');
assert.match(await get('/v/vale/events/1'), /role="status">Saved privately/);
assert.equal(db.prepare('SELECT count(*) n FROM favourite_listings').get().n, 1);
assert.match(home, /href="\/manage\?saved=1">Saved items/);
const saved = await request('/manage?saved=1', a);
assert.equal(saved.headers.get('cache-control'), 'no-store');
const savedHtml = await saved.text();
assert.match(savedHtml, /Cafe · Hill/);
assert.match(savedHtml, /Saved events \(1\)/);
assert.match(savedHtml, /Picnic · Vale/);
assert.doesNotMatch(savedHtml, /Delete my account/);
assert.match(await get('/v/hill/listings/1'), /View saved items/);
assert.match(await get('/manage?saved=1', ''), /<h1>Sign in/);
assert.doesNotMatch(await get('/manage?saved=1', b), /Cafe · Hill|Picnic · Vale/);
assert.match(await get('/manage?section=residents'), /Cafe · Hill/);
assert.match(await get('/manage?section=residents'), /Picnic · Vale/);
const remove = await request('/api/manage/residents/remove/listing/1', a, new URLSearchParams({ from: 'saved' }));
assert.equal(remove.headers.get('Location'), '/manage?saved=1');
assert.match(await get('/manage?saved=1'), /Favourite businesses and groups \(0\)/);
assert.doesNotMatch(await get('/manage?section=residents'), /Cafe · Hill/);
await change('save/listing/1');
await change('remove/event/1');
assert.doesNotMatch(await get('/manage?section=residents'), /Picnic · Vale/);
await change('save/event/1');
assert.doesNotMatch(await get('/manage?section=residents', b), /Cafe · Hill|Picnic · Vale/);
await change('remove/event/1', b);
assert.match(await get('/manage?section=residents'), /Picnic · Vale/);
await change('join/hill', b);
await change('leave/hill', b);
assert.equal(db.prepare('SELECT role FROM village_members WHERE user_id=2').get().role, 'owner');
await change('leave/vale');
assert.doesNotMatch(await get('/'), /Vale update|Picnic|· Home/);
await change('join/vale');
db.exec("UPDATE villages SET status='suspended' WHERE slug='vale'; UPDATE listings SET archived_at=datetime('now') WHERE id=1");
assert.doesNotMatch(await get('/'), /Cafe news|Vale update|Picnic/);
assert.doesNotMatch(await get('/manage?section=residents'), /Cafe · Hill|Picnic · Vale/);
assert.doesNotMatch(await get('/manage?saved=1'), /Cafe · Hill|Picnic · Vale/);
await change('leave/vale');
await change('join/vale');
assert.equal(db.prepare('SELECT count(*) n FROM village_residents').get().n, 1);
db.exec("UPDATE villages SET status='active'; DELETE FROM events WHERE id=1");
assert.doesNotMatch(await get('/manage?section=residents'), /Picnic · Vale/);
db.exec("INSERT INTO events(village_id, title, starts_at) VALUES(2,'Fair','2099-03-04 12:00:00')");
await change('save/event/2');
db.exec("PRAGMA foreign_keys=OFF");
await request('/api/manage/account/delete', a, new URLSearchParams({ confirm_email: 'a@example.org' }));
for (const table of ['village_residents','favourite_listings','saved_events']) {
  assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0, table);
}
assert.equal(db.prepare('SELECT count(*) n FROM users WHERE id=1').get().n, 0);
console.log('Resident joins, home selection, saved items, privacy, permissions and erasure passed.');
