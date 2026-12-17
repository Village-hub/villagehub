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
assert.equal(count('categories'), 4);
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
for (const [host, path, status] of [
  ['', '/', 200], ['', '/sitemap.xml', 200], ['', '/missing', 404],
  ['tideswell.', '/', 200], ['tideswell.', '/events', 200], ['tideswell.', '/submit', 200],
  ['tideswell.', '/feed', 200], ['tideswell.', '/events.ics', 200],
  ['missing.', '/', 404], ['tideswell.', '/events/999', 404],
  ['tideswell.', '/events/999/ics.ics', 404], ['tideswell.', '/groups/unknown', 404],
]) {
  const url = 'https://' + host + 'villagehub.uk' + path;
  const response = await worker.fetch(new Request(url), env);
  assert.equal(response.status, status, url);
  const body = await response.text();
  assert.ok(!body.includes('[demo]'), url);
  if (!host && path === '/') assert.ok(body.includes('href="mailto:contact@villagehub.uk"'));
  if (host === 'missing.') assert.ok(body.includes('href="https://villagehub.uk/"'));
  if (path === '/sitemap.xml') assert.ok(body.includes('https://tideswell.villagehub.uk'));
}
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
assert.equal(count('categories'), 4);
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
db.close();
console.log('Production baseline passes fresh install and rerun checks.');
