import assert from 'node:assert/strict';
import { withLocalD1 } from './local-read-fixture.mjs';
import { challengeProgress } from '../src/worker/lib/db.js';

await withLocalD1(async db => {
  await db.exec(`CREATE TABLE villages(id INTEGER PRIMARY KEY,status TEXT);
CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE);
CREATE TABLE listings(id INTEGER PRIMARY KEY,village_id INTEGER,status TEXT,kind TEXT,title TEXT,created_at TEXT,archived_at TEXT,suggested_by INTEGER);
CREATE INDEX idx_listings_village_status ON listings(village_id,status);
INSERT INTO villages VALUES(1,'active'),(2,'active');
INSERT INTO users VALUES(1,'resident@example.org');`);
  let reads, plan;
  const DB = { prepare: sql => ({ bind: (...params) => ({ first: async () => {
    if (!plan) {
      plan = await db.prepare('EXPLAIN QUERY PLAN ' + sql).bind(...params).all();
      console.log(plan.results.map(step => step.detail));
    }
    const result = await db.prepare(sql).bind(...params).all();
    reads = result.meta.rows_read;
    return result.results[0];
  } }) }) };
  for (const n of [0, 8, 500]) {
    await db.exec('DELETE FROM listings');
    // Keep an equally busy neighbouring village outside the count and read budget.
    await db.prepare(`WITH RECURSIVE seq(i) AS (
      SELECT 1 WHERE ?>0 UNION ALL SELECT i+1 FROM seq WHERE i<?
    ) INSERT INTO listings(village_id,status,kind,title,created_at,suggested_by)
      SELECT v.id,'published','business','Shop '||i,'2020-01-05',1 FROM villages v CROSS JOIN seq`)
      .bind(n, n).run();
    if (n) {
      await db.exec(`INSERT INTO listings(village_id,status,kind,title,created_at) VALUES(1,'published','business',' SHOP 1 ','2019-12-01');`);
    }
    for (const email of [null, 'resident@example.org']) {
      const row = await challengeProgress({ DB }, 1, 'business', '2020-01-01', '2020-02-01', email);
      assert.equal(row.total, Math.max(0, n-1));
      assert.equal(row.contributed, n && email ? 1 : null);
      assert.ok(reads <= 2*n + 5, 'Keep challenge reads scoped to one village');
      console.log({ n, signedIn: Boolean(email), reads });
    }
  }
});
