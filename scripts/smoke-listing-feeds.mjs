import { discoveryWindow, londonMidnights, parseUtc, toUtcString } from '../src/worker/lib/dates.js';
import { calendarPage } from '../src/worker/lib/db.js';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker/index.js';
import { createSession } from '../src/worker/lib/auth.js';
import { occurrences } from '../src/worker/lib/recurrence.js';
import { parseProfile, publicProfile } from '../src/worker/lib/profile.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  if (file.startsWith('0015')) db.exec(`
    INSERT INTO villages (slug, name) VALUES ('hill', 'Hill');
    INSERT INTO posts (village_id, body) VALUES (1, 'Original news');
  `);
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
db.exec(`
  INSERT INTO users (email) VALUES ('club@example.org'), ('other@example.org');
  INSERT INTO listings (village_id, title, kind, status, owner_user_id)
    VALUES (1, 'Chess', 'group', 'published', 1), (1, 'Cafe', 'business', 'published', 2);
  INSERT INTO listing_owners (listing_id, user_id) VALUES (1,1),(2,2);
`);
let homeBatches = 0, reads = 0;
const env = { SESSION_SECRET: 'fixture-only', DB: {
  batch(statements) {
    homeBatches++;
    return statements.map(statement => statement.all());
  },
  prepare(sql) {
    const stmt = db.prepare(sql);
    return { bind: (...args) => ({
      first: () => { reads++; return stmt.get(...args); }, all: () => ({ results: stmt.all(...args) }),
      run: () => ({ meta: stmt.run(...args) }),
    }) };
  },
} };
const preview = 'https://village-hub.askewholdings.workers.dev';
const previewEnv = { ...env, DISPLAY_MAGIC_LINKS: '1' };
const fetchPreview = (path, options) => worker.fetch(new Request(preview + path, options), previewEnv);
assert.match(await (await fetchPreview('/')).text(), /href="\/v\/hill"/);
reads = 0;
const previewHome = await fetchPreview('/v/hill');
assert.equal(homeBatches, 0);
assert.equal(reads, 2); // the address lookup and the home page data
assert.equal(previewHome.headers.get('X-Robots-Tag'), 'noindex, nofollow');
const previewBody = await previewHome.text();
const fallbackHome = await fetchPreview('/v/hill', { headers: { cookie: 'unrelated=1' } });
assert.equal(await fallbackHome.text(), previewBody);
// Exercise both UK clock changes and every midnight, including the month edges.
db.exec('SAVEPOINT calendar_reads');
const batchesBeforeCalendar = homeBatches;
const addDate = db.prepare("INSERT INTO events(village_id,listing_id,title,starts_at) VALUES(1,?,'Meeting',?)");
for (const month of ['2026-03', '2026-10', '2028-02']) {
  db.exec('DELETE FROM events');
  const bounds = londonMidnights(month);
  for (const midnight of bounds) {
    addDate.run(1, midnight);
    addDate.run(2, toUtcString(parseUtc(midnight) - 1000));
  }
  for (const organiser of [null, 1, 2]) {
    const page = await calendarPage(env, 1, organiser, bounds[0], bounds.at(-1), bounds, 0, 10);
    assert.deepEqual(page.counts.map(r => [r.day, r.count]), bounds.slice(1).map((_, i) => [i+1, organiser ? 1 : 2]));
    assert.equal(page.choices.length, 2);
  }
}
db.exec('ROLLBACK TO calendar_reads; RELEASE calendar_reads');
homeBatches = batchesBeforeCalendar;
assert.equal((await fetchPreview('/missing-village')).status, 404);
db.exec("UPDATE villages SET status='suspended' WHERE slug='hill'");
assert.equal((await fetchPreview('/v/hill')).status, 403);
db.exec("UPDATE villages SET status='active' WHERE slug='hill'");
assert.equal(homeBatches, 1);
assert.match(previewBody, /href="\/v\/hill\/listings\/1"/);
assert.match(previewBody, /href="\/v\/hill\/events"/);
assert.match(previewBody, /href="\/village.css"/);
assert.doesNotMatch(previewBody, /href="https:\/\/hill.villagehub.uk/);
assert.match(await (await fetchPreview('/v/hill/listings/1')).text(), /href="\/v\/hill\/#directory"/);
assert.match(await (await fetchPreview('/v/hill/manage?home=1')).text(), /action="\/v\/hill\/api\/auth\/request-link/);
const linkResponse = await fetchPreview('/v/hill/api/auth/request-link?home=1', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: preview },
  body: JSON.stringify({email: 'test@example.org'}),
});
assert.equal(linkResponse.status, 200);
const magic = new URL((await linkResponse.json()).magicLink);
assert.equal(magic.pathname, '/v/hill/api/auth/verify');
assert.equal(magic.origin, preview);
assert.match(await (await fetchPreview(magic.pathname + magic.search)).text(), /action="\/v\/hill\/api\/auth\/verify/);
const confirmed = await fetchPreview('/v/hill/api/auth/verify?home=1', {
  method: 'POST', headers: { origin: preview }, body: new URLSearchParams({ token: magic.searchParams.get('token') }),
});
assert.equal(confirmed.headers.get('Location'), '/v/hill/manage?account=1#my-account');
assert.ok(confirmed.headers.has('Set-Cookie'));
assert.equal((await fetchPreview('/absent')).status, 404);
const session = await createSession(env, 'club@example.org', 1);
const sharedHome = await visit('/?q=private');
assert.ok(sharedHome.includes('data-share="village" href="/v/hill/"'));
assert.ok(sharedHome.includes('https://wa.me/?text=http%3A%2F%2Flocalhost%2Fv%2Fhill%2F"'));
async function visit(path, fields, status = 200, signedIn = Boolean(fields)) {
  const response = await worker.fetch(new Request('http://localhost/v/hill' + path, {
    method: fields ? 'POST' : 'GET', body: fields ? new URLSearchParams(fields) : undefined,
    headers: signedIn ? { cookie: 'vh_session=' + session.value, origin: 'http://localhost' } : {},
  }), env);
  assert.equal(response.status, status, path);
  return response.text();
}
const newBadge = /<span class="listing-new">New<\/span>/;
const freshVillage = await visit('/');
assert.doesNotMatch(freshVillage, /Recently (added|updated) listings/);
assert.match(await visit('/?q=Chess'), newBadge);
db.exec("SAVEPOINT badge; UPDATE listings SET pinned=1, created_at=datetime('now','-29 days') WHERE id=1; UPDATE listings SET created_at=datetime('now','-30 days') WHERE id=2");
const pinnedVillage = await visit('/');
assert.match(pinnedVillage, /Pinned by the village[\s\S]*?>Chess<\/a>[\s\S]*?Village feed/);
assert.equal(pinnedVillage.match(/class="listing-new"/g)?.length, 1);
assert.match(await visit('/?q=Chess'), newBadge);
assert.doesNotMatch(await visit('/?q=Cafe'), newBadge);
db.exec("ROLLBACK TO badge; RELEASE badge");
assert.doesNotMatch(await visit('/listings/1'), /Post an update/);
assert.match(await visit('/listings/1', null, 200, true), /Post an update/);
assert.doesNotMatch(await visit('/listings/2', null, 200, true), /Post an update/);
assert.match(await visit('/submit'), /name="feature_wheelchair"/);
assert.doesNotMatch(await visit('/listings/1'), /<h3>Features/);
const featureEdit = '/api/manage/villages/hill/listings/1/edit';
const clubDetails = { kind: 'group', title: 'Chess', group_schedule: 'events' };
const selectedFeatures = { feature_wifi: 'yes', feature_beginners: 'yes', feature_volunteers: 'yes',
  feature_delivery: 'yes', feature_unknown: 'yes' };
db.exec("UPDATE villages SET moderation_level='auto' WHERE id=1");
await visit(featureEdit, { ...clubDetails, ...selectedFeatures }, 302);
const confirmPage = await visit('/manage?listings=hill&edit=1', null, 200, true);
const version = confirmPage.match(/name="version" value="([a-f0-9]+)"/)[1];
const confirmPath = '/api/manage/villages/hill/listings/1/confirm-details';
await visit(confirmPath, { version: 'stale' }, 302);
assert.doesNotMatch(await visit('/listings/1'), /Owner-confirmed/);
await visit(confirmPath, { version }, 302);
assert.match(await visit('/listings/1'), /Owner-confirmed details/);
assert.match(await visit('/'), /Owner-confirmed details/);
db.exec("SAVEPOINT reminder; UPDATE listings SET confirmed_at=datetime('now','-160 days') WHERE id=1");
assert.match(await visit('/manage?section=business', null, 200, true), /Details confirmation expires in 20 days/);
db.exec("UPDATE listings SET confirmed_at=datetime('now','-181 days') WHERE id=1");
assert.match(await visit('/manage?section=business', null, 200, true), /Details confirmation expired/);
db.exec("ROLLBACK TO reminder; RELEASE reminder");
db.exec("SAVEPOINT changed; UPDATE listings SET created_at=datetime('now','-45 days'),title='New title' WHERE id=1");
assert.doesNotMatch(await visit('/listings/1'), /Owner-confirmed/);
assert.doesNotMatch(await visit('/'), /Recently updated listings/);
assert.doesNotMatch(await visit('/?q=New+title'), newBadge);
db.exec("ROLLBACK TO changed; RELEASE changed");
const publicClub = await visit('/listings/1');
assert.match(publicClub, /data-recent="1" data-prefix="\/v\/hill" data-item="listings\/1"/);
assert.match(publicClub, /href="#correction">Suggest a correction/);
assert.match(publicClub, /id="correction" tabindex="-1">Suggest a correction/);
assert.match(publicClub, /mailto:contact@villagehub.uk\?subject=Listing%20correction%3A%20hill%20%231&amp;body=What%20needs/);
assert.match(publicClub, /Village Hub email<input type="text" readonly value="contact@villagehub.uk"/);
assert.match(publicClub, /Listing reference<input type="text" readonly value="hill #1"/);
env.CONTACT_EMAIL = 'review+test@example.org';
const businessCorrection = (await visit('/listings/2')).split('id="correction"')[1].split('</section>')[0];
assert.match(businessCorrection, /mailto:review\+test@example\.org\?subject=Listing%20correction%3A%20hill%20%232/);
assert.match(businessCorrection, /readonly value="review\+test@example\.org"/);
assert.doesNotMatch(businessCorrection, /other@example.org|club@example.org/);
delete env.CONTACT_EMAIL;
assert.match(publicClub, /Wi-Fi[\s\S]*Beginners welcome[\s\S]*Volunteers welcome/);
assert.doesNotMatch(publicClub, /Delivery|Outdoor seating/);
assert.match(await visit('/manage?listings=hill&edit=1', null, 200, true), /name="feature_wifi" value="yes" checked/);
await visit(featureEdit, clubDetails, 302);
assert.doesNotMatch(await visit('/listings/1'), /<h3>Features/);
db.exec("UPDATE villages SET moderation_level='approve_all' WHERE id=1");
const cafe = parseProfile(new URLSearchParams({ ...selectedFeatures, kind: 'business', availability: 'flexible' }));
assert.deepEqual(JSON.parse(cafe.json).features, ['wifi', 'delivery']);
assert.match(publicProfile({ kind: 'business', profile_json: cafe.json }), /Wi-Fi.*Delivery/);
assert.doesNotMatch(publicProfile({ kind: 'group', profile_json: cafe.json }), /Delivery/);
const checklist = await visit('/manage?listings=hill&edit=1', null, 200, true);
assert.match(checklist, /Listing checklist \(0 of 3 filled in\)/);
assert.match(checklist, /href="#public-phone"/);
assert.doesNotMatch(checklist, /href="#business-availability"/);
assert.doesNotMatch(await visit('/listings/1'), /Listing checklist/);
const editor = await visit('/events/manage?listing_id=1', null, 200, true);
assert.match(await visit('/manage?listings=hill&edit=1', null, 200, true), /events\/manage\?listing_id=1#add-event">Add a meeting/);
assert.match(editor, /value="1" selected>Chess/);
assert.match(editor, /One-off event/);
assert.match(editor, /Review four weeks/);
db.exec("SAVEPOINT meetings");
db.prepare("UPDATE listings SET profile_json=? WHERE id=1").run(JSON.stringify({
  hours: { 1: { start: '18:00', end: '19:00' } }
}));
const meetings = { action: 'meetings', listing_id: 1 };
await visit('/events/manage', { ...meetings, listing_id: 2 }, 400);
const proposed = await visit('/events/manage', meetings);
const reviewed = proposed.match(/name="review" value="([^"]+)"/)[1];
assert.match(proposed, /Missing - will publish/);
await visit('/events/manage', { ...meetings, review: reviewed }, 302);
assert.match(await visit('/events/manage', { ...meetings, review: reviewed }), /Already published/);
const generated = db.prepare("SELECT id FROM events WHERE listing_id=1").all();
assert.ok([3,4].includes(generated.length));
await visit('/events/manage', { action: 'cancel-date', id: generated[0].id }, 302);
assert.match(await visit('/events.ics'), /STATUS:CANCELLED/);
assert.match(await visit('/events/' + generated[0].id), /Cancelled: Chess meeting/);
assert.match(await visit('/events/manage', meetings), /Cancelled - skipped/);
db.prepare("UPDATE events SET title='New name' WHERE id=?").run(generated[0].id);
const download = '/events/' + generated[0].id + '/ics.ics';
assert.match(await visit(download), /STATUS:CANCELLED/);
await visit('/events/manage', { action: 'restore-date', id: generated[0].id }, 302);
assert.match(await visit(download), /SEQUENCE:2\s+STATUS:CONFIRMED/);
assert.doesNotMatch(await visit('/events.ics'), /STATUS:CANCELLED/);
db.exec("ROLLBACK TO meetings; RELEASE meetings");
assert.doesNotMatch(editor, /Cafe/);
await visit('/post', { body: 'Forbidden' }, 400);
await visit('/post', { body: 'Forbidden', listing_id: 2 }, 400);
const draftPost = await visit('/post', { body: '<Draft>', listing_id: 1, action: 'preview' });
assert.match(draftPost, /Posting as Chess/);
assert.match(draftPost, /&lt;Draft&gt;/);
assert.doesNotMatch(await visit('/feed'), /Draft/);
await visit('/post', { body: 'Club news', listing_id: 1 });
assert.match(await visit('/listings/1'), /mailto:contact@villagehub.uk\?subject=Listing/);
assert.match(await visit('/posts/2'), /data-share href="\/v\/hill\/posts\/2"/);
assert.doesNotMatch(await visit('/posts/2'), /club@example.org/);
assert.match(await visit('/feed'), /localhost\/v\/hill\/posts\/2/);
const dotted = await visit('/manage?organisation=1&village=hill&name=Ch.ess', null, 200, true);
assert.match(dotted, /listings\/1">Chess/);
const finder = await visit('/manage?organisation=1&village=hill&kind=group&name=Chess', null, 200, true);
assert.match(finder, /Already claimed/);
assert.match(finder, /submit\?kind=group&amp;title=Chess/);
const prefilled = await visit('/submit?kind=group&title=Chess');
assert.match(prefilled, /value="group" selected/);
assert.match(prefilled, /value="Chess"/);
const duplicate = await visit('/submit', { title: 'CH ESS', kind: 'group', mode_0: 'arrange' });
assert.match(duplicate, /Is this already listed/);
assert.equal(db.prepare('SELECT count(*) n FROM listings').get().n, 2);
const event = { title: 'Chess night', listing_id: 1, starts_at: '2090-05-10T19:00' };
assert.deepEqual(discoveryWindow('today', Date.parse('2027-03-28T12:00Z')), ['2027-03-28 00:00:00','2027-03-28 23:00:00']);
assert.deepEqual(discoveryWindow('weekend', Date.parse('2027-10-31T12:00Z')), ['2027-10-29 23:00:00','2027-11-01 00:00:00']);
const eventPreview = await visit('/events/manage', { ...event, action: 'preview', repeat: 'weekly', count: 3 });
assert.match(eventPreview, /Preview only/);
assert.match(eventPreview, /value="weekly" selected/);
const meetingPreview = await visit('/events/manage', { ...event, action: 'preview', repeat: 'monthly-weekday', through: '2090-06-30', count: 4 });
assert.match(meetingPreview, /value="monthly-weekday" selected/);
assert.match(meetingPreview, /name="through" value="2090-06-30"/);
assert.equal(meetingPreview.split('<ol>')[1].split('</ol>')[0].match(/<li>/g).length, 2);
assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 0);
const retry = await visit('/events/manage', { ...event, editor: 1, ends_at: '2090-05-09T12:00', description: 'A & B' });
assert.match(retry, /Check your event/);
assert.match(retry, /A &amp; B/);
assert.match(retry, /value="2090-05-10T19:00"/);
for (const range of ['today','tomorrow','weekend','upcoming']) {
  assert.match(await visit('/events?range=' + range + '&listing_id=1'), /aria-current="page"/);
}
const manage = fields => visit('/events/manage', fields, 302);
await manage({ ...event, repeat: 'weekly', count: 3 });
await manage({ ...event, title: 'Earlier', starts_at: '2090-05-01T19:00' });
assert.match(await visit('/events/1'), /data-share href="\/v\/hill\/events\/1"/);
assert.match(await visit('/events/1'), /data-item="events\/1"/);
db.exec("SAVEPOINT county_nav; UPDATE villages SET county='derbyshire', place='hill' WHERE id=1");
const countyPage = async path => (await fetchPreview('/derbyshire/hill' + path)).text();
const homeWithCounty = await countyPage('/');
assert.match(homeWithCounty, /class="village-county" href="\/derbyshire">Derbyshire<\/a>/);
assert.match(homeWithCounty, /Village sections"[\s\S]*?href="#directory"[\s\S]*?href="#village-feed"[\s\S]*?href="#calendar"/);
for (const id of ['directory', 'village-feed', 'calendar']) {
  assert.ok(homeWithCounty.includes('id="' + id + '" tabindex="-1"'));
}
for (const path of ['/events/1', '/listings/1']) {
  assert.match(await countyPage(path), /href="\/derbyshire">Derbyshire[\s\S]*?href="\/derbyshire\/hill\/">Hill/);
}
db.exec('ROLLBACK TO county_nav; RELEASE county_nav');
const recent = items => fetchPreview('/v/hill/recent', {
  method: 'POST', headers: { Origin: preview, 'X-Recent': items },
});
const titles = await recent('events/1,listings/1,listings/99999');
assert.equal(titles.status, 200);
assert.match(titles.headers.get('Cache-Control'), /no-store/);
assert.deepEqual((await titles.json()).map(row => row.path), ['events/1', 'listings/1']);
for (const invalid of ['manage', 'listings/1?q=test', Array(6).fill('events/1').join(',')]) {
  assert.equal((await recent(invalid)).status, 400);
}
db.exec("UPDATE listings SET archived_at = datetime('now') WHERE id = 1");
assert.deepEqual(await (await recent('listings/1')).json(), []);
db.exec("UPDATE listings SET archived_at = NULL WHERE id = 1");
const calendar = await visit('/events?month=2090-05&listing_id=1');
assert.match(calendar, /href="\/v\/hill\/events\/1\?month=2090-05&amp;listing_id=1"/);
assert.match(calendar, /month=2090-05&amp;listing_id=1&amp;range=tomorrow/);
for (const path of ['/posts/2', '/events/1', '/listings/1', '/']) {
  const html = await visit(path + '?q=private-search&token=private-token');
  const head = html.split('</head>')[0];
  assert.ok(head.includes('property="og:url" content="http://localhost/v/hill' + path + '"'));
  assert.ok(head.includes('name="twitter:card" content="summary_large_image"'));
  assert.doesNotMatch(head, /private-search|private-token/);
}
assert.ok((await visit('/')).includes('/events?range=weekend#calendar-results'));
const help = await visit('/help');
assert.ok(help.includes('Help centre') && help.includes('href="/counties"'));
assert.ok(help.includes('href="/v/hill/manage?saved=1"'));
assert.ok((await visit('/listings/99999', null, 404)).includes('Find a business or group'));
for (const path of ['/events','/events?range=today','/events/1','/posts/2','/listings/1']) {
  assert.ok((await visit(path)).includes('aria-label="Breadcrumb"'), path);
}
const eventDetail = await visit('/events/1?month=2090-05&listing_id=1&range=weekend');
assert.match(eventDetail, /href="\/v\/hill\/events\?month=2090-05&amp;listing_id=1&amp;range=weekend#calendar-results"/);
assert.match(eventDetail, /data-share href="\/v\/hill\/events\/1"/);
assert.match(await visit('/events/1?month=bad&listing_id=-1&range=constructor'), /href="\/v\/hill\/events\?month=2090-05#calendar-results"/);
assert.match(await visit('/events?month=2090-03&listing_id=1'), /Show all organisers/);
await manage({ ...event, listing_id: 2 });
await manage({ ...event, listing_id: '' });
await manage({ ...event, repeat: 'daily', count: 1000 });
assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 4);
db.exec("INSERT INTO events (village_id, listing_id, title, starts_at) VALUES (1,2,'Tea','2090-04-01 12:00:00')");
await manage({ ...event, id: 5 });
await manage({ action: 'delete', id: 5 });
assert.equal(db.prepare('SELECT title FROM events WHERE id=5').get().title, 'Tea');
for (const path of ['/', '/listings/1', '/feed']) {
  const text = await visit(path);
  assert.ok(text.includes('Club news') && text.includes('Chess night'), path);
  assert.ok(!text.includes('Forbidden') && !text.includes('club@example.org'));
  assert.ok(text.indexOf('Earlier') < text.indexOf('Chess night'));
  assert.equal(text.includes('Original news'), path !== '/listings/1');
}
assert.ok(!(await visit('/listings/2')).includes('Club news'));
await manage({ ...event, title: 'Past meeting', starts_at: '2001-01-01T12:00' });
const timeline = await visit('/listings/1');
assert.match(timeline, /Next group event[\s\S]*Earlier[\s\S]*Updates &amp; events/);
assert.equal(timeline.match(/>Earlier<\/a>/g).length, 1);
assert.ok(timeline.indexOf('Chess night') < timeline.indexOf('Club news'));
assert.ok(timeline.indexOf('Club news') < timeline.indexOf('Past meeting'));
const reviewKey = html => html.match(/name="review" value="([a-f0-9]+)"/)[1];
const single = { action: 'delete', id: 1 };
const singleReview = await visit('/events/manage', single);
assert.match(singleReview, /Delete 1 event</);
await manage({ ...single, review: reviewKey(singleReview) });
await manage({ ...single, review: reviewKey(singleReview) });
assert.equal(db.prepare('SELECT count(*) n FROM events WHERE listing_id=1').get().n, 4);
const dashboard = await visit('/manage?section=business', null, 200, true);
assert.match(dashboard, /href="\/v\/hill\/post\?manage=1&amp;listing_id=1/);
assert.match(dashboard, /Manage ownership/);
const mine = '/post?manage=1&listing_id=1';
assert.match(await visit(mine, null, 200, true), /Club news/);
db.exec("INSERT INTO posts (village_id, listing_id, body, author_email) VALUES (1,1,'Other author','other@example.org')");
assert.doesNotMatch(await visit(mine, null, 200, true), /Other author/);
const change = { action: 'save', body: 'Updated news', post_id: 2 };
await visit(mine, { ...change, post_id: 3 }, 404);
await visit(mine, { action: 'delete', post_id: 3 }, 404);
await visit(mine, change, 302);
assert.match(await visit('/listings/1'), /Updated news/);
assert.match(await visit('/feed'), /Updated news/);
await visit('/post', { listing_id: 1, body: 'Temporary update' });
await visit(mine, { action: 'delete', post_id: 4 }, 302);
assert.doesNotMatch(await visit('/'), /Temporary update/);
db.exec("UPDATE listings SET archived_at=datetime('now') WHERE id=1");
await visit('/posts/2', null, 404);
// Existing calendar entries survive archive without organiser attribution.
await visit(mine, change, 200); // no publishing access after archive
assert.doesNotMatch((await visit('/')).split('<h2>Village feed</h2>')[1].split('</section>')[0], /Club news|Chess night/);
assert.doesNotMatch(await visit('/feed'), /Club news|Chess night/);
db.exec("UPDATE listings SET archived_at=NULL WHERE id=1");
const series = { ...event, title: 'Training', starts_at: '2027-03-21T10:00' };
await manage({ ...series, repeat: 'weekly', count: 3 });
const dates = () => db.prepare("SELECT id, starts_at, title FROM events WHERE title LIKE 'Training%' ORDER BY starts_at").all();
const [first, second, third] = dates();
assert.match(await visit('/events/manage/' + second.id, null, 200, true), /This and all later dates/);
await manage({ ...series, id: second.id, scope: 'following', title: 'Training B', starts_at: '2027-03-28T11:00' });
assert.deepEqual(dates().map(d => d.title), ['Training', 'Training B', 'Training B']);
assert.equal(dates()[2].starts_at, '2027-04-04 10:00:00');
await manage({ ...series, id: first.id, scope: 'all', title: 'Training C' });
assert.ok(dates().every(d => d.title === 'Training C'));
const following = { action: 'delete', scope: 'following', id: second.id };
const reviewPage = await visit('/events/manage', following);
assert.match(reviewPage, /Delete 2 events/);
assert.ok(reviewPage.includes('href="/v/hill/events/manage">Cancel'));
const changed = await visit('/events/manage', { ...following, scope: 'all', review: reviewKey(reviewPage) });
assert.match(changed, /selection changed/);
assert.equal(dates().length, 3);
await manage({ ...following, review: reviewKey(reviewPage) });
assert.deepEqual(dates().map(d => d.id), [first.id]);
const remaining = { action: 'delete', scope: 'all', id: first.id };
await manage({ ...remaining, review: reviewKey(await visit('/events/manage', remaining)) });
assert.equal(dates().length, 0);
await visit('/events/manage', { action: 'delete', scope: 'all', id: 4 }, 400);
assert.equal(db.prepare('SELECT title FROM events WHERE id=4').get().title, 'Earlier');
assert.equal(occurrences('2027-03-21 10:00:00', null, 'weekly', 2)[1].start, '2027-03-28 09:00:00');
assert.equal(occurrences('2027-03-21 01:30:00', null, 'weekly', 2), null);
assert.equal(occurrences('2027-01-01 10:00:00', '2027-01-01 11:00:00', 'fortnightly', 2)[1].end, '2027-01-15 11:00:00');
assert.equal(occurrences('2027-01-31 10:00:00', null, 'monthly', 2)[1].start, '2027-03-31 09:00:00');
assert.equal(occurrences('2027-01-01 10:00:00', null, 'weekly', 53), null);
const meeting = (through, count = 4) => occurrences('2027-03-02 19:00:00', '2027-03-02 20:00:00', 'monthly-weekday', count, through);
assert.deepEqual(meeting('2027-04-06').at(-1), { start: '2027-04-06 18:00:00', end: '2027-04-06 19:00:00' });
assert.equal(meeting('2027-04-05'), null);
assert.equal(meeting('2027-04-31'), null);
assert.equal(meeting('2035-01-01'), null);
assert.equal(meeting('', 52).length, 52);
assert.equal(occurrences('2027-03-30 18:00:00', null, 'monthly-weekday', 2)[1].start, '2027-06-29 18:00:00');
const form = new URLSearchParams({ phone: '01234 567890', facebook_url: 'https://facebook.com/club' });
form.set('start_0', '09:00');
form.set('end_0', '16:00');
const profile = publicProfile({ profile_json: parseProfile(form).json });
assert.match(profile, /tel:01234567890/);
assert.match(profile, /facebook.com\/club/);
form.set('phone', 'bad');
assert.ok(parseProfile(form).error);
// Give pagination a deterministic data set in this in-memory SQLite fixture.
db.exec('DELETE FROM events; DELETE FROM posts;');
for (let i = 1; i <= 8; i++) {
  db.prepare('INSERT INTO posts(village_id, body) VALUES (1,?)').run('Village update ' + i);
  db.prepare("INSERT INTO events(village_id,title,starts_at) VALUES (1,?,?)")
    .run('Village event ' + i, '2092-04-0' + i + ' 10:00:00');
}
const feed = async path => (await visit(path)).split('<h2>Village feed</h2>')[1].split('</section>')[0];
const mixed = await feed('/?q=hill');
const filtered = await visit('/?q=hill&open=1');
assert.match(filtered, /open=1&amp;feed=posts#village-feed/);
assert.match(filtered, /open=1&amp;feed=all&amp;page=2#village-feed/);
assert.match(filtered, /name="open" value="1" checked/);
assert.match(filtered, /Search businesses and groups in Hill/);
assert.ok(filtered.includes('?q=hill#directory">Show all opening times'));
assert.ok(filtered.includes('?open=1#directory">Remove: hill'));
const groupsOnly = await visit('/?kind=group&open=1');
assert.ok(groupsOnly.includes('Remove: Groups'));
assert.ok(!groupsOnly.includes('name="open" value="1" checked'));
assert.match(filtered, /\d+ results?<\/strong>/);
assert.doesNotMatch(await feed('/?open=0'), /open=/);
assert.equal(mixed.match(/class="activity"/g).length, 6);
assert.match(mixed, /Village update 8/);
assert.match(mixed, /Village event 1/);
assert.ok(mixed.includes('q=hill&amp;feed=all&amp;page=2#village-feed'));
const posts = await feed('/?feed=posts');
assert.doesNotMatch(posts, /Village event|Village update 2/);
db.exec(`SAVEPOINT pinned_feed;
  UPDATE posts SET featured=1, created_at='2001-01-01' WHERE body='Village update 1';`);
const pinnedFeed = await feed('/?feed=posts');
assert.match(pinnedFeed, /Village update 1[\s\S]*Village update 8/);
assert.doesNotMatch(await feed('/?feed=posts&page=2'), /Village update 1/);
db.exec('ROLLBACK TO pinned_feed; RELEASE pinned_feed');
const more = await feed('/?feed=posts&page=2');
assert.match(more, /Village update 2/);
const postId = more.match(/id="feed-post-(\d+)" tabindex="-1"/)[1];
assert.ok(more.includes(`href="/v/hill/posts/${postId}?feed=posts&amp;page=2"`));
const postDetail = await visit(`/posts/${postId}?feed=posts&page=2&return=https://other.example`);
const returnHref = `href="/v/hill/?feed=posts&amp;page=2#feed-post-${postId}"`;
assert.ok(postDetail.includes(returnHref + '>Back to village feed'));
assert.ok(postDetail.includes(returnHref + '>Village news'));
assert.ok(postDetail.includes(`data-share href="/v/hill/posts/${postId}"`));
assert.match(await visit(`/posts/${postId}?feed=events&page=2`), /href="\/v\/hill\/#village-feed">Back to village feed/);
assert.doesNotMatch(more, /Village update 8/);
assert.match(more, /Newer updates/);
assert.match(posts, /Older updates/);
assert.match(await feed('/?feed=posts&page=999'), /See upcoming events/);
const events = await feed('/?feed=events&page=2');
assert.match(events, /Village event 8/);
assert.doesNotMatch(events, /Village update/);
const services = db.prepare("SELECT id FROM categories WHERE slug='services' AND village_id=1").get().id;
const trade = { title: 'Hill Repairs', kind: 'business', availability: 'flexible', category_id: services };
assert.match(await visit('/submit'), /Shops<\/option>[\s\S]*Services<\/option>/);
assert.match(await visit('/submit', { ...trade, category_id: 99999 }), /Choose a category from this village/);
assert.match(await visit('/submit', trade), /Thank you/);
assert.equal(db.prepare("SELECT category_id FROM listings WHERE title='Hill Repairs'").get().category_id, services);
db.exec("UPDATE listings SET status='published' WHERE title='Hill Repairs'");
assert.match(await visit('/?category=Services'), /Hill Repairs/);
// Cards use public aggregates only. Refreshes and moderation must change both surfaces.
const repair = db.prepare("SELECT id FROM listings WHERE title='Hill Repairs'").get().id;
db.prepare("UPDATE listings SET profile_json=?, url='https://example.org/repairs' WHERE id=?")
  .run(JSON.stringify({ features:['dogs','parking'], phone:'01234 567890', address:'A & B', postcode:'SK17 8AA',
    facebook:'https://www.facebook.com/repairs', instagram:'https://instagram.com/repairs/',
    links:[{ label:'Book online', url:'https://example.org/book' }], hours:{ 0:{ mode:'arrange' } } }), repair);
