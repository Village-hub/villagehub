#!/usr/bin/env node
/**
 * Cloudflare exit dry-run (EXIT_PLAN.md): proves a D1 SQL export restores into
 * plain SQLite using only Node built-ins — zero Cloudflare-specific code.
 *
 * Usage: npm run db:export && npm run exit:dry-run [path/to/dump.sql]
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dumpPath = process.argv[2] ?? join(root, 'exports', 'local-dump.sql');

if (!existsSync(dumpPath)) {
  console.error(`✖ Dump not found: ${dumpPath}\n  Run "npm run db:export" first.`);
  process.exit(1);
}

let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  console.error('✖ node:sqlite requires Node >= 22.5 (Node 24 recommended). Found: ' + process.version);
  process.exit(1);
}

const sqlite = new DatabaseSync(':memory:');
try {
  sqlite.exec(readFileSync(dumpPath, 'utf8'));
} catch (err) {
  console.error(`✖ Failed to load dump into plain SQLite: ${err.message}`);
  process.exit(1);
}

// Verification queries — the same shape of SQL the Worker runs on any SQLite host.
const tables = sqlite
  .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
  .all();
console.log(`✔ Restored ${tables.length} table(s) into plain SQLite:`);
for (const t of tables) {
  const n = sqlite.prepare(`SELECT COUNT(*) AS c FROM "${t.name}"`).get().c;
  console.log(`   - ${t.name}: ${n} row(s)`);
}

// Sanity check: the seeded Tideswell village must survive the round-trip.
try {
  const v = sqlite.prepare(`SELECT slug, name FROM villages WHERE slug = 'tideswell'`).get();
  if (v) {
    console.log(`✔ Exit dry-run PASSED — "tideswell" restored and queryable (${v.name}).`);
  } else {
    console.warn('⚠ No tideswell village row found — did you run npm run db:seed?');
  }
} catch (err) {
  console.error(`✖ villages table missing or broken: ${err.message}`);
  process.exit(1);
} finally {
  sqlite.close();
}