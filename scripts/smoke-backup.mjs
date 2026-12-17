import assert from 'node:assert/strict';
import { verifyBackup } from './verify-backup.mjs';

const fixture = `
  CREATE TABLE villages(slug TEXT);
  CREATE TABLE users(id INTEGER PRIMARY KEY);
  CREATE TABLE events(id INTEGER);
  CREATE TABLE listing_claims(id INTEGER);
  CREATE TABLE listings(id INTEGER PRIMARY KEY, owner_user_id INTEGER REFERENCES users(id));
  CREATE TABLE listing_owners(listing_id INTEGER REFERENCES listings(id), user_id INTEGER);
  INSERT INTO villages VALUES ('tideswell');
  INSERT INTO listings VALUES (1, NULL);
`;
assert.match(verifyBackup(fixture), /^[a-f0-9]{64}$/);
assert.throws(() => verifyBackup(''), /core tables/);
assert.throws(() => verifyBackup(fixture + 'BEGIN;'), /import/);
assert.throws(() => verifyBackup(fixture + 'DELETE FROM villages;'), /Tideswell/);
assert.throws(() => verifyBackup(fixture + 'INSERT INTO listing_owners VALUES(2,1);'), /foreign keys/);
assert.throws(() => verifyBackup(fixture + 'INSERT INTO listing_owners VALUES(1,1);'), /ownership/);
assert.throws(() => verifyBackup(fixture + 'INSERT INTO users VALUES(1); UPDATE listings SET owner_user_id=1;'), /ownership/);
assert.throws(() => verifyBackup("ATTACH ':memory:' AS other;"), /import/);
assert.throws(() => verifyBackup("private_data"), { message: 'Backup check failed at import' });
console.log('Restore validation and error redaction passed.');
