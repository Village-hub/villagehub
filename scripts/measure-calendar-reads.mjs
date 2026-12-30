import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { calendarPage } from '../src/worker/lib/db.js';
import { londonMidnights } from '../src/worker/lib/dates.js';

// A private local binding, independent of the checkout's D1, secrets and dev server.
const dir = mkdtempSync(join(tmpdir(), 'vh-calendar-'));
const configPath = join(dir, 'wrangler.json');
writeFileSync(configPath, JSON.stringify({
  name: 'calendar-check', compatibility_date: '2026-01-01',
  d1_databases: [{ binding: 'DB', database_name: 'fixture', database_id: 'local-only' }],
}));
let proxy;
try {
  proxy = await getPlatformProxy({ configPath, persist: false });
  const db = proxy.env.DB;
  const bounds = londonMidnights('2026-12');
  let reads;
  const env = { DB: {
    prepare: sql => db.prepare(sql),
    async batch(statements) {
      const result = await db.batch(statements);
      reads = result.map(r => r.meta.rows_read);
      return result;
    },
  } };
  await db.exec(`CREATE TABLE events(id INTEGER PRIMARY KEY,village_id INTEGER,listing_id INTEGER,starts_at TEXT,ends_at TEXT,title TEXT,location TEXT,description TEXT,created_at TEXT,cancelled INTEGER,calendar_sequence INTEGER,series_id INTEGER);
CREATE INDEX idx_events_village_starts ON events(village_id,starts_at);
CREATE INDEX idx_events_listing ON events(listing_id);
CREATE TABLE listings(id INTEGER PRIMARY KEY,village_id INTEGER,title TEXT,status TEXT,archived_at TEXT);
CREATE INDEX idx_listings_village_status ON listings(village_id,status);`);
  for (const listings of [8, 500]) {
    await db.exec('DELETE FROM listings');
    await db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<?)
      INSERT INTO listings SELECT i,1,'Group '||i,'published',NULL FROM n`).bind(listings).run();
    for (const events of [0, 12, 500]) {
      await db.exec('DELETE FROM events');
      if (events) await db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<?)
        INSERT INTO events(id,village_id,listing_id,starts_at) SELECT i,1,i%4+1,datetime('2026-12-01','+'||i||' hours') FROM n`).bind(events).run();
      const page = await calendarPage(env, 1, null, bounds[0], bounds.at(-1), bounds, 0, 10);
      assert.equal(page.counts.reduce((sum, row) => sum + row.count, 0), events);
      assert.equal(page.choices.length, events ? 4 : 0);
      const [organisers, , days] = reads;
      console.log({ listings, events, organisers, days });
      assert.ok(days <= events * 2 + 5, 'Day counts should scale with events in the month');
      assert.ok(organisers <= listings + 12, 'Organiser reads should not scale with event history');
    }
  }
} finally {
  await proxy?.dispose();
  rmSync(dir, { recursive: true, force: true });
}
