import { DatabaseSync, constants } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Only use trusted Village Hub exports. No Cloudflare access or on-disk restore.
export function verifyBackup(bytes) {
  const db = new DatabaseSync(':memory:');
  let stage = 'import';
  try {
    db.exec('PRAGMA foreign_keys=OFF; PRAGMA temp_store=MEMORY');
    db.setAuthorizer(action => action === constants.SQLITE_ATTACH
      ? constants.SQLITE_DENY : constants.SQLITE_OK);
    db.exec(bytes.toString('utf8'));
    if (db.isTransaction) throw Error();
    stage = 'integrity';
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error();
    stage = 'foreign keys';
    if (db.prepare('PRAGMA foreign_key_check').get()) throw Error();
    stage = 'core tables';
    for (const table of ['users', 'villages', 'listings', 'listing_owners', 'listing_claims', 'events']) {
      db.prepare('SELECT 1 FROM ' + table + ' LIMIT 1').get();
    }
    stage = 'Tideswell';
    if (!db.prepare("SELECT 1 FROM villages WHERE slug='tideswell'").get()) throw Error();
    stage = 'listing ownership';
    if (db.prepare(`SELECT 1 FROM listings l WHERE
      (l.owner_user_id IS NULL AND EXISTS (SELECT 1 FROM listing_owners WHERE listing_id=l.id))
      OR (l.owner_user_id IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM listing_owners WHERE listing_id=l.id AND user_id=l.owner_user_id)) LIMIT 1`).get()) throw Error();
    return createHash('sha256').update(bytes).digest('hex');
  } catch {
    throw Error('Backup check failed at ' + stage);
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw Error('Pass one trusted SQL export path');
  console.log('Restore verified. SHA-256', verifyBackup(readFileSync(process.argv[2])));
}
