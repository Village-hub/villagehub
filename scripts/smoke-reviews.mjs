import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker/index.js';
import { createSession } from '../src/worker/lib/auth.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  if (file.startsWith('0023')) db.exec(`
    INSERT INTO users (email,role_intent) VALUES ('a@example.org','resident'),('b@example.org','');
    INSERT INTO villages (slug,name) VALUES ('hill','Hill'),('vale','Vale');
    INSERT INTO village_members (user_id,village_id,role) VALUES (2,1,'owner');
    INSERT INTO listings (village_id,title,status) VALUES (1,'Cafe','published'),(1,'Hidden','pending');
    INSERT INTO events (village_id,title,starts_at) VALUES (2,'Picnic','2099-01-02 10:00:00');
    INSERT INTO posts (village_id,body,listing_id) VALUES (1,'Cafe news',1),(1,'Secret',2),(2,'Vale update',NULL);
  `);
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
const env = { SESSION_SECRET: 'reviews-test', DISPLAY_MAGIC_LINKS: '1', DB: {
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
const listing = '/v/hill/listings/1';
const post = async (user, fields, status = 302, path = listing) => {
  const response = await request(path + '/reviews', user, new URLSearchParams(fields));
  assert.equal(response.status, status, fields.action + ' ' + path);
  return response.headers.get('location');
};
const draft = { action: 'save', name: 'Forged byline', rating: 5, body: 'Friendly <staff>' };
assert.match(await get(listing, ''), /No reviews yet/);
await post('', draft, 403);
await post(a, draft, 403);
db.exec("INSERT INTO village_residents(user_id,village_id) VALUES(1,1),(1,2)");
assert.match(await get(listing), /name="publish_email"/);
await post(a, draft, 400);
db.exec("UPDATE users SET display_name='Pat <P>' WHERE id=1");
assert.doesNotMatch(await get(listing), /name="name"|name="publish_email"/);
await post(a, draft, 404, '/v/vale/listings/1');
await post(a, draft, 404, '/v/hill/listings/2');
for (const invalid of [{ rating: 0 }, { rating: 6 }, { rating: '1.5' },
  { body: 'a@example.org' }, { body: ' ' }, { body: 'x'.repeat(601) }]) {
  await post(a, { ...draft, ...invalid }, 400);
}
assert.equal((await get(listing)).match(/type="radio" name="rating"/g).length, 5);
await post(a, draft);
await post(a, draft, 409);
const page = await get(listing, '');
assert.match(page, /5.0 out of 5 · 1 review/);
assert.match(page, /Pat &lt;P&gt;/);
assert.match(page, /Friendly &lt;staff&gt;/);
assert.doesNotMatch(page, /a@example.org|Forged byline|<staff>|Edit your review|Moderate reviews|Flag for moderation/);
const original = { id: 1, revision: 1 };
await post(a, { ...draft, ...original });
assert.equal(db.prepare('SELECT revision FROM listing_reviews').get().revision, 1);
await post(b, { ...draft, ...original }, 403);
await post(b, { ...original, action: 'remove' }, 409);
await post(a, { ...original, action: 'hide' }, 403);
await post(a, { ...draft, ...original, rating: 1 });
await post(a, { ...draft, ...original }, 409);
assert.match(await get(listing), /1.0 out of 5 · 1 review/);
const edited = { id: 1, revision: 2 };
db.exec(`INSERT INTO users(email) VALUES('person3@example.org'),('person4@example.org');
  UPDATE listings SET owner_user_id=3 WHERE id=1;
  INSERT INTO listing_owners(listing_id,user_id) VALUES(1,3),(1,4)`);
const owner = await cookie('person3',3);
const coOwner = await cookie('person4',4);
for (const actor of [owner, coOwner]) {
  const html = await get(listing,actor);
  assert.match(html, /Flag for moderation/);
  const dashboard = await get('/manage?section=business', actor);
  assert.match(dashboard, /href="\/v\/hill\/listings\/1#reviews">View and flag reviews/);
  assert.doesNotMatch(dashboard, /Moderate reviews/);
  assert.doesNotMatch(html, /Hide review|href="\/v\/hill\/reviews"|Remove your review/);
  assert.equal((await request('/v/hill/reviews',actor)).status,403);
  for (const action of ['hide','dismiss','restore']) await post(actor,{ ...edited, action },403);
  await post(actor,{ ...edited, action:'remove' },409);
}
await post(owner, { ...edited, action: 'report' });
assert.match(await get(listing,''), /1.0 out of 5 · 1 review/);
db.exec("INSERT INTO village_members(user_id,village_id,role) VALUES(4,1,'owner')");
await post(coOwner,{ ...edited,action:'hide' },403);
assert.doesNotMatch(await get('/v/hill/reviews',coOwner),/Friendly/);
assert.equal((await request('/v/hill/reviews', a)).status, 403);
assert.match(await get('/v/hill/reviews', b), /Friendly/);
await post(b, { ...edited, action: 'hide' });
await post(b, { ...edited, action: 'hide' }, 409);
assert.equal(db.prepare("SELECT count(*) n FROM governance_events WHERE action='review_moderated'").get().n, 1);
assert.match(await get(listing, ''), /No reviews yet/);
assert.doesNotMatch(await get(listing, ''), /Friendly/);
assert.match(await get('/v/hill/reviews?hidden=1', b), /Friendly/);
await post(a, { ...draft, id: 1, revision: 3 }, 403);
await post(b, { id: 1, revision: 3, action: 'restore' });
assert.match(await get(listing, ''), /Friendly/);
assert.doesNotMatch(await get('/v/hill', b), /Moderate reviews/);
assert.match(await get('/manage?section=village', b), /href="\/v\/hill\/reviews">Moderate reviews/);
assert.doesNotMatch(await get('/manage?section=village', b), /href="\/v\/vale\/reviews"/);
assert.doesNotMatch(await get('/v/hill', a), /Moderate reviews/);
db.exec("UPDATE village_members SET role='editor' WHERE user_id=2");
assert.doesNotMatch(await get('/v/hill', b), /Moderate reviews/);
assert.doesNotMatch(await get('/manage?section=village', b), /Moderate reviews/);
assert.doesNotMatch(await get(listing,b), /Hide review|Moderate reviews|Flag for moderation/);
assert.equal((await request('/v/hill/reviews',b)).status,403);
await post(b, { id: 1, revision: 4, action: 'hide' },403);
await post(b, { id: 1, revision: 4, action: 'report' },403);
await post(owner, { id: 1, revision: 4, action: 'report' });
db.exec('UPDATE users SET is_site_owner=1 WHERE id=2');
assert.match(await get('/manage?section=village', b), /href="\/v\/vale\/reviews">Moderate reviews/);
assert.match(await get('/v/hill/reviews',b),/Friendly/);
await post(b, { id: 1, revision: 4, action: 'dismiss' });
assert.doesNotMatch(await get('/v/hill/reviews', b), /Friendly/);
db.exec('UPDATE users SET is_site_owner=0 WHERE id=2');
for (let i=3; i<=7; i++) {
  if (i>4) db.prepare('INSERT INTO users(email) VALUES(?)').run('person'+i+'@example.org');
  db.prepare('INSERT INTO village_residents(user_id,village_id) VALUES(?,1)').run(i);
  await post(await cookie('person'+i, i), { ...draft, publish_email:'yes', body: 'Comment '+i, rating: 4 });
}
const six = await get(listing, '');
assert.match(six, /<h3>person7@example.org<\/h3>/);
db.exec("UPDATE users SET display_name='Robin' WHERE id=7; UPDATE users SET display_name=NULL WHERE id=7");
assert.match(await get(listing,''), /<h3>Robin<\/h3>/);
assert.doesNotMatch(await get(listing,''), /person7@example.org/);
assert.match(six, /3.5 out of 5 · 6 reviews/);
assert.equal(six.match(/class="review"/g).length, 5);
assert.ok(six.indexOf('Comment 7') < six.indexOf('Comment 3'));
assert.doesNotMatch(six, /Friendly/);
assert.match(await get(listing+'?reviews=2', ''), /Friendly/);
db.exec("DELETE FROM village_residents WHERE user_id=1 AND village_id=1");
await post(a, { ...draft, id: 1, revision: 5 }, 403);
await post(a, { id: 1, revision: 5, action: 'remove' });
assert.match(await get(listing, ''), /4.0 out of 5 · 5 reviews/);
db.exec("UPDATE villages SET status='suspended' WHERE id=1");
assert.equal((await request(listing, '')).status, 403);
await post(b, { id: 2, revision: 1, action: 'hide' }, 403);
db.exec("UPDATE villages SET status='active'; UPDATE listings SET archived_at=datetime('now') WHERE id=1");
await post(b, { id: 2, revision: 1, action: 'hide' }, 404);
db.exec("INSERT INTO listings(village_id,title,kind,status) VALUES(2,'Club','group','published')");
await post(a, draft, 302, '/v/vale/listings/3');
assert.doesNotMatch(await get('/v/vale/listings/3',owner), /Flag for moderation|Moderate reviews/);
await post(owner, { id: 7, revision: 1, action: 'report' }, 403, '/v/vale/listings/3');
await post(b, { id: 7, revision: 1, action: 'hide' }, 403, '/v/vale/listings/3');
const longName = 'long-account-name-for-a-review-without-a-display-name';
db.prepare('INSERT INTO users(email) VALUES(?)').run(longName+'@example.org');
db.exec('UPDATE listings SET archived_at=NULL WHERE id=1; INSERT INTO village_residents(user_id,village_id) VALUES(8,1)');
const longUser = await cookie(longName,8);
await post(longUser, { ...draft, publish_email:'yes' });
assert.ok((await get(listing,'')).includes(longName+'@example.org'));
db.exec('PRAGMA foreign_keys=OFF');
await request('/api/manage/account/delete', a, new URLSearchParams({ confirm_email: 'a@example.org' }));
assert.match(await get('/v/vale/listings/3', ''), /No reviews yet/);
console.log('Review eligibility, visibility, ratings, edits, moderation, paging and erasure passed.');
