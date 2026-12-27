import assert from 'node:assert/strict';
import { invitation } from '../src/worker/lib/invitations.js';
import { readFileSync } from 'node:fs';
import worker from '../src/worker/index.js';
import { buildCalendarIcs, buildEventIcs, escapeIcsText } from '../src/worker/lib/ics.js';
import { ukParts, monthGrid, ukLocalToUtc, utcToUkNaive } from '../src/worker/lib/dates.js';
import { EMAIL_RE, isVillageSlug } from '../src/worker/lib/validate.js';
import { villageAddress, villageHref, villagePath } from '../src/worker/lib/village.js';

import { directoryDetails, scheduleClock, publicProfile, profileFields, parseProfile } from '../src/worker/lib/profile.js';

const social = new URLSearchParams({ mode_0: 'arrange', instagram_url: 'https://instagram.com/test.shop/' });
const savedProfile = parseProfile(social).json;
assert.ok(profileFields(savedProfile).includes('value="https://instagram.com/test.shop/"'));
for (const kind of ['business', 'group']) {
  assert.ok(publicProfile({ kind, profile_json: savedProfile }).includes('href="https://instagram.com/test.shop/"'));
}
for (const bad of ['javascript:alert(1)', 'https://instagram.com@evil.example/shop', 'https://instagram.com.example/shop']) {
  social.set('instagram_url', bad);
  assert.ok(parseProfile(social).error);
  assert.ok(!publicProfile({ profile_json: JSON.stringify({ hours: {}, links: [], instagram: bad }) }).includes('Instagram'));
}
social.set('instagram_url', '');
assert.ok(!publicProfile({ profile_json: parseProfile(social).json }).includes('Instagram'));

const shop = { kind: 'business', profile_json: JSON.stringify({
  hours: { 0: { start: '09:00', end: '10:00' } }, links: [],
}) };
for (const [date, expected] of [
  ['2026-07-06T08:00Z', true], ['2026-07-06T09:00Z', false],
  ['2026-12-07T08:59Z', false], ['2026-12-07T09:00Z', true], ['2026-12-08T09:00Z', false],
]) assert.equal(publicProfile(shop, Date.parse(date)).includes('Open now'), expected, date);

const title = 'a'.repeat(66) + '🎵 Café 東京'.repeat(20) + ', hall;\nnext';
const event = { title, uid: 'test', startsAtUtc: '2026-07-01 19:00:00' };
for (const text of [buildEventIcs(event), buildCalendarIcs({ events: [event], calendarName: title })]) {
  for (const line of text.split('\r\n')) {
    assert.ok(Buffer.byteLength(line) <= 75);
    assert.ok(line.isWellFormed());
  }
  assert.ok(text.replaceAll('\r\n ', '').includes('SUMMARY:' + escapeIcsText(title) + '\r\n'));
}
assert.equal(escapeIcsText('a,b;c\\d\r\ne'), 'a\\,b\\;c\\\\d\\ne');
assert.equal(monthGrid(2024, 2).flat().filter(Boolean).length, 29);
assert.equal(monthGrid(2026, 6)[0][0].day, 1);
assert.equal(ukLocalToUtc('2026-07-01T00:00'), '2026-06-30 23:00:00');
assert.equal(utcToUkNaive('2026-12-15 00:00:00'), '2026-12-15T00:00');
assert.ok(EMAIL_RE.test('test+club@example.org'));
assert.ok(!EMAIL_RE.test('a b@example.org'));
for (const slug of ['www', '-bad', 'two.parts', 'a'.repeat(64)]) {
  assert.equal(isVillageSlug(slug), false);
  assert.equal(villageAddress('/derbyshire/' + slug), null);
  assert.equal(villageAddress('/v/' + slug), null);
}
// Village addresses: /<county>/<place> for a county on the list, or /v/<slug>. Nothing else.
assert.deepEqual(villageAddress('/derbyshire/tideswell/events/1'), { county: 'derbyshire', place: 'tideswell', prefix: '/derbyshire/tideswell' });
assert.deepEqual(villageAddress('/v/high-peak'), { slug: 'high-peak', prefix: '/v/high-peak' });
for (const path of ['/', '/derbyshire', '/derbyshire/', '/Derbyshire/tideswell', '/atlantis/tideswell', '/manage/tideswell',
  '/api/manage', '/v', '/derbyshire/Tideswell', '//derbyshire/tideswell']) assert.equal(villageAddress(path), null, path);
