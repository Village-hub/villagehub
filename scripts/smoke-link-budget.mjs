import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { reserveLink, pruneLinkHistory } from '../src/worker/lib/db.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
const DB = {
  prepare: sql => ({ bind: (...params) => () => ({ results: db.prepare(sql).all(...params) }) }),
  batch: statements => statements.map(query => query()),
};
let id = 0;
const link = (name, ip, hourly = 2, daily = 3) => reserveLink({ DB }, name + '@example.org',
  String(++id), '+15 minutes', ip, hourly, daily);
assert.deepEqual(await Promise.all([link('a','one'), link('a','one')]), ['ok', 'recent']);
assert.equal(await link('b','one'), 'ip');
assert.equal(await link('b','two'), 'ok');
assert.equal(await link('c',null), 'global');
db.exec("UPDATE magic_links SET used_at=datetime('now')");
await pruneLinkHistory({ DB });
assert.equal(await link('a',null,0,0), 'recent');
assert.equal(await link('c',null,0,0), 'ok');
assert.equal(db.prepare('SELECT count(*) AS n FROM magic_links').get().n, 3);
db.close();
console.log('Magic link cooldown, IP and global limits passed.');
