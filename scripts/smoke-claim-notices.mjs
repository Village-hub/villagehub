import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { listingAction, listingPage } from '../src/worker/routes/listings.js';
import { notifyReviewers, notifyListingDecision } from '../src/worker/lib/review-mail.js';
import { decideListing } from '../src/worker/lib/db.js';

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
        all: () => ({ results: stmt.all(...args) }),
        run: () => stmt.columns().length ? { results: stmt.all(...args) } : { meta: stmt.run(...args) },
      }) };
    },
    batch: statements => statements.map(stmt => stmt.run()),
  },
};
const duplicate = await listingAction(env, 'owner@example.org', new URLSearchParams({
  title: ' EXAMPLE ', kind: 'business', mode_0: 'arrange',
}), 'tideswell', null, 'create');
assert.match(await duplicate.text(), /Edit published listing #1/);
assert.equal(db.prepare('SELECT count(*) n FROM listings').get().n, 1);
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
  // Owner queue alerts are per village and per request type. No claimant details in the email.
  env.DEPLOYMENT_ENV = 'production';
  messages.length = 0;
  errors.length = 0;
  globalThis.fetch = async (_, options) => {
    messages.push(JSON.parse(options.body));
    return new Response(null, { status: 201 });
  };
  const village = db.prepare('SELECT id, slug FROM villages').get();
  await notifyReviewers(env, village, 'listing');
  assert.deepEqual(messages[0].to, [{ email: 'owner@example.org' }]);
  db.exec(`INSERT INTO village_members(village_id,user_id,role)
    SELECT id,2,'owner' FROM villages;
    INSERT INTO village_members(village_id,user_id,role)
    SELECT id,3,'editor' FROM villages;
    DELETE FROM listing_claims;`);
  const claim = () => listingAction(env, 'other@example.org', new URLSearchParams(), 'tideswell', 1, 'request-claim');
  await claim();
  await claim();
  await notifyReviewers(env, village, 'claim');
  assert.equal(messages.length, 2);
  assert.deepEqual(messages[1].to, [{ email: 'claimant@example.org' }]);
  assert.doesNotMatch(JSON.stringify(messages[1]), /other@|private@|owner@/);
  assert.match(messages[1].textContent, /manage\?listings=tideswell/);
  db.exec(`UPDATE listings SET status='pending';
    INSERT INTO listing_owners(listing_id,user_id) VALUES (1,3);`);
  assert.equal((await decideListing(env, village.id + 1, 1, true, true)).meta.changes, 0);
  assert.equal((await decideListing(env, village.id, 1, true, true)).meta.changes, 1);
  assert.equal((await decideListing(env, village.id, 1, false, false)).meta.changes, 0);
  assert.equal(db.prepare('SELECT featured FROM listings').get().featured, 1);
  assert.ok(await notifyListingDecision(env, village, 1, true));
  assert.deepEqual(messages[2].to, [{ email: 'other@example.org' }]);
  assert.match(messages[2].textContent, /approved/);
  env.DEPLOYMENT_ENV = 'uat';
  await notifyListingDecision(env, village, 1, false);
  assert.equal(messages.length, 3);
  env.DEPLOYMENT_ENV = 'production';
  db.exec("DELETE FROM rate_limits; INSERT INTO village_members(village_id,user_id,role) SELECT id,1,'owner' FROM villages;");
  messages.length = 0;
  globalThis.fetch = async (_, options) => {
    const message = JSON.parse(options.body);
    messages.push(message);
    if (message.to[0].email === 'owner@example.org') throw Error('sensitive');
    return new Response(null, { status: 201 });
  };
  await notifyReviewers(env, village, 'listing');
  assert.deepEqual(messages.map(m => m.to).sort((a,b) => a[0].email.localeCompare(b[0].email)), [
    [{ email: 'claimant@example.org' }], [{ email: 'owner@example.org' }],
  ]);
  assert.deepEqual(errors, [['mail_delivery_failed']]);
  // Two competing claims close in the same assignment. One failed email must
  // neither suppress the approval nor resend notices when the reviewer retries.
  db.exec(`
    DELETE FROM listing_claims;
    DELETE FROM listing_owners;
    UPDATE listings SET owner_user_id=NULL, status='published';
    INSERT INTO listing_claims(id,listing_id,user_id) VALUES (10,1,1),(11,1,2),(12,1,3);
  `);
  messages.length = 0;
  errors.length = 0;
  assert.match((await review(11, 'approve')).get('ok'), /could not be confirmed/);
  assert.equal(db.prepare('SELECT count(*) n FROM listing_claims').get().n, 0);
  assert.equal(db.prepare('SELECT owner_user_id FROM listings').get().owner_user_id, 2);
  assert.ok((await review(11, 'approve')).has('err'));
  assert.equal(messages.length, 3);
  const closed = messages.filter(m => m.subject.endsWith('closed'));
  assert.deepEqual(closed.map(m => m.to[0].email).sort(), ['other@example.org', 'owner@example.org']);
  for (const message of closed) {
    assert.equal(message.to.length, 1);
    assert.doesNotMatch(message.textContent, /example\.org|token=|private@/);
  }
  assert.equal(messages.filter(m => m.subject.endsWith('approved') &&
    m.to[0].email === 'claimant@example.org').length, 1);
  assert.deepEqual(errors, [['mail_delivery_failed']]);
  db.exec(`DELETE FROM village_members WHERE user_id=2;
    INSERT INTO listings(id,village_id,title,status,owner_user_id)
    SELECT 2,id,'Example','rejected',2 FROM villages;
    INSERT INTO listing_owners(listing_id,user_id) VALUES(2,2);
    INSERT INTO listings(id,village_id,title,status)
    SELECT 3,id,'Pending group','pending' FROM villages;`);
  const manage = async (edit, actor = 'owner@example.org') => {
    const query = new URLSearchParams({ listings: village.slug });
    if (edit) query.set('edit', edit);
    return (await listingPage(env, actor, query)).text();
  };
  const overview = await manage();
  const [active, history] = overview.split('<summary>Rejected and archived (1)</summary>');
  assert.ok(active.includes('edit=1') && !active.includes('edit=2'));
  assert.equal(active.match(/edit=3/g)?.length, 1);
  assert.ok(history.includes('edit=2'));
  const rejected = await manage(2);
  assert.ok(rejected.includes('Hidden from visitors') && rejected.includes('Edit published listing #1'));
  const ownerOnly = await manage(2, 'claimant@example.org');
  assert.ok(ownerOnly.includes('Hidden from visitors') && !ownerOnly.includes('Edit published listing'));
  db.exec("UPDATE listings SET archived_at=datetime('now') WHERE id=2");
  assert.ok((await manage(2)).includes('Edit published listing #1'));
  db.exec("INSERT INTO villages (slug,name,moderation_level) VALUES ('dale','Dale','approve_all'), ('wood','Wood','auto')");
  const actor = db.prepare('SELECT u.email FROM listings l JOIN users u ON u.id=l.owner_user_id WHERE l.id=1').get().email;
  const share = async (sender, fields) => {
    const res = await listingAction({ ...env, DISPLAY_MAGIC_LINKS: '1' }, sender, new URLSearchParams(fields), village.slug, 1, 'share');
    return res.headers.get('Location');
  };
  const dale = { destination: 'dale' };
  assert.match(await share('unrelated@example.org', dale), /err=/);
  assert.match(await share(actor, dale), /ok=/);
  assert.match(await share(actor, dale), /err=/);
  const copy = db.prepare("SELECT l.* FROM listings l JOIN villages v ON v.id=l.village_id WHERE v.slug='dale'").get();
  assert.equal(copy.status, 'pending');
  assert.ok(!copy.contact_email && copy.organisation_key);
  assert.equal(db.prepare('SELECT user_id FROM listing_owners WHERE listing_id=?').get(copy.id).user_id, copy.owner_user_id);
  db.exec("UPDATE listings SET title='Updated' WHERE id=1");
  assert.match(await share(actor, { ...dale, refresh: copy.id, confirm: 'yes' }), /ok=/);
  assert.equal(db.prepare('SELECT title FROM listings WHERE id=?').get(copy.id).title, 'Updated');
  assert.match(await share(actor, { destination: 'wood' }), /ok=/);
  assert.equal(db.prepare("SELECT l.status FROM listings l JOIN villages v ON l.village_id=v.id WHERE v.slug='wood'").get().status,'published');
  const linked = await listingPage(env, actor, new URLSearchParams({ listings: village.slug, share: 1 }));
  assert.match(await linked.text(), /Update in Dale/);
} finally {
  console.error = log;
  globalThis.fetch = original;
  db.close();
}
console.log('Claim notice recipients, stale requests, privacy, mail failures and UAT isolation passed.');
