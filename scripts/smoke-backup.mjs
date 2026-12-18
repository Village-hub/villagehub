import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { encryptSnapshot, recoverSnapshot, storeSnapshot } from './snapshot.mjs';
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

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const snapshot = encryptSnapshot(Buffer.from(fixture), pair.publicKey);
assert.equal(recoverSnapshot(snapshot, pair.privateKey).toString(), fixture);
assert.ok(!snapshot.includes('tideswell'));
const bad = JSON.parse(snapshot);
bad.tag = Buffer.alloc(16).toString('base64');
assert.throws(() => recoverSnapshot(JSON.stringify(bad), pair.privateKey));
const mock = (visibility, readback) => async (url, options) => {
  if (!url.includes('/contents/')) return Response.json({ id: 1501757592, private: visibility, default_branch: 'main' });
  if (options.method === 'PUT') {
    assert.deepEqual(Buffer.from(JSON.parse(options.body).content, 'base64'), snapshot);
    return Response.json({ commit: { sha: 'a'.repeat(40) } });
  }
  return new Response(readback);
};
await assert.rejects(storeSnapshot(snapshot, '', mock(true, snapshot)), /Missing/);
await assert.rejects(storeSnapshot(snapshot, 'test', mock(false, snapshot)), /Unsafe/);
await assert.rejects(storeSnapshot(snapshot, 'test', mock(true, 'corrupt')), /read-back/);
await storeSnapshot(snapshot, 'test', mock(true, snapshot));
