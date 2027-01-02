import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker/index.js';
import { deliverDigest } from '../src/worker/lib/digest.js';
import { createSession } from '../src/worker/lib/auth.js';
import { discoveryWindow, parseUtc, toUtcString } from '../src/worker/lib/dates.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  if (file.startsWith('0020')) db.exec(`
    INSERT INTO users (email,role_intent) VALUES ('a@example.org','resident'),('b@example.org','');
    INSERT INTO villages (slug,name) VALUES ('hill','Hill'),('vale','Vale');
    INSERT INTO village_members (user_id,village_id,role) VALUES (2,1,'owner');
    INSERT INTO listings (village_id,title,status) VALUES (1,'Cafe','published'),(1,'Hidden','pending');
    INSERT INTO events (village_id,title,starts_at) VALUES (2,'Picnic','2099-01-02 10:00:00');
    INSERT INTO posts (village_id,body,listing_id) VALUES (1,'Cafe news',1),(1,'Secret',2),(2,'Vale update',NULL);
  `);
  if (file.startsWith('0033')) db.exec('INSERT INTO saved_events(user_id,event_id) VALUES(2,1)');
  if (file.startsWith('0034')) db.exec('INSERT INTO favourite_listings(user_id,listing_id) VALUES(2,1)');
  db.exec(readFileSync('migrations/' + file, 'utf8'));
  if (file.startsWith('0034')) {
    assert.equal(db.prepare('SELECT muted FROM favourite_listings WHERE user_id=2').get().muted, 0);
    db.exec('DELETE FROM favourite_listings WHERE user_id=2');
  }
  if (file.startsWith('0033')) {
    const plan = db.prepare('SELECT seen_plan FROM saved_events WHERE user_id=2').get();
    assert.equal(JSON.parse(plan.seen_plan)[0], '2099-01-02 10:00:00');
    db.exec('DELETE FROM saved_events WHERE user_id=2');
  }
}
const env = { SESSION_SECRET: 'residents-test', DISPLAY_MAGIC_LINKS: '1', DB: {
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
// Simulate quota failures before a read and after a successful session check.
const outages = [];
const originalError = console.error;
try {
  console.error = (...values) => outages.push(...values);
  for (const [path, write] of [['/', false], ['/manage?saved=1', false], ['/v/hill', false],
    ['/api/manage/residents/save/listing/1', true]]) {
    let failures = 0;
    const unavailable = { ...env, DB: { prepare(sql) {
      if (write && !sql.includes('INSERT INTO favourite_listings')) return env.DB.prepare(sql);
      failures++;
      throw Error(`D1_ERROR: Your account has exceeded D1's free tier daily row ${write ? 'write' : 'read'} limit. private@example.org`);
    } } };
    const response = await worker.fetch(new Request(origin + path, {
      headers: { cookie: a, origin }, method: write ? 'POST' : 'GET', body: write ? new URLSearchParams({ from:'saved' }) : undefined,
    }), unavailable);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Location'), null);
    assert.equal(response.headers.get('Set-Cookie'), null);
    const message = await response.text();
    assert.match(message, write ? /could not confirm your changes/ : /could not load this page/);
    assert.doesNotMatch(message, /private@example.org|D1_ERROR|Saved privately|<h1>Sign in/);
    const health = await worker.fetch(new Request(origin + '/api/health'), unavailable);
    assert.equal(health.status, 200);
    assert.equal(failures, 1, 'No retries or database calls from health');
  }
} finally {
  console.error = originalError;
}
assert.deepEqual(outages, Array(4).fill('database_error'));
assert.equal(db.prepare('SELECT count(*) n FROM favourite_listings').get().n, 0);
const request = (path, user, body) => worker.fetch(new Request(origin + path, {
  method: body ? 'POST' : 'GET', headers: { cookie: user, origin }, body,
}), env);
async function get(path, user = a) {
  const res = await request(path, user);
  assert.equal(res.status, 200, path);
  return res.text();
}
async function change(path, user = a, fields = {}) {
  const res = await request('/api/manage/residents/' + path, user, new URLSearchParams({ user_id: '2', ...fields }));
  assert.equal(res.status, 302, path);
  return res.headers.get('Location');
}
db.exec(`SAVEPOINT volunteering;
  INSERT INTO listings(id,village_id,title,kind,status,owner_user_id) VALUES
    (10,1,'Hill friends','group','published',1),(11,2,'Vale friends','group','published',1),
    (12,1,'Pending club','group','pending',1);
  UPDATE listings SET owner_user_id=1 WHERE id=1;
  INSERT INTO listing_owners(listing_id,user_id) VALUES (1,1),(10,1),(11,1),(12,1);`);
const centre = await get('/help', '');
for (const topic of ['saved','saved-searches','favourite-updates','volunteering']) {
  assert.ok(centre.includes('href="#' + topic + '"'));
  assert.ok(centre.includes('id="' + topic + '"'));
}
assert.match(centre, /href="\/manage\?weekend=1"/);
assert.match(centre, /href="\/manage\?saved=1#searches"/);
assert.match(centre, /href="\/manage\?saved=1#favourites"/);
const privacy = await get('/privacy', '');
assert.match(centre, /href="\/privacy#saved-data"/);
assert.match(centre, /Report this request by email/);
assert.match(centre, /Withdraw request/);
assert.match(privacy, /id="saved-data"/);
assert.match(privacy, /other searches, favourites and saved events unchanged/);
assert.match(privacy, /Saved searches are private/);
assert.match(privacy, /Recently viewed is off by default.*five listing or event numbers per village.*Signing out in this tab/);
assert.match(privacy, /An expired record can remain/);
const help = '/v/hill/volunteer';
const offer = { action:'publish',listing_id:'10',task:'Sort <books>',commitment:'Two hours',
  date:new Date(Date.now()+86400000).toISOString().slice(0,10),contact:'https://example.org/volunteer' };
