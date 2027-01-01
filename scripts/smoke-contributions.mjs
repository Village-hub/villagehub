import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker/index.js';
import { createSession } from '../src/worker/lib/auth.js';
import { currentUkMonthKey } from '../src/worker/lib/dates.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  if (file.startsWith('0024')) db.exec(`
    INSERT INTO users (email,role_intent) VALUES ('a@example.org','resident'),('b@example.org','');
    INSERT INTO villages (slug,name) VALUES ('hill','Hill'),('vale','Vale');
    INSERT INTO village_members (user_id,village_id,role) VALUES (2,1,'owner');
    INSERT INTO listings (village_id,title,status) VALUES (1,'Cafe','published'),(1,'Hidden','pending');
    INSERT INTO events (village_id,title,starts_at) VALUES (2,'Picnic','2099-01-02 10:00:00');
    INSERT INTO posts (village_id,body,listing_id) VALUES (1,'Cafe news',1),(1,'Secret',2),(2,'Vale update',NULL);
  `);
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
const env = { SESSION_SECRET: 'contributions-test', DISPLAY_MAGIC_LINKS: '1', DB: {
  prepare(sql) {
    const statement = db.prepare(sql);
    return { bind: (...args) => ({
      first: () => statement.get(...args), all: () => ({ results: statement.all(...args) }),
      run: () => ({ meta: statement.run(...args) }),
      read: statement.columns().length > 0,
    }) };
  },
  batch: statements => statements.map(stmt => stmt.read ? stmt.all() : stmt.run()),
} };
const origin = 'https://village-hub.askewholdings.workers.dev';
const cookie = async (name, id) => 'vh_session=' + (await createSession(env, name + '@example.org', id)).value;
const a = await cookie('a', 1);
const b = await cookie('b', 2);
const request = (path, user, body, config=env) => worker.fetch(new Request(origin + path, {
  method: body ? 'POST' : 'GET', headers: { cookie: user, origin }, body,
}), config);
async function get(path, user = a) {
  const res = await request(path, user);
  assert.equal(res.status, 200, path);
  return res.text();
}
const path = '/manage?contributions=1';
const send = (route, values, who=a) => request(route, who, new URLSearchParams(values));
const stats = async (total, user=a) => {
  const response = await request(path, user);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const body = await response.text();
  assert.ok(body.includes('<h2>' + total + ' contribution' + (total === 1 ? '' : 's') + ' in total'), 'expected total ' + total);
  return body;
};
assert.match(await get(path, ''), /<h1>Sign in/);
assert.match(await stats(0), /0 of 3 earned/);
const namePath = '/api/manage/account/display-name';
await send(namePath, { display_name: 'Pat & Jo', user_id: '2' });
await send(namePath, { display_name: 'a@example.org' });
await send(namePath, { display_name: 'x'.repeat(41) });
await send(namePath, { display_name: 'Anonymous' }, '');
assert.match(await get('/manage'), /Signed in as <strong>Pat &amp; Jo/);
assert.match(await get('/v/hill'), /Signed in as <strong>Pat &amp; Jo/);
assert.doesNotMatch(await get('/manage', b), /Pat &amp; Jo/);
assert.doesNotMatch(await get('/v/hill',''), /Pat &amp; Jo/);
db.exec("INSERT INTO village_residents(user_id,village_id) VALUES(1,1)");
assert.match(await get('/v/hill/listings/1'), /appear publicly as <strong>Pat &amp; Jo/);
const review = { action: 'save', name: 'Pat', rating: '4', body: 'Friendly' };
const reviewPath = '/v/hill/listings/1/reviews';
await send(reviewPath,review);
await send(reviewPath,review);
await send(reviewPath,{ ...review, id:1, revision:1 });
await stats(1);
const edit = { ...review, id:1, revision:1, rating:5 };
await send(reviewPath,edit);
await send(reviewPath,edit);
const edited = await stats(2);
assert.match(edited, /Review updates<\/dt><dd>1/);
assert.match(edited, /Local reviewer<\/strong> - Earned/);
assert.match(edited, /1 of 3 earned/);
await send(reviewPath,{ action:'hide', id:1, revision:2 },b);
assert.match(await stats(0), /0 of 3 earned/);
await send(reviewPath,{ action:'restore', id:1, revision:3 },b);
await stats(2);
await send(namePath, { display_name: '' });
assert.doesNotMatch(await get('/manage'), /Pat &amp; Jo/);
assert.match(await get('/v/hill/listings/1'), /<h3>Pat &amp; Jo<\/h3>/);
await send(reviewPath,{ action:'remove', id:1, revision:4 });
await stats(0);
db.exec("UPDATE villages SET moderation_level='approve_all'");
const cafe = { title:'Tea & Toast', kind:'business', availability:'flexible', unclaimed:'yes' };
assert.equal((await send('/v/hill/submit',cafe)).status,200);
await send('/v/hill/submit',cafe);
await send('/v/hill/submit',{ title:'Walking club',kind:'group' });
await send('/v/hill/submit',{ title:'Anon', kind:'group' },'');
const pending = await stats(2);
assert.match(pending, /0 of 3 earned/);
assert.match(pending,/Awaiting approval \(2\)/);
assert.match(pending,/Tea &amp; Toast/);
assert.match(pending,/Clubs and community groups suggested<\/dt><dd>1/);
assert.doesNotMatch(pending,/Anon/);
assert.equal(db.prepare("SELECT owner_user_id FROM listings WHERE title='Tea & Toast'").get().owner_user_id,null);
assert.equal(db.prepare("SELECT count(*) n FROM listing_owners WHERE user_id=1").get().n,1);
db.exec("UPDATE listings SET owner_user_id=2,status='published' WHERE title='Tea & Toast'; INSERT INTO listing_owners(listing_id,user_id) VALUES(3,2)");
assert.match(await stats(0,b), /0 of 3 earned/);
const published = await stats(2);
assert.match(published, /Awaiting approval \(1\)/);
assert.match(published, /Business finder<\/strong> - Earned/);
assert.doesNotMatch(published, /Group finder<\/strong> - Earned/);
const challenge = '/api/manage/villages/hill/challenge';
const goal = { month: currentUkMonthKey(), kind: 'group', target: '2' };
const hill = '/v/hill';
assert.match(await get('/manage?section=village', b), /Monthly directory challenge - off/);
await send(challenge, goal, a);
await send(challenge, { ...goal, target: '0' }, b);
await send(challenge, { ...goal, month: '2020-01' }, b);
await send(challenge.replace('hill','vale'), goal, b);
assert.equal(db.prepare('SELECT count(*) n FROM villages WHERE challenge_json IS NOT NULL').get().n, 0);
await send(challenge, goal, b);
assert.match(await get('/manage?section=village', b), /Monthly directory challenge - active/);
const emptyChallenge = await get(hill, '');
assert.match(emptyChallenge, /id="village-feed"[^>]*>\s*<div class="village-challenge">/);
assert.match(emptyChallenge, /<progress aria-label="Clubs and groups added this month" value="0" max="2">/);
assert.equal(emptyChallenge.match(/class="village-challenge"/g).length, 1);
assert.ok(emptyChallenge.indexOf('class="village-challenge"') < emptyChallenge.indexOf('<h2>Village feed</h2>'));
assert.match(await get(hill), /\/v\/hill\/submit\?kind=group/);
db.exec("UPDATE listings SET status='published' WHERE title='Walking club'");
assert.match(await get(hill), /Thank you for helping with this challenge/);
for (const user of [b, '']) {
  const body = await get(hill,user);
  assert.match(body, /value="1" max="2"><\/progress>\s*<strong>1 of 2/);
  assert.doesNotMatch(body, /Thank you for helping with this challenge/);
}
db.exec(`SAVEPOINT goals;
  INSERT INTO listings(village_id,title,kind,status) VALUES
    (1,' WALKING CLUB ','group','published'),(2,'Another club','group','published');
  INSERT INTO listings(village_id,title,kind,status,created_at) VALUES
    (1,'Old club','group','published','2020-01-01 12:00:00');`);
assert.match(await get(hill), /1 of 2/);
db.exec("INSERT INTO listings(village_id,title,kind,status) VALUES(1,'Choir','group','published')");
assert.match(await get(hill), /2 of 2<\/strong>\s*<span>Goal reached!/);
db.exec("INSERT INTO listings(village_id,title,kind,status) VALUES(1,'Cyclists','group','published')");
assert.match(await get(hill), /value="2" max="2"><\/progress>\s*<strong>3 added \(goal 2\)/);
db.exec("DELETE FROM listings WHERE title='Cyclists'");
db.exec("UPDATE listings SET archived_at=datetime('now') WHERE title='Choir'");
assert.doesNotMatch(await get(hill), /Goal reached/);
db.exec("UPDATE villages SET challenge_json=json_set(challenge_json,'$.month','2020-01') WHERE id=1");
assert.doesNotMatch(await get(hill), /class="village-challenge"/);
db.exec('ROLLBACK TO goals; RELEASE goals');
assert.match(await stats(2), /Group finder<\/strong> - Earned/);
db.exec("SAVEPOINT milestones; INSERT INTO listing_reviews(listing_id,user_id,display_name,rating,body) VALUES(1,1,'Pat',4,'Friendly')");
const complete = await stats(3);
assert.match(complete, /3 of 3 earned/);
assert.match(complete, /Thank you for helping neighbours/);
assert.doesNotMatch(await get('/v/hill/listings/1', ''), /Local milestones|Local reviewer/);
db.exec('ROLLBACK TO milestones; RELEASE milestones');
db.exec("UPDATE listings SET status='rejected' WHERE title='Walking club'");
assert.match(await get(hill), /<strong>0 of 2<\/strong>/);
await send(challenge, { ...goal, kind:'off' }, b);
assert.doesNotMatch(await get(hill), /class="village-challenge"/);
await stats(1);
db.exec("UPDATE villages SET status='suspended' WHERE id=1");
assert.match(await stats(0), /0 of 3 earned/);
db.exec("UPDATE villages SET status='active'; UPDATE listings SET archived_at=CURRENT_TIMESTAMP WHERE id=3");
await stats(0);

// A public listing does not make its contributor public.
assert.doesNotMatch(await get(path), /Your published suggestions|Tea &amp; Toast/);
db.exec("SAVEPOINT pages; UPDATE listings SET archived_at=NULL WHERE id=3");
const liveSuggestions = await get(path);
assert.match(liveSuggestions, /\/v\/hill\/listings\/3">Tea &amp; Toast · Hill/);
assert.doesNotMatch(liveSuggestions, /Walking club/);
assert.doesNotMatch(await get(path,b), /Your published suggestions|Tea &amp; Toast/);
db.exec("UPDATE villages SET county='derbyshire',place='hill' WHERE id=1");
for (let i=1;i<=10;i++) {
  db.prepare("INSERT INTO listings(village_id,title,status,suggested_by,suggested_kind) VALUES(1,?,'published',1,'group')").run('Club '+i);
}
const newest = await get(path);
assert.doesNotMatch(newest, /Tea &amp; Toast/);
const olderId = newest.match(/publishedBefore=(\d+)#published-suggestions/)[1];
const older = await get(path + '&publishedBefore=' + olderId);
assert.match(older, /\/derbyshire\/hill\/listings\/3">Tea &amp; Toast · Hill/);
assert.doesNotMatch(older, /Club 1 · Hill/);
assert.match(older, /Latest published suggestions/);
db.exec("UPDATE villages SET status='suspended' WHERE id=1");
assert.doesNotMatch(await get(path), /Your published suggestions|Club 1 · Hill/);
db.exec('ROLLBACK TO pages; RELEASE pages');

// Public GitHub activity only. The fixture intercepts every outbound request.
const base = 'https://villagehub.uk';
const live = { ...env, DEPLOYMENT_ENV:'production', BREVO_API_KEY:'fixture', MAIL_FROM:'test@example.org',
  SITE_OWNER_EMAILS:'owner@example.org', GITHUB_OAUTH_CLIENT_ID:'demo', GITHUB_OAUTH_CLIENT_SECRET:'fixture' };
delete live.DISPLAY_MAGIC_LINKS;
const github = (url, user=a, action) => worker.fetch(new Request(base+url, {
  method:action ? 'POST':'GET', headers:{ origin:base, cookie:user }, body:action ? new URLSearchParams({ action }) : undefined,
}),live);
const start = async () => {
  db.exec("UPDATE contribution_github SET started_at=NULL");
  const html = await (await github(path,a,'link')).text();
  const link = html.match(/https:\/\/github.com\/login\/oauth\/authorize[^"]+/);
  assert.ok(link);
  const params = new URL(link[0].replaceAll('&amp;', '&')).searchParams;
  assert.equal(params.get('code_challenge_method'),'S256');
  assert.equal(params.get('scope'),'');
  return '/manage?github_callback=1&code=example&state='+params.get('state');
};
const originalFetch = globalThis.fetch;
let incomplete=false, calls=0, noActivity=false;
globalThis.fetch = async (address, options) => {
  calls++;
  const url = new URL(address);
  if (url.host==='github.com' && url.pathname==='/login/oauth/access_token') {
    assert.equal(options.body.get('code_verifier').length,43);
    return Response.json({ access_token:'temporary', scope:'' });
  }
  assert.equal(url.host,'api.github.com');
  if (url.pathname==='/user') return Response.json({ id:900, login:'demo-user' });
  const q=url.searchParams.get('q');
  assert.match(q,/^repo:Village-hub\/villagehub /);
  return Response.json({ total_count:noActivity?0:q.includes('is:issue')?2:q.includes('reviewed-by:')?3:1, incomplete_results:incomplete });
};
try {
  assert.match(await stats(0), /href="#github-counts">Unavailable/);
  // Keep the callback origin and both OAuth credentials valid to isolate display mode.
  const display = { ...env, VILLAGE_DOMAIN:new URL(origin).hostname, GITHUB_OAUTH_CLIENT_ID:'demo', GITHUB_OAUTH_CLIENT_SECRET:'fixture' };
  const control = { ...display };
  delete control.DISPLAY_MAGIC_LINKS;
  assert.match(await (await request(path, a, undefined, control)).text(), /value="link"/);
  const panel = await (await request(path, a, undefined, display)).text();
  assert.match(panel, /GitHub linking is currently unavailable/);
  assert.doesNotMatch(panel, /value="link"/);
  const attempt = await request(path, a, new URLSearchParams({ action:'link' }), display);
  assert.equal(attempt.headers.get('Location'), path + '&result=failed');
  assert.equal(db.prepare('SELECT count(*) n FROM contribution_github').get().n, 0);
  assert.match(await (await github(path)).text(), /href="#github-counts">Not linked/);
  const link=await start();
  assert.equal((await request(link, a, undefined, display)).headers.get('Location'), path + '&result=failed');
  assert.equal(calls, 0);
  assert.match((await github(link,b)).headers.get('Location'),/failed/);
  assert.equal(calls,0);
  assert.match((await github(link)).headers.get('Location'),/saved/);
  assert.match((await github(link)).headers.get('Location'),/failed/);
  assert.equal(calls,5);
  assert.match(await stats(6), /demo-user/);
  assert.match(await stats(6), /GitHub contributions<\/dt><dd>6<\/dd>/);
  assert.doesNotMatch(await stats(0,b),/demo-user/);
  assert.match((await github(await start())).headers.get('Location'),/saved/);
  await stats(6);
  incomplete=true;
  assert.match((await github(await start())).headers.get('Location'),/failed/);
  await stats(6);
  const outstanding=await start();
  await github(path,a,'unlink');
  assert.match((await github(outstanding)).headers.get('Location'),/failed/);
  await stats(0);
  incomplete=false;
  noActivity=true;
  await github(await start());
  assert.match(await stats(0), /GitHub contributions<\/dt><dd>0<\/dd>/);
  noActivity=false;
  await github(await start());
  await stats(6);
} finally { globalThis.fetch=originalFetch; }
db.exec('PRAGMA foreign_keys=OFF');
await send('/api/manage/account/delete',{ confirm_email:'a@example.org' });
assert.equal(db.prepare('SELECT count(*) n FROM contribution_github').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM listings WHERE suggested_by IS NOT NULL OR suggestion_key IS NOT NULL').get().n,0);
console.log('Private statistics, profile, suggestion credit, review updates, GitHub snapshots and erasure passed.');