for (const [user,rating] of [[1,4],[2,5]]) {
  db.prepare('INSERT INTO listing_reviews(listing_id,user_id,display_name,rating,body) VALUES(?,?,?,?,?)')
    .run(repair,user,'Reviewer',rating,'Only on the details page');
}
const accessible = await visit('/?facility=dogs&facility=parking&category=Services');
assert.ok(accessible.includes('Hill Repairs') && accessible.includes('A &amp; B, SK17 8AA'));
assert.ok(accessible.includes('href="tel:01234567890"'));
assert.ok(accessible.includes('category=Services&amp;facility=parking#directory">Remove: Dog friendly'));
const facilityQuery = 'category=Services&amp;facility=parking&amp;facility=dogs';
assert.ok(accessible.includes(`href="/v/hill/listings/${repair}?${facilityQuery}">Hill Repairs`));
const filteredRepair = await visit(`/listings/${repair}?category=Services&facility=dogs&facility=parking&return=https://other.example&facility=unknown`);
assert.ok(filteredRepair.includes(`href="/v/hill/?${facilityQuery}#directory">Directory`));
assert.ok(filteredRepair.includes(`data-share href="/v/hill/listings/${repair}"`));
assert.doesNotMatch(filteredRepair, /other\.example|facility=unknown/);
assert.doesNotMatch(await visit('/?facility=dogs&facility=wheelchair'), /Hill Repairs/);
assert.match(await visit('/?facility=unknown'), /Hill Repairs/);
const result = await visit('/?category=Services');
assert.ok(result.includes('href="/v/hill/listings/'+repair+'#reviews"'));
assert.match(result, /4\.5 out of 5 · 2 reviews/);
assert.doesNotMatch(result, /Reviewer|Only on the details page/);
const detail = await visit('/listings/'+repair);
assert.match(detail, /4\.5 out of 5 · 2 reviews/);
const [banner, body] = detail.split('id="about"');
const about = body.split('id="updates"')[0];
assert.doesNotMatch(banner, /tel:|SK17 8AA|destination=|example\.org|facebook\.com|instagram\.com|By arrangement|Opening hours/);
assert.match(about, /Contact and links.*href="tel:01234567890".*example\.org\/repairs.*facebook\.com\/repairs.*instagram\.com\/repairs.*example\.org\/book/);
assert.match(about, /Opening hours[\s\S]*Monday · By arrangement/);
assert.match(about, /destination=A%20%26%20B%2C%20SK17%208AA/);
assert.match(detail, /href="#about"[\s\S]*href="#updates"[\s\S]*href="#reviews"/);
assert.match(detail, /Sign in to save/);
assert.match(await visit('/listings/'+repair,null,200,true), /Add to favourites/);
db.exec('UPDATE listing_reviews SET hidden=1 WHERE rating=5');
assert.match(await visit('/?q=Repairs'), /4\.0 out of 5 · 1 review/);
db.exec('DELETE FROM listing_reviews WHERE rating=4');
assert.match(await visit('/?q=Repairs'), /No reviews yet/);
assert.match(mixed, /class="byline"[\s\S]*class="event-preview"/);
assert.doesNotMatch(mixed, />View event<|>Copy link</);
for (const [, card] of mixed.matchAll(/<article class="activity"[^>]*>([\s\S]*?)<\/article>/g)) {
  assert.equal(card.match(/data-share/g)?.length, 1);
  assert.ok(card.indexOf('data-share') < card.indexOf('</header>'));
}
assert.match(detail, /class="place-intro"[\s\S]*data-share href="\/v\/hill\/listings\/\d+"[\s\S]*<h1>/);
assert.doesNotMatch(mixed, /Write a post/);
assert.match(await visit('/',null,200,true), /Write a post/);
const longPost = db.prepare('INSERT INTO posts(village_id,body,featured) VALUES(1,?,1)')
  .run('Village news '.repeat(45)+'End of post').lastInsertRowid;