const volunteer = (changes = {}, user = a, route = help) => request(route,user,new URLSearchParams({ ...offer,...changes }));
const reference = () => db.prepare('SELECT reference FROM volunteer_requests').get()?.reference;
assert.match(await get('/v/hill',''), /href="\/v\/hill\/volunteer">Ways to help/);
assert.match(await get(help), /Ask for volunteers/);
assert.doesNotMatch(await get(help,b), /Ask for volunteers/);
assert.equal((await volunteer({},'')).status,403);
await volunteer({},b);
for (const invalid of [{listing_id:'1'},{listing_id:'11'},{listing_id:'12'},{date:'2020-01-01'},
  {date:'2099-01-01'},{commitment:' '},{contact:'javascript:alert(1)'},{contact:'https://user:pass@example.org'}]) {
  await volunteer(invalid);
}
assert.equal(reference(),undefined);
assert.equal((await volunteer()).headers.get('Location'),help+'#group-10');
const firstRequest = reference();
assert.ok(firstRequest);
const publicHelp = await get(help,'');
assert.match(publicHelp,/Sort &lt;books&gt;/);
assert.match(publicHelp,/Two hours/);
assert.match(publicHelp,/mailto:contact@villagehub.uk\?subject=/);
assert.ok(publicHelp.includes(firstRequest));
assert.match(publicHelp,/volunteer%23group-10/);
assert.doesNotMatch(publicHelp,/Withdraw request|a@example.org/);
assert.doesNotMatch(await get('/v/vale/volunteer',''),/Sort &lt;books/);
await volunteer({task:'Repeat'});
db.exec('DELETE FROM listing_owners WHERE listing_id=10');
await volunteer({action:'withdraw',reference:firstRequest});
assert.equal(reference(),firstRequest);
db.exec('INSERT INTO listing_owners(listing_id,user_id) VALUES(10,1)');
await volunteer({action:'withdraw',reference:firstRequest},a,'/v/vale/volunteer');
assert.equal(reference(),firstRequest);
db.exec("UPDATE listings SET archived_at=datetime('now') WHERE id=10");
assert.doesNotMatch(await get(help,''),/Sort &lt;books/);
db.exec("UPDATE listings SET archived_at=NULL WHERE id=10; UPDATE volunteer_requests SET help_date='2020-01-01'");
assert.doesNotMatch(await get(help,''),/Sort &lt;books/);
await volunteer();
const replacement = reference();
assert.ok(replacement);
assert.notEqual(replacement,firstRequest);
await volunteer({action:'withdraw',reference:firstRequest});
assert.equal(reference(),replacement);
await volunteer({action:'withdraw',reference:replacement},b);
assert.equal(reference(),undefined);
await volunteer();
await volunteer({action:'withdraw',reference:reference()});
assert.equal(reference(),undefined);
db.exec('ROLLBACK TO volunteering; RELEASE volunteering');
assert.match(await get('/', a), /Every village deserves/);
assert.match(await get('/v/hill', ''), /Sign in to join/);
const joinPage = await get('/v/hill');
assert.doesNotMatch(await get('/v/hill', ''), /Resident shortcuts|My weekend|Saved items|Manage my villages/);
assert.match(joinPage, /aria-label="Resident shortcuts"/);
for (const [query, heading] of [['weekend=1','My weekend'], ['saved=1','Saved items'], ['residents=1#residents','Manage my villages']]) {
  const href = '/v/hill/manage?' + query;
  assert.ok(joinPage.includes(`href="${href}">${heading}</a>`));
  const response = await request(href, a);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
}
assert.match(joinPage, /Joining gives no management access/);
assert.match(joinPage, /Join village<\/button>\s*<\/form>\s*<details class="village-share">/);
assert.equal(joinPage.split('data-share="village"').length, 2);
await change('join/hill', '');
assert.match(await get('/v/hill'), /0 residents joined/);
const joinToReview = await request('/v/hill/api/manage/residents/join/hill', a, new URLSearchParams({ review: '1' }));
assert.equal(joinToReview.headers.get('location'), '/v/hill/listings/1#reviews');
assert.match(await get('/'), /<img class="hero-art" src="\/img\/hero-village\.webp"/);
await change('join/hill');
assert.equal((await get('/v/hill')).match(/Manage my villages/g).length, 1);
assert.match(await get('/v/hill', ''), /1 resident joined/);
const myVillages = '/manage?residents=1';
assert.match(await get(myVillages), /\/v\/hill\/\?kind=group#directory">Explore groups in Hill/);
assert.doesNotMatch(await get(myVillages, b), /Village tip/);
const dismissed = await request('/api/manage/residents/hide-tip', a, new URLSearchParams());
assert.equal(dismissed.headers.get('location'), '/manage?residents=1#residents');
const preference = dismissed.headers.get('set-cookie');
assert.match(preference, /vh_hide_tip=1; Path=\/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure/);
assert.doesNotMatch(preference, /Domain=/i);
assert.doesNotMatch(await get(myVillages, a + '; vh_hide_tip=1'), /Village tip/);
db.exec('SAVEPOINT digests');
await change('home/hill');
await change('subscribe/hill', b);
assert.equal(db.prepare('SELECT count(*) n FROM digest_choices').get().n, 0);
const preview = await get('/manage?digest=hill');
assert.match(preview, /Subscribe to weekly email/);
assert.match(preview, /Test mode. No emails are sent/);
assert.match(preview, /Cafe news/);
await change('subscribe/hill');
assert.match(await get('/manage?residents=1'), /Stop weekly emails/);
const digest = await get('/manage?digest=hill');
assert.match(digest, /Cafe news/);
assert.doesNotMatch(digest, /Secret|Vale update/);
assert.doesNotMatch(await get('/manage?digest=hill', b), /Cafe news/);
const monday = Date.parse('2027-01-04T08:00:00Z');
const sent = [];
const capture = (_, message) => sent.push(message);
const live = { ...env, DEPLOYMENT_ENV:'production', WEEKLY_DIGESTS:'1', BREVO_API_KEY:'fixture' };
await deliverDigest(live, monday, capture);
delete live.DISPLAY_MAGIC_LINKS;
await deliverDigest({ ...live, DEPLOYMENT_ENV: 'uat' }, monday, capture);
await deliverDigest({ ...live, WEEKLY_DIGESTS: '0' }, monday, capture);
assert.equal(sent.length, 0);
await deliverDigest(live, monday, capture);
await deliverDigest(live, monday, capture);
assert.equal(sent.length, 1);
assert.equal(sent[0].to, 'a@example.org');
assert.doesNotMatch(sent[0].text, /Secret|Vale update/);
await change('unsubscribe/hill');
assert.equal(db.prepare('SELECT count(*) n FROM digest_choices').get().n, 0);
await change('subscribe/hill');
const leavePanel = await get('/manage?residents=1');
assert.match(leavePanel, /Your home village choice will be cleared/);
assert.match(leavePanel, /Weekly emails will stop. Rejoining will not restart them/);
assert.match(leavePanel, /name="confirm" value="hill">Leave Hill/);
await change('leave/hill');
await change('leave/hill', a, { confirm:'vale' });
assert.equal(db.prepare('SELECT count(*) n FROM digest_choices').get().n, 1);
assert.equal(await change('leave/hill', a, { confirm:'hill', from:'dashboard' }), '/manage?residents=1#residents');
await change('join/hill');
assert.doesNotMatch(await get('/manage?residents=1'), /Your home village choice will be cleared|Weekly emails will stop/);
assert.equal(db.prepare('SELECT count(*) n FROM digest_choices').get().n, 0);
for (let i=3; i<=13; i++) {
  db.prepare('INSERT INTO users(id,email) VALUES(?,?)').run(i, 'test'+i+'@example.org');
  db.prepare('INSERT INTO village_residents(user_id,village_id) VALUES(?,1)').run(i);
  await change('subscribe/hill', await cookie('test'+i,i));
}
assert.equal(db.prepare('SELECT count(*) n FROM digest_choices').get().n, 10);
db.exec('ROLLBACK TO digests; RELEASE digests');
assert.doesNotMatch(await get('/v/hill', ''), /a@example.org/);
assert.doesNotMatch(await get('/v/hill'), /Post to feed|Manage events/);
const denied = await request('/v/hill/post', a, new URLSearchParams({ body: 'Resident post' }));
assert.match(await denied.text(), /Only Village Owners and listing owners/);
assert.equal(db.prepare('SELECT count(*) n FROM village_members WHERE user_id=1').get().n, 0);
assert.doesNotMatch(await get('/', b), /Cafe news/);
await change('home/hill');
await change('home/vale');
assert.match(await get('/'), /Hill · Home/);
await change('join/vale');
await change('home/vale');
const home = await get('/');
assert.match(home, /Vale · Home/);
assert.doesNotMatch(home, /Hill · Home|Secret/);
assert.match(home, /href="\/v\/hill\/posts\/1">Cafe news/);
assert.match(home, /href="\/v\/vale\/events\/1">Picnic/);
assert.match(home, /href="\/manage\?weekend=1">My weekend/);
db.exec('SAVEPOINT weekend');
const weekend = '/manage?weekend=1';
assert.match(await get(weekend), /No events listed this weekend/);
const [saturday, weekendEnd] = discoveryWindow('weekend');
const [sunday] = discoveryWindow('tomorrow', parseUtc(saturday));
const hour = n => toUtcString(parseUtc(saturday) + n * 3600000);
const addEvent = db.prepare('INSERT INTO events(id,village_id,title,starts_at,ends_at) VALUES(?,?,?,?,?)');
addEvent.run(21,1,'Market & crafts',hour(9),hour(11));
addEvent.run(22,2,'Choir',hour(10),hour(11));
addEvent.run(23,2,'Tea',hour(11),null);
addEvent.run(24,1,'Sunday walk',sunday,null);
addEvent.run(25,1,'Monday walk',weekendEnd,null);
addEvent.run(26,1,'Private draft',hour(10),null);
addEvent.run(27,1,'Games',hour(10),null);
db.exec('UPDATE events SET listing_id=2 WHERE id=26; UPDATE events SET cancelled=1 WHERE id=27');
for (const id of [21,22,23,27]) await change('save/event/' + id);
const agenda = await get(weekend);
assert.match(agenda, /4 events scheduled · 1 cancelled/);
assert.doesNotMatch(agenda, /Show the whole weekend/);
assert.match((await request(weekend,a)).headers.get('cache-control'), /no-store/);
assert.match(agenda, /Market &amp; crafts[\s\S]*Choir[\s\S]*Tea[\s\S]*Sunday walk/);
assert.match(agenda, /Cancelled: <a [^>]+>Games<\/a>/);
assert.doesNotMatch(agenda, /Monday walk|Private draft/);
assert.equal(agenda.match(/Overlaps another saved event/g)?.length, 2);
assert.match(agenda, /data-share href="\/v\/hill\/events\/21"/);
assert.doesNotMatch(agenda, /data-share href="[^"]*manage/);
const filteredWeekend = await get(weekend+'&day=saturday&village=hill');
assert.match(filteredWeekend, /1 event scheduled · 1 cancelled <a href="\/manage\?weekend=1">Show the whole weekend/);
assert.match(await get(weekend+'&day=sunday&village=vale'), /No events match this selection\. <a href="\/manage\?weekend=1">/);
assert.match(filteredWeekend, /Overlaps another saved event/);
assert.doesNotMatch(filteredWeekend, /Sunday walk|Choir/);
assert.doesNotMatch(await get(weekend+'&day=sunday'), /Market &amp; crafts/);
assert.doesNotMatch(await get(weekend,b), /Market &amp; crafts|Choir/);
assert.match(await get(weekend,''), /request-link\?weekend=1/);
assert.match(await get(weekend+'&download=1',''), /<h1>Sign in/);
const download = await request(weekend+'&download=1',a);
assert.match(download.headers.get('cache-control'), /no-store/);
assert.match(download.headers.get('content-type'), /text\/calendar/);
const calendar = await download.text();
assert.equal(calendar.match(/BEGIN:VEVENT/g)?.length,3);
assert.match(calendar, /UID:event-21@villagehub.uk/);
assert.doesNotMatch(calendar, /Sunday walk|Games|Private draft|example.org/);
db.exec("UPDATE villages SET status='suspended' WHERE id=2");
assert.doesNotMatch(await get(weekend), /Choir|Overlaps another saved event/);
db.exec('ROLLBACK TO weekend; RELEASE weekend');
assert.match(await get('/v/hill/listings/1'), /Add to favourites/);
assert.match(await get('/v/vale/events/1'), /Save event/);
await change('save/listing/1');
await change('save/listing/1');
await change('save/listing/2');
assert.match(await get('/v/vale/events/1'), /does not add this to your calendar/);
await change('save/event/1');
db.exec('SAVEPOINT plan_changes');
assert.doesNotMatch(await get('/'), /Changes to saved events/);
db.exec(`UPDATE events SET starts_at='2099-01-02 11:00:00',location='Hall & Park' WHERE id=1`);
await change('save/event/1');
const moved = await get('/');
assert.match(moved, /Changes to saved events[\s\S]*11:00[\s\S]*Hall &amp; Park[\s\S]*Previously: [^<]+10:00/);
assert.doesNotMatch(await get('/', b), /Changes to saved events/);
const dismiss = (html, user=a) => request('/api/manage/residents/acknowledge/1',user,new URLSearchParams({
  plan: html.match(/name="plan" value="([^"]+)"/)[1].replaceAll('&quot;','"').replaceAll('&amp;','&'),
}));
await dismiss(moved,b);
assert.match(await get('/'), /Changes to saved events/);
db.exec('UPDATE events SET cancelled=1,calendar_sequence=1 WHERE id=1');
await dismiss(moved);
const cancelled = await get('/');
assert.match(cancelled, /<strong>Cancelled<\/strong>/);
assert.match(cancelled, /Cancelled: Picnic/);
await dismiss(cancelled);
assert.doesNotMatch(await get('/'), /Changes to saved events/);
assert.match(await get('/manage?saved=1'), /Cancelled: Picnic/);
db.exec('UPDATE events SET cancelled=0,calendar_sequence=2 WHERE id=1');
assert.match(await get('/'), /<strong>Back on<\/strong>/);
db.exec("UPDATE villages SET status='suspended' WHERE id=2");
assert.doesNotMatch(await get('/'), /Changes to saved events|Hall &amp; Park/);
db.exec("UPDATE villages SET status='active' WHERE id=2; UPDATE events SET listing_id=2 WHERE id=1");
assert.doesNotMatch(await get('/'), /Changes to saved events|Hall &amp; Park/);
db.exec('ROLLBACK TO plan_changes; RELEASE plan_changes');
assert.match(await get('/v/vale/events/1'), /role="status">Saved privately/);
assert.equal(db.prepare('SELECT count(*) n FROM favourite_listings').get().n, 1);
assert.match(home, /href="\/manage\?saved=1">Saved items/);
const saved = await request('/manage?saved=1', a);
assert.equal(saved.headers.get('cache-control'), 'no-store');
const savedHtml = await saved.text();
for (const [html, target] of [[home, 'top'], [await get('/v/hill'), 'main'], [savedHtml, 'main']]) {
  assert.ok(html.includes(`class="skip-link" href="#${target}"`));
  assert.ok(html.includes(`<main id="${target}" tabindex="-1">`));
}
assert.doesNotMatch(await get(myVillages), /Village tip/);
assert.match(savedHtml, /Cafe · Hill/);
db.exec(`SAVEPOINT updates;
  INSERT INTO events(village_id,listing_id,title,starts_at,cancelled) VALUES
    (1,1,'Cafe lunch',datetime('now','+1 day'),0),(1,1,'Cancelled lunch',datetime('now','+1 day'),1);
  UPDATE listings SET profile_json=json_object('exceptions',json_array(
    json_object('from',date('now'), 'until',date('now','+2 days'),'start',''))) WHERE id=1;`);
