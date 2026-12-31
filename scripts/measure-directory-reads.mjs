import assert from 'node:assert/strict';
import { withLocalD1 } from './local-read-fixture.mjs';
import { directoryQueries, publicPosts, favouriteUpdates } from '../src/worker/lib/db.js';

await withLocalD1(async db => {
  await db.exec(`CREATE TABLE listings(id INTEGER PRIMARY KEY,village_id INTEGER,title TEXT,status TEXT,archived_at TEXT,category_id INTEGER,featured INTEGER,kind TEXT,owner_user_id INTEGER,profile_json TEXT,logo_key TEXT,created_at TEXT,confirmed_at TEXT,description TEXT,pinned INTEGER,pin_order INTEGER);
CREATE INDEX idx_listings_village_status ON listings(village_id,status);
CREATE TABLE categories(id INTEGER PRIMARY KEY,village_id INTEGER,name TEXT,sort_order INTEGER);
CREATE TABLE listing_reviews(id INTEGER PRIMARY KEY,listing_id INTEGER,hidden INTEGER,rating INTEGER,updated_at TEXT);
CREATE INDEX reviews_recent ON listing_reviews(listing_id,hidden,updated_at DESC,id DESC);
CREATE TABLE posts(id INTEGER PRIMARY KEY,village_id INTEGER,body TEXT,featured INTEGER,created_at TEXT,listing_id INTEGER);
CREATE INDEX idx_posts_village_created ON posts(village_id,created_at);
CREATE INDEX idx_posts_listing_created ON posts(listing_id,created_at);
CREATE TABLE events(id INTEGER PRIMARY KEY,village_id INTEGER,listing_id INTEGER,starts_at TEXT,ends_at TEXT,title TEXT,location TEXT,description TEXT,created_at TEXT,cancelled INTEGER,calendar_sequence INTEGER,series_id INTEGER);
CREATE INDEX idx_events_village_starts ON events(village_id,starts_at);
CREATE INDEX idx_events_listing ON events(listing_id);
CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE);
CREATE TABLE villages(id INTEGER PRIMARY KEY,name TEXT,slug TEXT,county TEXT,place TEXT,status TEXT);
CREATE TABLE favourite_listings(user_id INTEGER,listing_id INTEGER,muted INTEGER,PRIMARY KEY(user_id,listing_id));
INSERT INTO villages VALUES(1,'Hill','hill',NULL,NULL,'active');
INSERT INTO users VALUES(1,'resident@example.org');
INSERT INTO favourite_listings VALUES(1,1,0);
INSERT INTO categories VALUES(1,1,'Food',1);`);
  const run = ({ sql, params }) => db.prepare(sql).bind(...params).all();
  const reads = {};
  function capture(key) {
    return { DB: { prepare: sql => ({ bind: (...params) => ({ all: async () => {
      const result = await run({ sql, params });
      reads[key] = result.meta.rows_read;
      return result;
    } }) }) } };
  }
  for (const n of [0, 8, 500]) {
    if (n) {
      await db.exec('DELETE FROM listings; DELETE FROM posts;');
      await db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
        INSERT INTO listings(id,village_id,title,status,category_id,kind,pinned,profile_json)
        SELECT i,1,'Cafe '||i,'published',1,'business',0,'{"features":["dogs"]}' FROM seq`).bind(n).run();
      await db.exec("INSERT INTO posts SELECT id,1,title,0,'2026-01-01',id FROM listings");
    }
    const filters = { page: 1, size: 24 };
    const [page, categories, pins] = await Promise.all(directoryQueries(1, filters, null).map(run));
    const saved = await run(directoryQueries(1, { ...filters, facilities: ['dogs'] }, null, true));
    const missing = await run(directoryQueries(1, { ...filters, query: 'absent' }, null)[0]);
    for (const filter of ['all', 'posts']) {
      const posts = await publicPosts(capture(filter), 1, 11, null, { filter });
      assert.equal(posts.length, Math.min(11, n));
    }
    assert.equal(page.results.length, Math.min(24, n));
    assert.equal(page.results[0]?.total ?? 0, n);
    assert.equal(saved.results.length, n);
    assert.equal(missing.results.length, 0);
    assert.ok(page.meta.rows_read <= 5*n + 60, 'Avoid a second directory candidate table');
    assert.ok(saved.meta.rows_read <= 2*n + 5, 'Avoid paging tables for saved searches');
    assert.ok(reads.posts <= 3*n + 5, 'Avoid window ranking on the posts tab');
    assert.ok(reads.all <= 6*n + 5, 'Check mixed feed read cost');
    console.log({ n, page: page.meta.rows_read, categories: categories.meta.rows_read,
      pins: pins.meta.rows_read, saved: saved.meta.rows_read, missing: missing.meta.rows_read, feed: reads });
  }
  for (const n of [0, 8, 500]) {
    await db.exec('DELETE FROM posts; DELETE FROM events;');
    await db.prepare(`INSERT INTO posts SELECT id,1,title,0,'2090-01-01 12:00:00',1
      FROM listings WHERE id<=?`).bind(n).run();
    await db.prepare(`INSERT INTO events(id,village_id,listing_id,title,starts_at,cancelled)
      SELECT id,1,1,title,datetime('2090-01-03','+'||id||' hours'),0 FROM listings WHERE id<=?`).bind(n).run();
    const mixed = await publicPosts(capture('mixed'), 1, 11, null, { filter: 'all' });
    const updates = await favouriteUpdates(capture('updates'), 'resident@example.org',
      '2090-01-02 00:00:00','2090-02-01 00:00:00','2090-01-02','2090-02-01');
    assert.equal(mixed.length, Math.min(11, 2*n));
    const size = Math.min(5, n);
    assert.deepEqual(updates.map(row => [row.category, row.target]), [
      ...Array.from({ length: size }, (_, i) => ['posts', n-i]),
      ...Array.from({ length: size }, (_, i) => ['events', i+1]),
    ]);
    assert.ok(reads.updates <= 2*n + 55, 'Limit each favourite category before combining results');
    assert.ok(reads.mixed <= 12*n + 5, 'Check mixed feed with upcoming events');
    console.log({ perType: n, mixed: reads.mixed, updates: reads.updates });
  }
});
