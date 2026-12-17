import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { listingAction } from '../src/worker/routes/listings.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
db.exec(readFileSync('seed-production.sql', 'utf8'));
db.exec(`
  INSERT INTO users (id,email,is_site_owner) VALUES
    (1,'owner@example.org',1),(2,'claimant@example.org',0),(3,'other@example.org',0);
  INSERT INTO listings (id,village_id,title,status,contact_email)
    SELECT 1,id,'Example','published','private@example.org' FROM villages;
  INSERT INTO listing_claims (id,listing_id,user_id) VALUES (1,1,2),(2,1,3);
`);
const env = {
  DEPLOYMENT_ENV: 'production', BREVO_API_KEY: 'dummy', MAIL_FROM: 'sender@example.org',
  DB: {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return { bind: (...args) => ({
        first: () => stmt.get(...args),
        run: () => ({ meta: stmt.run(...args) }),
      }) };
    },
    batch: statements => statements.map(stmt => stmt.run()),
  },
};
const messages = [];
const original = globalThis.fetch;
const log = console.error;
const errors = [];
const review = async (id, decision, actor = 'owner@example.org') => {
  const form = new URLSearchParams({ claim_id: String(id), decision });
  const res = await listingAction(env, actor, form, 'tideswell', 1, 'review-claim');
  return new URL(res.headers.get('location'), 'https://example.org').searchParams;
};
try {
  globalThis.fetch = async (_, options) => {
    messages.push(JSON.parse(options.body));
    if (messages.length === 2) throw Error('private@example.org');
    return new Response(null, { status: 201 });
  };
  console.error = (...args) => errors.push(args);
  assert.ok((await review(1, 'approve', 'other@example.org')).has('err'));
  assert.ok((await review(99, 'approve')).has('err'));
  assert.equal(messages.length, 0);
  assert.ok((await review(1, 'reject')).has('ok'));
  assert.ok((await review(1, 'reject')).has('err'));
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].to, [{ email: 'claimant@example.org' }]);
  assert.match(messages[0].textContent, /declined/);
  assert.match((await review(2, 'approve')).get('ok'), /could not be confirmed/);
  assert.equal(db.prepare('SELECT owner_user_id FROM listings').get().owner_user_id, 3);
  assert.ok((await review(2, 'approve')).has('err'));
  assert.equal(messages.length, 2);
  assert.deepEqual(messages[1].to, [{ email: 'other@example.org' }]);
  assert.match(messages[1].textContent, /approved/);
  assert.doesNotMatch(JSON.stringify(messages), /private@|owner@/);
  assert.deepEqual(errors, [['mail_delivery_failed']]);
  db.exec(`INSERT INTO listing_claims (id,listing_id,user_id) VALUES (3,1,2);
    DELETE FROM listing_owners;
    UPDATE listings SET owner_user_id=NULL;`);
  env.DEPLOYMENT_ENV = 'uat';
  assert.ok((await review(3, 'reject')).has('ok'));
  assert.equal(messages.length, 2);
} finally {
  console.error = log;
  globalThis.fetch = original;
  db.close();
}
console.log('Claim notice recipients, stale requests, privacy, mail failures and UAT isolation passed.');
