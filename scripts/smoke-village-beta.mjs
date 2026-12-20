import assert from 'node:assert/strict';
import { openBusiness, publicProfile, parseProfile, profileFields } from '../src/worker/lib/profile.js';
import { parseVillageContent, villageNotice } from '../src/worker/lib/village-content.js';

const monday = Date.parse('2026-06-01T12:00:00Z');
const profile = { hours: { 0: { start: '09:00', end: '12:00', second: '14:00', finish: '16:00' } }, links: [] };
const listing = kind => ({ kind, profile_json: JSON.stringify(profile) });
assert.equal(openBusiness(listing('business'), monday), false);
assert.equal(openBusiness(listing('business'), monday + 3600000), true);
assert.equal(openBusiness(listing('group'), monday + 3600000), false);
assert.match(publicProfile(listing('group'), monday), /Next scheduled meeting.*14:00/);
profile.exceptions = [{ from: '2026-06-01', until: '2026-06-01' }];
assert.equal(openBusiness(listing('business'), monday + 3600000), false);
assert.match(publicProfile(listing('group'), monday), /Monday,? 8 Jun/);
const plumber = new URLSearchParams({
  kind: 'business', availability: 'call', start_0: '09:00', end_0: '17:00',
  fromDate_0: '2026-06-01', specialStart_0: '09:00', specialEnd_0: '18:00',
});
assert.match(parseProfile(plumber).error, /public phone number/);
assert.match(profileFields(null, plumber), /value="call" selected/);
plumber.set('phone', '01234 567890');
const onCall = { kind: 'business', profile_json: parseProfile(plumber).json };
assert.equal(openBusiness(onCall, monday), false);
assert.deepEqual(JSON.parse(onCall.profile_json).exceptions, []);
assert.match(publicProfile(onCall, monday), /Call anytime.*tel:01234567890/);
assert.doesNotMatch(publicProfile(onCall, monday), /Open now|Opening hours/);
assert.match(profileFields(onCall.profile_json), /value="call" selected/);
plumber.set('availability', 'flexible');
plumber.delete('phone');
const flexible = { kind: 'business', profile_json: parseProfile(plumber).json };
assert.match(publicProfile(flexible), /No fixed hours/);
assert.equal(openBusiness(flexible, monday), false);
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
form.set('expires', '2026-02-30');
assert.ok(parseVillageContent(form).error);
console.log('Village announcement, open now and weekly schedule checks passed.');