assert.equal(villagePath({ slug: 'newton-cheshire', county: 'cheshire', place: 'newton' }), '/cheshire/newton');
assert.equal(villagePath({ slug: 'hill', county: '', place: '' }), '/v/hill');
assert.equal(villagePath('hill'), '/v/hill');
assert.equal(villageHref({ slug: 'tideswell', county: 'derbyshire', place: 'tideswell' }, null, {}), 'https://villagehub.uk/derbyshire/tideswell');
assert.equal(villageHref('hill', null, { VILLAGE_DOMAIN: 'Example.net' }), 'https://example.net/v/hill');

assert.equal(ukLocalToUtc('2026-02-29T12:00'), '');
assert.equal(ukLocalToUtc('2026-03-29T01:30'), '');
assert.equal(ukLocalToUtc('2026-03-29T02:30'), '2026-03-29 01:30:00');
const nonPost = await worker.fetch(new Request('http://localhost/api/auth/request-link', { method: 'OPTIONS' }), {});
assert.equal(nonPost.status, 405);
assert.equal(nonPost.headers.get('Allow'), 'POST');

const version = JSON.parse(readFileSync('package.json')).version;
const lock = JSON.parse(readFileSync('package-lock.json'));
const health = await worker.fetch(new Request('http://localhost/api/health'), {});
assert.equal((await health.json()).version, version);
assert.equal(lock.version, version);
assert.equal(lock.packages[''].version, version);
const production = { DEPLOYMENT_ENV: 'production' };
const listing = { id: 45, status: 'published', title: 'Club </textarea>&', contact_email: 'secret@example.org' };
const invite = invitation(production, listing, true);
assert.match(invite, /https:\/\/villagehub.uk\/manage\?claim=45/);
assert.match(invite, /mailto:\?subject=/);
assert.doesNotMatch(invite, /secret|token=|Club <\/textarea>/);
assert.doesNotMatch(invitation({}, listing, true), /mailto:|https:/);
for (const fields of [{ archived_at: 'yesterday' }, { status: 'pending' }, { owner_user_id: 3 }]) {
  assert.equal(invitation(production, { ...listing, ...fields }, true), '');
}
const coOwner = invitation(production, { ...listing, owner_user_id: 3 }, false);
assert.match(coOwner, /Invite a co-owner/);
assert.doesNotMatch(coOwner, /claim=|secret/);
console.log('Calendar, invitation, validation and version checks passed.');

const split = new URLSearchParams({
  address: 'Hall & Garden', postcode: 'sk17 8aa', start_0: '09:00', end_0: '12:00',
  second_0: '14:00', finish_0: '18:00', fromDate_0: '2027-06-14', toDate_0: '2027-06-16',
  fromDate_1: '2027-06-21', specialStart_1: '08:00', specialEnd_1: '10:00',
});
const venue = { profile_json: parseProfile(split).json };
const cardAt = date => directoryDetails(venue, scheduleClock(Date.parse(date + 'T13:00Z')));
assert.match(cardAt('2027-06-14'), /closure-badge/);
assert.match(cardAt('2027-06-16'), /closure-badge/);
assert.doesNotMatch(cardAt('2027-06-17'), /closure-badge/);
const at = stamp => publicProfile(venue, Date.parse(stamp + 'Z'));
assert.match(at('2027-06-07T13:00'), /Open now · Closes at 18:00/);
assert.match(at('2027-06-07T10:30'), /Closes in 30 minutes/);
assert.match(at('2027-06-07T16:59'), /Closes in 1 minute</);
assert.match(at('2027-06-07T11:00'), /Opens today at 14:00/);
assert.match(at('2027-06-06T15:00'), /Opens tomorrow at 09:00/);
assert.doesNotMatch(at('2027-06-13T15:00'), /Opens tomorrow/);
assert.match(at('2027-06-20T15:00'), /Opens tomorrow at 08:00/);
assert.doesNotMatch(at('2027-06-07T12:00'), /Open now/);
assert.match(at('2027-06-14T13:00'), /Closed today · Temporarily closed through 16\/06\/2027/);
assert.doesNotMatch(at('2027-06-14T13:00'), /Open now/);
assert.match(at('2027-06-21T07:30'), /Open now/);
assert.doesNotMatch(at('2027-06-21T13:00'), /Open now/);
assert.match(at('2027-06-21T13:00'), /Hall%20%26%20Garden%2C%20SK17%208AA/);
assert.match(profileFields(venue.profile_json), /value="14:00"/);
split.set('fromDate_1','2027-06-15');
assert.ok(parseProfile(split).error);
split.set('fromDate_1','2027-06-21');
split.set('second_0','11:00');
assert.ok(parseProfile(split).error);