assert.ok((await feed('/')).includes(`href="/v/hill/posts/${longPost}?feed=all">Read full update`));
assert.doesNotMatch(await feed('/'), /End of post/);
assert.match(await visit('/posts/'+longPost), /End of post/);
for (let i=0;i<25;i++) {
  db.prepare("INSERT INTO listings(village_id,title,kind,status) VALUES(1,?,'business','published')").run('Test page '+(100+i));
}
const firstPage = await visit('/?q=Test+page&kind=business');
assert.match(firstPage, /Showing 1-24 of 25/);
assert.match(firstPage, /directoryPage=2&amp;q=Test\+page&amp;kind=business#directory/);
assert.doesNotMatch(firstPage, /Test page 124/);
assert.match(await visit('/?q=Test+page+124'), /class="listing-new">New<\/span>[\s\S]*?>Test page 124<\/a><\/h4>/);
const pageTwoQuery = '?q=Test+page&kind=business&directoryPage=2';
const pageTwo = await visit('/' + pageTwoQuery);
assert.ok(pageTwo.includes('href="/v/hill/guide' + pageTwoQuery.replaceAll('&', '&amp;') + '"'));
db.exec(`SAVEPOINT print_guide;
  UPDATE listings SET profile_json='{"phone":"01234567890","address":"A & B"}' WHERE title='Test page 124';
  INSERT INTO events(village_id,title,location,starts_at,cancelled)
  VALUES (1,'Walk','Park & Ride',datetime('now','+1 hour'),1)`);
const guide = await visit('/guide' + pageTwoQuery, null, 200, true);
assert.match(guide, /Filtered directory[\s\S]*Showing 25-25 of 25[\s\S]*Test page 124[\s\S]*A &amp; B[\s\S]*01234567890/);
assert.match(guide, /Cancelled: Walk[\s\S]*Park &amp; Ride/);
assert.doesNotMatch(guide, /Test page 123|club@example.org|data-recent=|Save this search|<form/);
assert.match(await visit('/guide?q=absent-item'), /No matching listings/);
db.exec('ROLLBACK TO print_guide; RELEASE print_guide');
const listingPath = pageTwo.match(/<h4><a href="\/v\/hill([^"]+)">Test page 124<\/a>/)[1].replaceAll('&amp;', '&');
assert.ok(listingPath.endsWith(pageTwoQuery));
const listingDetail = await visit(listingPath);
const returnPath = '/' + pageTwoQuery + '&returnListing=' + listingPath.split('?')[0].split('/').pop();
assert.ok(listingDetail.includes(`class="back-link" href="/v/hill${returnPath.replaceAll('&', '&amp;')}#directory-return"`));
const restored = await visit(returnPath);
assert.match(restored, /<a id="directory-return" href="[^"]+">Test page 124<\/a>/);
assert.doesNotMatch(restored, /returnListing=/);
assert.match(await visit('/?q=absent&returnListing=99999'), /id="directory-return" tabindex="-1"[\s\S]*remove the search term/);
const closedResults = await visit('/?q=absent&category=Services&open=1');
assert.match(closedResults, /Show all opening times to include closed businesses/);
assert.match(closedResults, /q=absent&amp;category=Services#directory">Show all opening times/);
const allDay = { hours: Object.fromEntries(Array.from({length:7}, (_, i) => [i, {start:'00:00', end:'24:00'}])) };
const setHours = db.prepare('UPDATE listings SET profile_json=?,description=? WHERE title=?');
setHours.run(JSON.stringify(allDay), 'a'.repeat(150) + 'Needle', 'Test page 124');
setHours.run(JSON.stringify({...allDay, exceptions:[{from:'2000-01-01', until:'2099-12-31'}]}), '', 'Test page 123');
const openPages = await visit('/?open=1&q=Test+page');
assert.match(openPages, /Test page 124/);
assert.doesNotMatch(openPages, /Test page 123/);
assert.match(await visit('/?open=1&q=needle'), /Test page 124/);
assert.doesNotMatch(await visit('/?open=1'), /Needle/);
assert.match(await visit('/?q=Test+page&directoryPage=999'), /Showing 25-25 of 25/);
db.exec("UPDATE listings SET title='CAFÉ 50%_offer', pinned=1 WHERE title='Test page 124'");
assert.match(await visit('/?q=caf%C3%A9+50%25_'), /1 result</);
assert.match(await visit('/?q=50%25X'), /0 results</);
assert.match(await visit('/?q=absent'), /Pinned by the village[\s\S]*CAFÉ 50%_offer/);
const dayEvent = db.prepare("INSERT INTO events(village_id,title,starts_at) VALUES(1,?,?)");
for (let i=1; i<=13; i++) dayEvent.run('Busy day '+i, '2092-06-30 23:30:00');
const busyHome = await visit('/?month=2092-07');
assert.match(busyHome, /day=1#agenda" aria-label="1 July 2092, 13 events/);
assert.doesNotMatch(busyHome.split('<aside class="card diary"')[1], /Busy day 13/);
const agenda = await visit('/events?month=2092-07&day=1');
assert.match(agenda, /Busy day 10</);
assert.doesNotMatch(agenda, /Busy day 11</);
assert.match(agenda, /day=1&amp;agendaPage=2#agenda/);
const nextAgenda = await visit('/events?month=2092-07&day=1&agendaPage=2');
assert.match(nextAgenda, /Busy day 11</);
assert.doesNotMatch(nextAgenda, /Busy day 10</);
assert.match(nextAgenda, /Previous events/);
assert.doesNotMatch(await visit('/events?month=2092-06'), /Busy day/);

const requestPage = await (await fetchPreview('/request-village')).text();
assert.ok(requestPage.includes('href="/manage?task=request"'));
assert.ok(requestPage.includes('id="address-preview"'));
const invalidCounty = await fetchPreview('/api/village-requests', {
  method: 'POST', headers: { origin: preview },
  body: new URLSearchParams({ retry: 'inline', name: 'Hill & Dale', email: 'test@example.org' }),
});
const countyRetry = await invalidCounty.text();
assert.ok(countyRetry.includes('href="#county"') && countyRetry.includes('value="Hill &amp; Dale"'));
assert.ok(countyRetry.includes('name="county" aria-invalid="true" aria-describedby="request-error"'));
const badAddress = await fetchPreview('/v/hill/api/auth/request-link?task=listing-2', {
  method: 'POST', headers: { origin: preview }, body: new URLSearchParams({ email: 'a"><b>' }),
});
assert.equal(badAddress.status, 400);
assert.match(badAddress.headers.get('cache-control'), /no-store/);
const emailRetry = await badAddress.text();
assert.match(emailRetry, /action="\/v\/hill\/api\/auth\/request-link\?task=listing-2"/);
assert.match(emailRetry, /value="a&quot;&gt;&lt;b&gt;" aria-invalid="true" aria-describedby="email-error" autofocus/);
assert.match(emailRetry, /id="email-error"[^>]*>[^<]*No link was sent/);
assert.match(emailRetry, /Show me my sign-in link/);
assert.doesNotMatch(emailRetry, /Use the newest link/);
const badJson = await fetchPreview('/api/auth/request-link', {
  method: 'POST', headers: { origin: preview, 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'invalid' }),
});
assert.equal(badJson.status, 400);
assert.deepEqual(await badJson.json(), { error: 'Please enter a valid email address.' });
const requestLogin = await (await fetchPreview('/manage?task=request')).text();
assert.ok(requestLogin.includes('action="/api/auth/request-link?task=request"'));
const requestLink = await fetchPreview('/api/auth/request-link?task=request', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: preview },
  body: JSON.stringify({ email: 'request-task@example.org' }),
});
const requestVerify = new URL((await requestLink.json()).magicLink);
assert.equal(requestVerify.searchParams.get('task'), 'request');
const requestResult = await fetchPreview('/api/auth/verify?task=request', {
  method: 'POST', headers: { origin: preview },
  body: new URLSearchParams({ token: requestVerify.searchParams.get('token') }),
});
assert.equal(requestResult.headers.get('location'), '/request-village');

