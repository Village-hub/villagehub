import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { changeListingOwners } from '../src/worker/lib/db.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
db.exec(readFileSync('seed-production.sql', 'utf8'));
db.exec(`
  INSERT INTO users (id,email,is_site_owner) VALUES
    (1,'first@example.org',0),(2,'second@example.org',0),(3,'admin@example.org',1);
  INSERT INTO listings(id,village_id,title,owner_user_id) SELECT 1,id,'Test',1 FROM villages;
  INSERT INTO listing_owners(listing_id,user_id) VALUES(1,1);
`);
const env = { DB: {
  prepare: sql => ({ bind: (...args) => () => ({ meta: db.prepare(sql).run(...args) }) }),
  batch(steps) {
    db.exec('BEGIN');
    try {
      const results = steps.map(step => step());
      db.exec('COMMIT');
      return results;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  },
} };
const current = () => db.prepare('SELECT * FROM listings WHERE id=1').get();
const change = (action, target, actor = 'first', listing = current()) =>
  changeListingOwners(env, listing, actor + '@example.org', target, action);
const expect = (primary, ids) => {
  assert.equal(current().owner_user_id, primary);
  assert.deepEqual(db.prepare('SELECT user_id FROM listing_owners ORDER BY user_id').all().map(r => r.user_id), ids);
};
const original = current();
assert.equal(await change('remove', 1), false);
assert.equal(await change('transfer', 2, 'first', { ...original, village_id: 999 }), false);
assert.equal(await change('transfer', 999), false);
db.exec("CREATE TRIGGER interrupt BEFORE UPDATE ON listings BEGIN SELECT RAISE(ABORT,'interrupted'); END;");
await assert.rejects(change('transfer', 2), /interrupted/);
expect(1, [1]);
db.exec('DROP TRIGGER interrupt');
assert.ok(await change('add', 2));
assert.equal(await change('transfer', 2, 'second'), false);
assert.ok(await change('transfer', 2));
expect(2, [2]);
assert.equal(await change('transfer', 3, 'admin', original), false);
assert.equal(await change('add', 1), false);
assert.ok(await change('add', 1, 'second'));
assert.ok(await change('remove', 2, 'second'));
expect(1, [1]);
assert.ok(await change('transfer', 3, 'admin'));
expect(3, [3]);
db.close();
console.log('Atomic handover, rollback, stale authority and last-owner checks passed.');