// Check every day, both sides of the UK clock changes, summer midnight
// rollover and a year of Intl fallback on each side of the shortcut.
const londonCheck = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
for (let day = Date.UTC(2024, 0, 1); day < Date.UTC(2030, 0, 1); day += 86400000) {
  for (const minute of [59, 60, 1380]) {
    const instant = day + minute * 60000;
    const expected = Object.fromEntries(londonCheck.formatToParts(instant).map(p => [p.type, p.value]));
    assert.deepEqual(ukParts(instant), {
      year: +expected.year, month: +expected.month, day: +expected.day,
      weekday: expected.weekday, hour: +expected.hour, minute: +expected.minute,
    }, new Date(instant).toISOString());
  }
}

// Similar-name check for new villages: lookalikes wait for review, different places do not.
const { similarNames, similarVillage } = await import('../src/worker/lib/similar.js');
for (const [a, b, expected] of [
  ['Tideswell', 'tideswell', true], ['Tideswell', 'Tideswel', true], ['Tideswell', 'The Village of Tideswell', true],
  ['Tideswell', 'Tideswell Moor', true], ["St Mary's", 'Saint Marys', true],
  ['Tideswell', 'Litton', false], ['Eyam', 'Elam', false], ['Great Hucklow', 'Little Hucklow', false], ['', 'Tideswell', false],
]) assert.equal(similarNames(a, b), expected, `${a} / ${b}`);
const known = [{ slug: 'tideswell', name: 'Tideswell' }];
assert.equal(similarVillage(known, 'New Place', 'tideswell-2')?.slug, 'tideswell');
assert.equal(similarVillage(known, 'Bakewell', 'bakewell'), null);
// Within a county: the same name elsewhere is a different place, and a village with no county matches anywhere.
const placed = [{ slug: 'newton', name: 'Newton', county: 'cheshire', place: 'newton' }];
assert.equal(similarVillage(placed, 'Newton', 'newton', 'derbyshire'), null);
assert.equal(similarVillage(placed, 'Newton', 'newton', 'cheshire')?.slug, 'newton');
assert.equal(similarVillage(known, 'Tideswell', 'tideswell', 'cheshire')?.slug, 'tideswell');

// The fixed county list: 95 unique slugs that are valid path labels and clear of reserved words.
const { COUNTIES, countyBySlug, countyName, countyOptions } = await import('../src/worker/lib/counties.js');
assert.equal(COUNTIES.length, 95);
assert.equal(new Set(COUNTIES.map(c => c.slug)).size, 95);
for (const c of COUNTIES) assert.match(c.slug, /^[a-z]+(-[a-z]+)*$/, c.slug);
for (const word of ['api', 'manage', 'privacy', 'request-village', 'img', 'v', 'www']) assert.equal(countyBySlug(word), null, word);
assert.deepEqual(countyBySlug(' Derbyshire '), { slug: 'derbyshire', name: 'Derbyshire', nation: 'England' });
assert.equal(countyName('east-riding-of-yorkshire'), 'East Riding of Yorkshire');
assert.equal(countyName(''), '');
assert.equal(countyName('inverness-shire'), 'Inverness-shire');
assert.equal(countyBySlug('highland'), null);
assert.equal(countyName('derry'), 'Derry');
assert.ok(countyOptions('fife').includes('<option value="fife" selected>Fife</option>'));
