// Run against disposable SQLite only. Never open a deployed database.
import worker from '../src/worker/index.js';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
const seed = readFileSync('seed-production.sql', 'utf8');
db.exec(seed);
db.exec(seed);
const count = table => db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n;
assert.equal(count('villages'), 1);
assert.equal(count('categories'), 5);
const moderation = db.prepare("SELECT moderation_level FROM villages WHERE slug = 'tideswell'");
assert.equal(moderation.get().moderation_level, 'approve_all');
for (const table of ['users', 'village_members', 'posts', 'events', 'listings', 'group_pages']) {
  assert.equal(count(table), 0, table);
}

// Read-only Worker rehearsal with production host checks and no external services.
const env = {
  DEPLOYMENT_ENV: 'production', MAIL_FROM: 'test@example.org', BREVO_API_KEY: 'dummy',
  SITE_OWNER_EMAILS: 'owner@example.org', SESSION_SECRET: 'fixture-only',
  DB: {
    batch: statements => statements.map(statement => statement.all()),
    prepare(sql) {
      const statement = db.prepare(sql);
      return { bind: (...args) => ({
        first: () => statement.get(...args),
        all: () => ({ results: statement.all(...args) }),
        run: () => ({ meta: statement.run(...args) }),
      }) };
    },
  },
};
const village = '/derbyshire/tideswell';
for (const [host, path, status] of [
  ['', '/', 200], ['', '/sitemap.xml', 200], ['', '/missing', 404],
  [village, '/', 200], [village, '/events', 200], [village, '/submit', 200],
  [village, '/feed', 200], [village, '/events.ics', 200], ['/v/tideswell', '/events', 308],
  ['/derbyshire/missing', '/', 404], ['/v/missing', '/', 404], [village, '/events/999', 404],
  [village, '/events/999/ics.ics', 404], [village, '/groups/unknown', 404],
]) {
  const url = 'https://villagehub.uk' + host + path;
  const response = await worker.fetch(new Request(url), env);
  assert.equal(response.status, status, url);
  const body = await response.text();
  assert.ok(!body.includes('[demo]'), url);
  if (status === 200 && path === '/') {
    assert.ok(body.includes('rel="canonical" href="' + url + '"'), url);
    assert.ok(body.includes('property="og:url" content="' + url + '"'), url);
  }
  if (!host && path === '/') assert.ok(body.includes('href="mailto:contact@villagehub.uk"'));
  if (host === '/v/missing') assert.ok(body.includes('Village not found') && body.includes('href="/"'));
  if (path === '/sitemap.xml') assert.ok(body.includes('<loc>https://villagehub.uk/derbyshire/tideswell</loc>'));
}
// Retired village subdomains serve a plain 404 that names the main site.
const retired = await worker.fetch(new Request('https://tideswell.villagehub.uk/'), env);
assert.equal(retired.status, 404);
assert.ok((await retired.text()).includes('href="https://villagehub.uk/"'));
assert.equal(count('village_members'), 0);

// No network calls. Exercise remote display mode and a failed provider configuration.
const logs = [];
const { log, error } = console;
try {
  console.log = console.error = (...args) => logs.push(args.join(' '));
  const login = (email, settings) => worker.fetch(new Request('https://test.workers.dev/api/auth/request-link', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }),
  }), { DB: env.DB, ...settings });
  const display = await login('display@example.org', { DISPLAY_MAGIC_LINKS: '1' });
  assert.equal(display.status, 200);
  assert.ok((await display.json()).magicLink);
  assert.equal((await login('missing@example.org', {})).status, 502);
  const failure = await worker.fetch(new Request('https://villagehub.uk/?q=private'), {
    ...env, DB: { prepare() { throw Error('D1_ERROR: private@example.org'); } },
  });
  assert.equal(failure.status, 500);
} finally {
  console.log = log;
  console.error = error;
}
assert.ok(JSON.stringify(logs) === JSON.stringify(['mail_delivery_failed', 'database_error']), 'Unexpected diagnostic output');

db.exec("UPDATE villages SET moderation_level = 'approve_featured_only'");
db.exec("UPDATE categories SET name = 'Local clubs' WHERE slug = 'clubs'");
db.exec(seed);
assert.equal(moderation.get().moderation_level, 'approve_featured_only');
assert.equal(db.prepare("SELECT name FROM categories WHERE slug = 'clubs'").get().name, 'Local clubs');
assert.equal(count('categories'), 5);
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);

// Upgrade a village with a legacy category, including a village that already has Shops.
const upgrade = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql') && f < '0022').sort()) {
  upgrade.exec(readFileSync('migrations/' + file, 'utf8'));
}
upgrade.exec(`
  INSERT INTO villages (slug,name) VALUES ('hill','Hill'), ('lake','Lake');
  INSERT INTO categories (village_id,name,slug) VALUES
    (1,'Shops & services','shops-services'),(2,'Shops & services','shops-services'),(2,'Shops','shops');
  INSERT INTO listings (village_id,category_id,title) VALUES (1,1,'Bakery'), (2,2,'Grocer');
`);
upgrade.exec(readFileSync('migrations/0022_shops_and_services.sql','utf8'));
assert.equal(upgrade.prepare("SELECT count(*) n FROM categories WHERE slug='services'").get().n, 2);
assert.deepEqual(upgrade.prepare(`SELECT category_id FROM listings l JOIN categories c
  ON c.id=l.category_id AND c.village_id=l.village_id WHERE c.slug='shops' ORDER BY l.id`).all().map(r => r.category_id), [1,3]);
assert.deepEqual(upgrade.prepare('PRAGMA foreign_key_check').all(), []);
upgrade.close();
db.close();
console.log('Production baseline passes fresh install and rerun checks.');