for (const [task, destination] of [
  ['listing-2', '/listings/2#bookmark'], ['event-1', '/events/1#bookmark'],
  ['review-2', '/listings/2#reviews'], ['join', '/#residency'], ['post', '/post'],
  ['events', '/events/manage'], ['//other.example', '/manage'], ['listing-2/../admin', '/manage'],
]) {
  const query = '?task=' + encodeURIComponent(task);
  const valid = destination !== '/manage';
  const link = await fetchPreview('/v/hill/api/auth/request-link' + query, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: preview },
    body: JSON.stringify({email: 'task' + destination.length + task.replace(/[^a-z0-9]/g, '') + '@example.org'}),
  });
  const verify = new URL((await link.json()).magicLink);
  assert.equal(verify.searchParams.get('task'), valid ? task : null);
  const confirm = await (await fetchPreview(verify.pathname + verify.search)).text();
  assert.ok(confirm.includes('action="/v/hill/api/auth/verify' + (valid ? query : '') + '"'));
  const result = await fetchPreview(verify.pathname + query, {
    method: 'POST', headers: { origin: preview }, body: new URLSearchParams({ token: verify.searchParams.get('token') }),
  });
  // No address here has a display name. Without a valid task, sign-in lands on the name field.
  assert.equal(result.headers.get('location'), '/v/hill' + (valid ? destination : '/manage?account=1#my-account'));
  const expired = await fetchPreview(verify.pathname + verify.search);
  assert.equal(expired.status, 400);
  assert.ok((await expired.text()).includes('href="/v/hill/manage' + (valid ? query : '') + '"'));
}
const fixWebsite = await visit('/submit', { title:'Community & friends', kind:'group', url:'ftp://example.org' });
assert.match(fixWebsite, /href="#url"/);
assert.match(fixWebsite, /value="Community &amp; friends"/);
assert.match(fixWebsite, /id="suggestion-error">Website link must start/);
assert.match(fixWebsite, /value="group" selected/);
for (const [field, page] of [
  ['url', fixWebsite],
  ['title', await visit('/submit', { title: '  ' })],
  ['kind', await visit('/submit', { title: 'Cafe', kind: 'unknown' })],
  ['category', await visit('/submit', { title: 'Cafe', category_id: '-1' })],
]) {
  assert.ok(page.includes(`href="#${field}"`));
  const control = page.match(new RegExp(`<(?:input|select) id="${field}"[^>]*>`))[0];
  assert.match(control, /aria-invalid="true"/);
  assert.ok(control.includes(`aria-describedby="${field === 'category' ? 'category-help ' : ''}suggestion-error"`));
  assert.equal(page.match(/id="suggestion-error"/g)?.length, 1);
}
assert.doesNotMatch(await visit('/submit'), /suggestion-error|aria-invalid="true"/);
const fixProfile = await visit('/submit', { title: 'Cafe', availability: 'unknown' });
assert.match(fixProfile, /href="#profile-details"/);
assert.match(fixProfile, /id="profile-details"[^>]*><p [^>]*id="suggestion-error">Choose how to show your availability/);
console.log('Listing feeds, categories, permissions, profile and recurrence checks passed.');