const favourites = () => get('/manage?saved=1');
const updates = await favourites();
assert.match(updates, /posts\/1">Cafe news/);
assert.match(updates, /events\/\d+">Cafe lunch/);
assert.match(updates, /listings\/1">Closed/);
assert.doesNotMatch(updates, /Cancelled lunch|Vale update|Secret/);
await change('save/listing/1', b);
assert.equal(await change('mute/1'), '/manage?saved=1#saved-listing-1');
await change('save/listing/1');
const muted = await favourites();
assert.match(muted, /Unmute updates/);
assert.match(muted, /class="update-choice">Updates muted/);
assert.match(muted, /Cafe · Hill/);
assert.doesNotMatch(muted, /Cafe news|Cafe lunch|>Closed/);
assert.match(await get('/manage?saved=1', b), /Cafe news/);
assert.equal(await change('unmute/1'), '/manage?saved=1#saved-listing-1');
assert.match(await favourites(), /class="update-choice">Updates on/);
assert.match(await favourites(), /Cafe news/);
db.exec("UPDATE listings SET archived_at=datetime('now') WHERE id=1");
assert.doesNotMatch(await favourites(), /Cafe news|Cafe lunch|>Closed/);
db.exec("UPDATE listings SET archived_at=NULL WHERE id=1; UPDATE villages SET status='suspended' WHERE id=1");
assert.doesNotMatch(await favourites(), /Cafe news|Cafe lunch|>Closed/);
db.exec('ROLLBACK TO updates; RELEASE updates');
const search = (path, user = a, data = '') => request('/api/manage/residents/search/' + path, user, new URLSearchParams(data));
const emptySaved = await get('/manage?saved=1', b);
assert.match(emptySaved, /href="#searches">Searches \(0\)/);
assert.match(emptySaved, /No saved searches yet/);
assert.match(emptySaved, /Save a directory search/);
const criteria = 'village=1&village=2&facility=dogs&facility=parking';
assert.match(await get('/v/hill/?facility=dogs'), /village=1&amp;facility=dogs">Save this search/);
assert.match(await get('/manage?saved=1&create=1&village=1&facility=dogs'), /value="dogs" checked/);
const missingVillage = await search('save', a, 'q=Tea%20%26%20cake&facility=dogs&kind=business');
assert.equal(missingVillage.headers.get('Cache-Control'), 'no-store');
const correction = await missingVillage.text();
assert.match(correction, /role="alert" tabindex="-1" autofocus/);
assert.match(correction, /href="#search-villages"/);
assert.match(correction, /id="search-villages" tabindex="-1" aria-describedby="village-error" aria-invalid="true"/);
assert.match(correction, /id="village-error">Choose at least one village/);
assert.match(correction, /value="Tea &amp; cake"/);
assert.match(correction, /value="dogs" checked/);
assert.match(correction, /value="business" selected/);
const unavailable = await (await search('save', a, 'village=1&village=99')).text();
assert.match(unavailable, /A village is unavailable/);
assert.match(unavailable, /value="1" checked/);
assert.doesNotMatch(unavailable, /value="99"/);
const tooMany = await search('save', a, 'village=1&village=2&village=3&village=4&village=5&village=6');
assert.match(await tooMany.text(), /Uncheck the extra villages/);
assert.equal(db.prepare('SELECT count(*) n FROM saved_searches').get().n, 0);
const resultPath = '/manage?saved=1&results=1';
assert.equal((await search('save', a, criteria)).headers.get('Location'), resultPath);
assert.match(await get(resultPath), /No matches/);
assert.match(await get(resultPath, b), /Search unavailable/);
const duplicate = await (await search('save', a, criteria)).text();
assert.match(duplicate, /already saved/);
assert.match(duplicate, /href="\/manage\?saved=1#searches">Review your saved searches/);
assert.doesNotMatch(duplicate, /aria-invalid="true"/);
db.exec('SAVEPOINT search_limit');
for (let n = 1; n <= 9; n++) {
  assert.equal((await search('save', a, 'village=1&q=trial' + n)).status, 302);
}
const full = await (await search('save', a, 'village=1&q=another')).text();
assert.match(full, /You have 10 saved searches/);
assert.match(full, /value="another"/);
assert.doesNotMatch(full, /already saved/);
const fullCopy = await (await search('copy/1', a, 'village=1&q=another')).text();
assert.match(fullCopy, /You have 10 saved searches/);
assert.match(fullCopy, /action="\/api\/manage\/residents\/search\/preview\/1"/);
assert.match(await (await search('save', a, criteria)).text(), /already saved/);
assert.equal(db.prepare('SELECT count(*) n FROM saved_searches').get().n, 10);
db.exec('ROLLBACK TO search_limit; RELEASE search_limit');
const savedSearchPage = await get('/manage?saved=1');
assert.match(savedSearchPage, /href="#searches">Searches \(1\)/);
assert.match(savedSearchPage, /id="searches" tabindex="-1"/);
async function removeSaved(type) {
  const response = await request('/api/manage/residents/remove/' + type + '/1', a, new URLSearchParams({ from:'saved' }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Location'), null);
  const html = await response.text();
  assert.match(html, /id="removed" tabindex="-1" autofocus>Removed from/);
  assert.match(html, /action="\/api\/manage\/residents\/undo"/);
  assert.match(html, /Undo removal/);
  const receipt = html.match(/name="receipt" value="([^"]+)"/)?.[1];
  assert.ok(receipt);
  return receipt;
}
db.exec('SAVEPOINT searches_only');
await change('remove/listing/1');
const priorPlan = db.prepare('SELECT seen_plan FROM saved_events WHERE user_id=1').get().seen_plan;
const eventUndo = await removeSaved('event');
assert.equal(await change('remove/event/1', a, { from:'saved' }), '/manage?saved=1#saved-events');
const searchesOnly = await get('/manage?saved=1');
assert.doesNotMatch(searchesOnly, /name="receipt"/);
assert.match(searchesOnly, /href="#favourites">Favourites \(0\)/);
assert.match(searchesOnly, /href="#saved-events">Events \(0\)/);
assert.match(searchesOnly, /href="#searches">Searches \(1\)/);
assert.match(searchesOnly, /No favourites yet/);
assert.match(searchesOnly, /No saved events yet/);
assert.doesNotMatch(searchesOnly, /No saved items yet|No saved searches yet/);
db.exec("UPDATE villages SET status='suspended' WHERE id=2");
assert.equal(await change('undo', a, { receipt:eventUndo }), '/manage?saved=1#undo-unavailable');
db.exec("UPDATE villages SET status='active' WHERE id=2; UPDATE events SET location='New hall' WHERE id=1");
assert.equal(await change('undo', a, { receipt:eventUndo }), '/manage?saved=1#saved-event-1');
assert.equal(db.prepare('SELECT seen_plan FROM saved_events WHERE user_id=1').get().seen_plan, priorPlan);
assert.equal(await change('undo', a, { receipt:eventUndo }), '/manage?saved=1#undo-unavailable');
db.exec('ROLLBACK TO searches_only; RELEASE searches_only');
assert.match(savedSearchPage, /On-site parking · Dog friendly/);
assert.match(savedSearchPage, /<details>\s*<summary>Delete.*On-site parking · Dog friendly/);
assert.match(savedSearchPage, /action="\/api\/manage\/residents\/search\/delete\/1">\s*<button name="confirm" value="delete">Delete search/);
assert.doesNotMatch(await get('/manage?saved=1', b), /Dog friendly/);
assert.equal((await search('open/1', b)).status, 302);
assert.equal((await search('delete/1', b, 'confirm=delete')).headers.get('Location'), '/manage?saved=1#searches');
assert.equal((await search('delete/1')).headers.get('Location'), '/manage?saved=1#searches');
assert.match(await get('/manage?saved=1'), /On-site parking · Dog friendly/);
assert.match(await get(resultPath), /action="\/api\/manage\/residents\/search\/refine\/1"><button>Refine this search/);
const originalSearch = () => db.prepare('SELECT filters,seen,previous_seen FROM saved_searches WHERE id=1').get();
const beforeRefine = originalSearch();
for (const action of ['refine', 'edit', 'preview', 'copy']) {
  assert.equal((await search(action + '/1', b, 'village=1')).headers.get('Location'), '/manage?saved=1#searches');
}
const refine = await (await search('refine/1')).text();
assert.match(refine, /value="dogs" checked/);
assert.match(refine, /value="parking" checked/);
assert.match(refine, /value="2" checked/);
assert.match(refine, /action="\/api\/manage\/residents\/search\/preview\/1"/);
assert.match(refine, /href="\/manage\?saved=1&amp;results=1">Cancel/);
const draft = 'village=1&q=Tea%20%26%20%22cake%22&facility=dogs&kind=group&open=1';
const emptyPreview = await search('preview/1', a, draft);
assert.equal(emptyPreview.headers.get('Cache-Control'), 'no-store');
const previewHtml = await emptyPreview.text();
assert.match(previewHtml, /No matches right now/);
assert.match(previewHtml, /name="q" value="Tea &amp; &quot;cake&quot;"/);
assert.doesNotMatch(previewHtml, /name="open"|href="[^"]*Tea/);
const edit = await (await search('edit/1', a, draft)).text();
assert.match(edit, /value="group" selected/);
assert.match(edit, /value="dogs" checked/);
assert.doesNotMatch(edit, /value="parking" checked/);
db.exec(`SAVEPOINT five_villages;
  INSERT INTO villages(id,slug,name) VALUES (103,'north','North'),(104,'east','East'),(105,'west','West');`);
const five = await (await search('preview/1', a, 'village=1&village=2&village=103&village=104&village=105')).text();
assert.match(five, /East, Hill, North, Vale, West/);
assert.equal(five.match(/name="village"/g).length, 5);
db.exec('ROLLBACK TO five_villages; RELEASE five_villages');
assert.deepEqual(originalSearch(), beforeRefine);
assert.equal(db.prepare('SELECT count(*) n FROM saved_searches').get().n, 1);
db.exec(`SAVEPOINT search_data;
  INSERT INTO listings(village_id,title,status) VALUES(2,'Vale <Cafe>','published');
  UPDATE listings SET profile_json='{"features":["dogs","parking"]}';`);
const revised = 'village=1&village=2&facility=dogs';
const matchPreview = await (await search('preview/1', a, revised)).text();
assert.match(matchPreview, /Preview matches \(2\)/);
assert.match(matchPreview, /Vale &lt;Cafe&gt;/);
assert.doesNotMatch(matchPreview, /Hidden/);
assert.match(matchPreview, /formaction="\/api\/manage\/residents\/search\/copy\/1">Save as a new search/);
db.exec("UPDATE villages SET status='suspended' WHERE id=2");
const missing = await (await search('refine/1')).text();
assert.match(missing, /Some villages are unavailable/);
assert.doesNotMatch(missing, /Vale/);
assert.match(await (await search('copy/1', a, revised)).text(), /A village is unavailable/);
assert.equal(db.prepare('SELECT count(*) n FROM saved_searches').get().n, 1);
db.exec("UPDATE villages SET status='active' WHERE id=2; UPDATE listings SET archived_at=datetime('now') WHERE id=1");
const copy = (await search('copy/1', a, revised)).headers.get('Location');
assert.match(copy, /^\/manage\?saved=1&results=\d+$/);
assert.notEqual(copy, resultPath);
assert.equal(JSON.parse(db.prepare('SELECT seen FROM saved_searches WHERE id<>1').get().seen).length, 1);
assert.match(await (await search('copy/1', a, revised)).text(), /already saved/);
assert.equal(db.prepare('SELECT count(*) n FROM saved_searches').get().n, 2);
assert.deepEqual(originalSearch(), beforeRefine);
db.exec("UPDATE listings SET archived_at=NULL WHERE id=1");
assert.equal((await search('open/1')).headers.get('Location'), resultPath);
const opened = await request(resultPath, a);
assert.match(opened.headers.get('cache-control'), /no-store/);
const results = await opened.text();
assert.match(results, /New since your last visit \(2\)/);
assert.match(results, /Vale &lt;Cafe&gt;/);
assert.doesNotMatch(results, /Hidden/);
assert.match(await get(resultPath), /New since your last visit \(2\)/);
const afterOpen = originalSearch();
await search('preview/1', a, draft);
assert.deepEqual(originalSearch(), afterOpen);
await search('open/1');
assert.match(await get(resultPath), /New since your last visit \(0\)/);
db.exec("UPDATE villages SET status='suspended' WHERE id=2; UPDATE listings SET archived_at=datetime('now') WHERE id=1");
assert.match(await get(resultPath), /No matches/);
db.exec('ROLLBACK TO search_data; RELEASE search_data');
const otherResult = (await search('save', a, 'village=1&facility=dogs')).headers.get('Location');
assert.match(otherResult, /^\/manage\?saved=1&results=\d+$/);
const otherId = new URLSearchParams(otherResult.split('?')[1]).get('results');
assert.equal((await search('delete/1', a, 'confirm=delete')).headers.get('Location'), '/manage?saved=1#search-removed');
assert.equal(db.prepare('SELECT count(*) n FROM saved_searches WHERE id=1').get().n, 0);
const afterDelete = await get('/manage?saved=1');
assert.match(afterDelete, /id="search-removed" tabindex="-1" role="status">Search and match history deleted/);
assert.doesNotMatch(afterDelete, /On-site parking · Dog friendly/);
assert.match(afterDelete, /Dog friendly/);
assert.equal((await search('open/' + otherId)).headers.get('Location'), otherResult);
assert.match(afterDelete, /Favourites \(1\)/);
assert.match(afterDelete, /Saved events \(1\)/);
assert.equal((await search('open/1')).headers.get('Location'), '/manage?saved=1#searches');
await search('save', a, criteria);
assert.equal(db.prepare('SELECT count(*) n FROM saved_searches').get().n, 2);
assert.match(savedHtml, /Saved events \(1\)/);
assert.match(savedHtml, /Picnic · Vale/);
assert.match(savedHtml, /href="#favourites">Favourites \(1\)/);
assert.match(savedHtml, /href="#saved-events">Events \(1\)/);
for (const [path, target, context] of [
  ['/v/hill/listings/1', 'saved-listing-1', 'Cafe in Hill'],
  ['/v/vale/events/1', 'saved-event-1', 'Picnic in Vale'],
]) {
  assert.ok((await get(path)).includes(`?saved=1#${target}">View saved items`));
  assert.ok(savedHtml.includes(`id="${target}"`));
  assert.ok(savedHtml.includes(`Remove<span class="sr-only"> ${context} from saved items</span>`));
}
assert.doesNotMatch(savedHtml, /Delete my account/);
assert.match(await get('/manage?saved=1', ''), /<h1>Sign in/);
assert.doesNotMatch(await get('/manage?saved=1', b), /Cafe · Hill|Picnic · Vale/);
assert.match(await get('/manage?section=residents'), /Cafe · Hill/);
assert.match(await get('/manage?section=residents'), /Picnic · Vale/);
await change('mute/1');
const receipt = await removeSaved('listing');
assert.equal(await change('undo', b, { receipt }), '/manage?saved=1#undo-expired');
assert.equal(await change('undo', a, { receipt:receipt + 'x' }), '/manage?saved=1#undo-expired');
const nowBeforeExpiry = Date.now;
try {
  Date.now = () => nowBeforeExpiry() + 301000;
  assert.equal(await change('undo', a, { receipt }), '/manage?saved=1#undo-expired');
} finally { Date.now = nowBeforeExpiry; }
db.exec("UPDATE listings SET archived_at=datetime('now') WHERE id=1");
assert.equal(await change('undo', a, { receipt }), '/manage?saved=1#undo-unavailable');
db.exec('UPDATE listings SET archived_at=NULL WHERE id=1');
assert.equal(await change('undo', a, { receipt }), '/manage?saved=1#saved-listing-1');
assert.match(await get('/manage?saved=1'), /Unmute updates/);
await change('unmute/1');
assert.equal(await change('undo', a, { receipt }), '/manage?saved=1#undo-unavailable');
assert.doesNotMatch(await get('/manage?saved=1'), /Unmute updates/);
await removeSaved('listing');
assert.equal(await change('remove/listing/1', a, { from:'saved' }), '/manage?saved=1#favourites');
assert.match(await get('/manage?saved=1'), /Favourite businesses and groups \(0\)/);
assert.match(await get('/manage?saved=1'), /href="#favourites">Favourites \(0\)/);
assert.doesNotMatch(await get('/manage?saved=1'), /id="saved-listing-1"/);
assert.doesNotMatch(await get('/manage?section=residents'), /Cafe · Hill/);
await change('save/listing/1');
await change('remove/event/1');
assert.doesNotMatch(await get('/manage?section=residents'), /Picnic · Vale/);
await change('save/event/1');
assert.doesNotMatch(await get('/manage?section=residents', b), /Cafe · Hill|Picnic · Vale/);
await change('remove/event/1', b);
assert.match(await get('/manage?section=residents'), /Picnic · Vale/);
await change('join/hill', b);
await change('leave/hill', b, { confirm:'hill' });
assert.equal(db.prepare('SELECT role FROM village_members WHERE user_id=2').get().role, 'owner');
await change('leave/vale', a, { confirm:'vale' });
assert.match(await get('/manage?saved=1'), /Picnic/);
assert.doesNotMatch(await get('/'), /Vale update|Picnic|· Home/);
await change('join/vale');
// A username request is private and never grants access or publishes a badge by itself.
db.exec(`UPDATE users SET display_name='Alex' WHERE id=1;
  INSERT INTO users(id,email,is_site_owner) VALUES(3,'test3@example.org',1);
  INSERT INTO listing_reviews(listing_id,user_id,display_name,rating,body) VALUES(1,1,'Alex',4,'Good coffee');`);
const owner = await cookie('test3', 3);
const badge = (user, action, username = 'sample-dev', id = 1) =>
  request('/api/manage/' + (['approve','decline','revoke'].includes(action) ? 'site' : 'account') + '/contributor',
    user, new URLSearchParams({ action, github_username: username, user_id: id }));
const badgeState = () => db.prepare('SELECT status FROM contributor_badges WHERE user_id=1').get()?.status;
assert.match(await get('/manage?account=1'), /name="github_username" required/);
for (const invalid of ['', '@person', 'x--y', 'https://github.com/test', 'x'.repeat(40)]) {
  await badge(a, 'request', invalid);
  assert.equal(badgeState(), undefined);
}
await badge(a, 'request');
assert.equal(badgeState(), 'pending');
assert.match(await get('/manage?account=1'), /Awaiting Site Owner review/);
await badge(a, 'withdraw');
assert.equal(badgeState(), undefined);
await badge(a, 'request');
assert.match(await get('/manage?section=site', owner), /@sample-dev/);
assert.doesNotMatch(await get('/manage?section=site', b), /sample-dev/);
await badge(b, 'approve');
await badge(a, 'show');
await badge(owner, 'approve', 'wrong-name');
assert.equal(badgeState(), 'pending');
db.exec('SAVEPOINT self_approval');
await badge(owner, 'request', 'other-dev');
assert.match(await get('/manage',owner), /Review your request in Site admin/);
assert.match(await get('/manage?section=site&badges=1',owner), /Approve my badge/);
const approved = await badge(owner, 'approve', 'other-dev', 3);
const feedback = await get(approved.headers.get('Location'),owner);
assert.match(feedback, /id="badge-review" open/);
assert.match(feedback, /Badge approved. It stays hidden/);
assert.match(feedback, /Your badge · Approved/);
assert.doesNotMatch(feedback, /Approve my badge/);
assert.equal(db.prepare('SELECT status FROM contributor_badges WHERE user_id=3').get().status, 'hidden');
assert.match(await get('/manage',owner), /Show badge/);
assert.equal(db.prepare("SELECT count(*) n FROM governance_events WHERE actor_email='test3@example.org' AND target_id='3' AND action='contributor_approved'").get().n,1);
await badge(owner, 'revoke', 'other-dev', 3);
assert.equal(db.prepare('SELECT status FROM contributor_badges WHERE user_id=3').get().status, 'hidden');
db.exec('ROLLBACK TO self_approval; RELEASE self_approval');
await badge(owner, 'approve');
assert.equal(badgeState(), 'hidden');
assert.match(await get('/manage?account=1'), /Show badge/);
assert.doesNotMatch(await get('/v/hill/listings/1', ''), /GitHub contributor|sample-dev/);
await badge(a, 'show');
const publicReview = await get('/v/hill/listings/1', '');
assert.match(publicReview, /Alex <span class="contributor-badge">GitHub contributor/);
assert.doesNotMatch(publicReview, /sample-dev/);
assert.match(await get('/manage?account=1'), /Hide badge/);
assert.doesNotMatch(await get('/manage?section=site', a), /Approve badge|Revoke badge/);
assert.equal(db.prepare('SELECT is_site_owner FROM users WHERE id=1').get().is_site_owner, 0);
await badge(b, 'request', 'Sample-Dev');
await badge(owner, 'approve', 'Sample-Dev', 2);
assert.equal(db.prepare('SELECT status FROM contributor_badges WHERE user_id=2').get().status, 'pending');
await badge(owner, 'decline', 'Sample-Dev', 2);
await badge(a, 'hide');
assert.doesNotMatch(await get('/v/hill/listings/1', ''), /GitHub contributor/);
await badge(a, 'show');
await badge(owner, 'revoke');
assert.equal(badgeState(), undefined);
assert.equal(db.prepare("SELECT count(*) n FROM governance_events WHERE action LIKE 'contributor_%'").get().n, 3);
await badge(a, 'request');
db.exec("UPDATE villages SET status='suspended' WHERE slug='vale'; UPDATE listings SET archived_at=datetime('now') WHERE id=1");
assert.doesNotMatch(await get('/'), /Cafe news|Vale update|Picnic/);
assert.doesNotMatch(await get('/manage?section=residents'), /Cafe · Hill|Picnic · Vale/);
assert.doesNotMatch(await get('/manage?saved=1'), /Cafe · Hill|Picnic · Vale/);
await change('leave/vale', a, { confirm:'vale' });
await change('join/vale');
assert.equal(db.prepare('SELECT count(*) n FROM village_residents').get().n, 1);
db.exec("UPDATE villages SET status='active'; DELETE FROM events WHERE id=1");
assert.doesNotMatch(await get('/manage?section=residents'), /Picnic · Vale/);
db.exec("INSERT INTO events(village_id, title, starts_at) VALUES(2,'Fair','2099-03-04 12:00:00')");
await change('save/event/2');
await change('subscribe/hill');
assert.equal(db.prepare('SELECT count(*) n FROM digest_choices').get().n, 1);
db.exec("PRAGMA foreign_keys=OFF");
await request('/api/manage/account/delete', a, new URLSearchParams({ confirm_email: 'a@example.org' }));
for (const table of ['contributor_badges','digest_choices','village_residents','favourite_listings','saved_events','saved_searches']) {
  assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0, table);
}
assert.equal(db.prepare('SELECT count(*) n FROM users WHERE id=1').get().n, 0);
console.log('Resident joins, home selection, saved items, privacy, permissions and erasure passed.');
