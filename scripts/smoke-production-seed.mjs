// Run against disposable SQLite only. Never open a deployed database.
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

db.exec("UPDATE villages SET moderation_level = 'approve_featured_only'");
db.exec("UPDATE categories SET name = 'Local clubs' WHERE slug = 'clubs'");
db.exec(seed);
assert.equal(moderation.get().moderation_level, 'approve_featured_only');
assert.equal(db.prepare("SELECT name FROM categories WHERE slug = 'clubs'").get().name, 'Local clubs');
assert.equal(count('categories'), 4);
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
db.close();
console.log('Production baseline passes fresh install and rerun checks.');
