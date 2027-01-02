import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { directoryQueries } from '../src/worker/lib/db.js';
import { directoryDetails, scheduleClock, publicProfile, parseProfile, profileFields, listingSummary } from '../src/worker/lib/profile.js';
import { parseVillageContent, villageNotice } from '../src/worker/lib/village-content.js';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(name => name.endsWith('.sql')).sort()) {
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
db.exec(`INSERT INTO villages(slug,name) VALUES('hill','Hill');
  INSERT INTO listings(village_id,title,status) VALUES(1,'Shop','published')`);
function openBusinessAt(now) {
  const clock = scheduleClock(now);
  return listing => {
    db.prepare('UPDATE listings SET kind=?,profile_json=?').run(listing.kind, listing.profile_json);
    const [query] = directoryQueries(1, {clock, size:24, page:1});
    return Boolean(db.prepare(query.sql).get(...query.params));
  };
}
const monday = Date.parse('2026-06-01T12:00:00Z');
const card = profile => directoryDetails({ kind: 'business', profile_json: JSON.stringify(profile), contact_email: 'private@example.org' }, scheduleClock(monday));
assert.match(card({}), /Hours unknown/);
assert.doesNotMatch(card({}), /private@example.org/);
assert.match(card({ availability: 'call' }), /On call/);
assert.match(card({ hours: { 0: { start: '09:00', end: '17:00' } } }), /Open now/);
assert.match(card({ exceptions: [{ from: '2026-06-01', until: '2026-06-01' }] }), /Closed today/);
const shifts = { kind: 'business', profile_json: JSON.stringify({
  hours: { 0: { start: '09:00', end: '13:00', second: '14:00', finish: '17:00' } },
  exceptions: [{ from: '2026-06-08', until: '2026-06-08' }],
}) };
assert.equal(openBusinessAt(monday)(shifts), false); // 13:00 BST
assert.equal(openBusinessAt(monday + 3600000)(shifts), true);
assert.equal(openBusinessAt(Date.parse('2026-06-08T13:00Z'))(shifts), false);
assert.equal(openBusinessAt(Date.parse('2026-06-01T23:00Z'))(shifts), false);
const contacts = new URLSearchParams({
  start_4: '12:00', end_4: '00:00', start_5: '12:00', end_5: '15:00', second_5: '17:00', finish_5: '00:00',
  phone: '01234 567890', facebook_url: 'https://www.facebook.com/example',
  instagram_url: 'https://instagram.com/example/', label_0: 'News & photos', link_0: 'https://example.org/news'
});
for (const kind of ['business', 'group']) {
  contacts.set('kind', kind);
  const saved = parseProfile(contacts);
  assert.equal(saved.error, undefined);
  const editor = profileFields(saved.json);
  assert.match(editor, /name="end_4" value="00:00"/);
  assert.match(editor, /name="finish_5" value="00:00"/);
  const page = listingSummary({ kind, title: 'Example', profile_json: saved.json, url: 'https://example.org', contact_email: 'private@example.org' }, { name: 'Hill' });
  assert.match(page, /tel:01234567890.*Visit website.*facebook\.com\/example.*instagram\.com\/example.*News &amp; photos/);
  assert.ok(page.indexOf('Contact and links') < page.indexOf('<details'));
  assert.match(page, /Friday · 12:00-24:00/);
  assert.doesNotMatch(page, /private@example/);
}
const profile = { hours: { 0: { start: '09:00', end: '12:00', second: '14:00', finish: '16:00' } }, links: [] };
const listing = kind => ({ kind, profile_json: JSON.stringify(profile) });
assert.equal(openBusinessAt(monday)(listing('business')), false);
assert.equal(openBusinessAt(monday + 3600000)(listing('business')), true);
assert.equal(openBusinessAt(monday + 3600000)(listing('group')), false);
assert.match(publicProfile(listing('group'), monday), /Next scheduled meeting.*14:00/);
const meetingCard = (offset = 0) => directoryDetails(listing('group'), scheduleClock(monday + offset * 3600000));
assert.match(meetingCard(), /Meets today at 14:00/);
assert.match(meetingCard(1), /Meeting now/);
assert.match(meetingCard(4), /Finished today.*2026-06-08T09:00/);
assert.match(meetingCard(24), /Next scheduled meeting.*2026-06-08T09:00/);
profile.exceptions = [{ from: '2026-06-01', until: '2026-06-01' }];
assert.equal(openBusinessAt(monday + 3600000)(listing('business')), false);
assert.match(publicProfile(listing('group'), monday), /Monday,? 8 Jun/);
assert.match(meetingCard(), /No meeting today.*2026-06-08T09:00/);
const plumber = new URLSearchParams({
  kind: 'business', availability: 'call', start_0: '09:00', end_0: '17:00',
  fromDate_0: '2026-06-01', specialStart_0: '09:00', specialEnd_0: '18:00',
});
assert.match(parseProfile(plumber).error, /public phone number/);
assert.match(profileFields(null, plumber), /value="call" selected/);
plumber.set('phone', '01234 567890');
const onCall = { kind: 'business', profile_json: parseProfile(plumber).json };
assert.equal(openBusinessAt(monday)(onCall), false);
assert.deepEqual(JSON.parse(onCall.profile_json).exceptions, []);
assert.match(publicProfile(onCall, monday), /Call anytime.*tel:01234567890/);
assert.doesNotMatch(publicProfile(onCall, monday), /Open now|Opening hours/);
assert.match(profileFields(onCall.profile_json), /value="call" selected/);
plumber.set('availability', 'flexible');
plumber.delete('phone');
const flexible = { kind: 'business', profile_json: parseProfile(plumber).json };
assert.match(publicProfile(flexible), /No fixed hours/);
assert.equal(openBusinessAt(monday)(flexible), false);
plumber.set('availability', 'events');
assert.ok(parseProfile(plumber).error);
const club = parseProfile(new URLSearchParams({ kind: 'group', group_schedule: 'events' }));
assert.equal(JSON.parse(club.json).availability, 'events');
assert.doesNotMatch(publicProfile({ kind: 'group', profile_json: club.json }), /Opening hours|Meeting times/);
assert.match(profileFields(listing('group').profile_json), /value="regular" selected>Show weekly/);
const form = new URLSearchParams({ announcement: '<test>', expires: '2026-06-01' });
const { content } = parseVillageContent(form);
assert.match(villageNotice(content, Date.parse('2026-06-01T22:59Z')), /&lt;test&gt;/);
assert.equal(villageNotice(content, Date.parse('2026-06-01T23:00Z')), '');
const notice = villageNotice({
  announcement: 'Go here: www.google.com, (https://example.org/Food_(festival)).\nSee http://example.org/?a=1&b=2!'
});
assert.ok(notice.includes('Go here: <a href="https://www.google.com">www.google.com</a>, '));
assert.ok(notice.includes('(<a href="https://example.org/Food_(festival)">https://example.org/Food_(festival)</a>).\n'));
assert.ok(notice.includes('<a href="http://example.org/?a=1&amp;b=2">http://example.org/?a=1&amp;b=2</a>!'));
const plain = villageNotice({ announcement: '<script>alert(1)</script> javascript:alert(1) me@www.example.org https://bad@other.org https://%' });
assert.doesNotMatch(plain, /<script|<a /);
assert.match(plain, /&lt;script&gt;/);
form.set('expires', '2026-02-30');
assert.ok(parseVillageContent(form).error);
console.log('Village announcement, open now and weekly schedule checks passed.');
