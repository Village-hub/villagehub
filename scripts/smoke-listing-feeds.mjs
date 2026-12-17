import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker/index.js';
import { createSession } from '../src/worker/lib/auth.js';
import { occurrences } from '../src/worker/lib/recurrence.js';
import { parseProfile, publicProfile } from '../src/worker/lib/profile.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  if (file.startsWith('0015')) db.exec(`
    INSERT INTO villages (slug, name) VALUES ('hill', 'Hill');
    INSERT INTO posts (village_id, body) VALUES (1, 'Original news');
  `);
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
db.exec(`
  INSERT INTO users (email) VALUES ('club@example.org'), ('other@example.org');
  INSERT INTO listings (village_id, title, kind, status, owner_user_id)
    VALUES (1, 'Chess', 'group', 'published', 1), (1, 'Cafe', 'business', 'published', 2);
  INSERT INTO listing_owners (listing_id, user_id) VALUES (1,1),(2,2);
`);
const env = { SESSION_SECRET: 'fixture-only', DB: {
  prepare(sql) {
    const stmt = db.prepare(sql);
    return { bind: (...args) => ({
      first: () => stmt.get(...args), all: () => ({ results: stmt.all(...args) }),
      run: () => ({ meta: stmt.run(...args) }),
    }) };
  },
} };
const session = await createSession(env, 'club@example.org', 1);
async function visit(path, fields, status = 200, signedIn = Boolean(fields)) {
  const response = await worker.fetch(new Request('http://hill.localhost' + path, {
    method: fields ? 'POST' : 'GET', body: fields ? new URLSearchParams(fields) : undefined,
    headers: signedIn ? { cookie: 'vh_session=' + session.value, origin: 'http://hill.localhost' } : {},
  }), env);
  assert.equal(response.status, status, path);
  return response.text();
}
assert.doesNotMatch(await visit('/listings/1'), /Post an update/);
assert.match(await visit('/listings/1', null, 200, true), /Post an update/);
assert.doesNotMatch(await visit('/listings/2', null, 200, true), /Post an update/);
const editor = await visit('/events/manage?listing_id=1', null, 200, true);
assert.match(editor, /value="1" selected>Chess/);
assert.match(editor, /One-off event/);
assert.doesNotMatch(editor, /Cafe/);
await visit('/post', { body: 'Forbidden' }, 400);
await visit('/post', { body: 'Forbidden', listing_id: 2 }, 400);
await visit('/post', { body: 'Club news', listing_id: 1 });
const event = { title: 'Chess night', listing_id: 1, starts_at: '2090-05-10T19:00' };
const manage = fields => visit('/events/manage', fields, 302);
await manage({ ...event, repeat: 'weekly', count: 3 });
await manage({ ...event, title: 'Earlier', starts_at: '2090-05-01T19:00' });
await manage({ ...event, listing_id: 2 });
await manage({ ...event, listing_id: '' });
await manage({ ...event, repeat: 'daily', count: 1000 });
assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 4);
db.exec("INSERT INTO events (village_id, listing_id, title, starts_at) VALUES (1,2,'Tea','2090-04-01 12:00:00')");
await manage({ ...event, id: 5 });
await manage({ action: 'delete', id: 5 });
assert.equal(db.prepare('SELECT title FROM events WHERE id=5').get().title, 'Tea');
for (const path of ['/', '/listings/1', '/feed']) {
  const text = await visit(path);
  assert.ok(text.includes('Club news') && text.includes('Chess night'), path);
  assert.ok(!text.includes('Forbidden') && !text.includes('club@example.org'));
  assert.ok(text.indexOf('Earlier') < text.indexOf('Chess night'));
  assert.equal(text.includes('Original news'), path !== '/listings/1');
}
assert.ok(!(await visit('/listings/2')).includes('Club news'));
await manage({ ...event, title: 'Past meeting', starts_at: '2001-01-01T12:00' });
const timeline = await visit('/listings/1');
assert.ok(timeline.indexOf('Chess night') < timeline.indexOf('Club news'));
assert.ok(timeline.indexOf('Club news') < timeline.indexOf('Past meeting'));
await manage({ action: 'delete', id: 1 });
assert.equal(db.prepare('SELECT count(*) n FROM events WHERE listing_id=1').get().n, 4);
db.exec("UPDATE listings SET archived_at=datetime('now') WHERE id=1");
// Existing calendar entries survive archive without organiser attribution.
assert.doesNotMatch((await visit('/')).split('<h2>Village feed</h2>')[1].split('</section>')[0], /Club news|Chess night/);
assert.doesNotMatch(await visit('/feed'), /Club news|Chess night/);
assert.equal(occurrences('2027-03-21 10:00:00', null, 'weekly', 2)[1].start, '2027-03-28 09:00:00');
assert.equal(occurrences('2027-03-21 01:30:00', null, 'weekly', 2), null);
assert.equal(occurrences('2027-01-01 10:00:00', '2027-01-01 11:00:00', 'fortnightly', 2)[1].end, '2027-01-15 11:00:00');
assert.equal(occurrences('2027-01-31 10:00:00', null, 'monthly', 2)[1].start, '2027-03-31 09:00:00');
assert.equal(occurrences('2027-01-01 10:00:00', null, 'weekly', 53), null);
const form = new URLSearchParams({ phone: '01234 567890', facebook_url: 'https://facebook.com/club' });
form.set('start_0', '09:00');
form.set('end_0', '16:00');
const profile = publicProfile({ profile_json: parseProfile(form).json });
assert.match(profile, /tel:01234567890/);
assert.match(profile, /facebook.com\/club/);
form.set('phone', 'bad');
assert.ok(parseProfile(form).error);
// Give pagination a deterministic data set in this in-memory SQLite fixture.
db.exec('DELETE FROM events; DELETE FROM posts;');
for (let i = 1; i <= 8; i++) {
  db.prepare('INSERT INTO posts(village_id, body) VALUES (1,?)').run('Village update ' + i);
  db.prepare("INSERT INTO events(village_id,title,starts_at) VALUES (1,?,?)")
    .run('Village event ' + i, '2092-04-0' + i + ' 10:00:00');
}
const feed = async path => (await visit(path)).split('<h2>Village feed</h2>')[1].split('</section>')[0];
const mixed = await feed('/?q=hill');
assert.equal(mixed.match(/class="activity"/g).length, 6);
assert.match(mixed, /Village update 8/);
assert.match(mixed, /Village event 1/);
assert.ok(mixed.includes('q=hill&amp;feed=all&amp;page=2#village-feed'));
const posts = await feed('/?feed=posts');
assert.doesNotMatch(posts, /Village event|Village update 2/);
const more = await feed('/?feed=posts&page=2');
assert.match(more, /Village update 2/);
assert.doesNotMatch(more, /Village update 8/);
assert.match(more, /Previous/);
const events = await feed('/?feed=events&page=2');
assert.match(events, /Village event 8/);
assert.doesNotMatch(events, /Village update/);
console.log('Listing feeds, permissions, profile and recurrence checks passed.');
