import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker/index.js';
import { buildCalendarIcs, buildEventIcs, escapeIcsText } from '../src/worker/lib/ics.js';
import { monthGrid, ukLocalToUtc, utcToUkNaive } from '../src/worker/lib/dates.js';
import { EMAIL_RE, isVillageSlug } from '../src/worker/lib/validate.js';
import { slugFromHostname } from '../src/worker/lib/village.js';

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
  assert.equal(slugFromHostname(slug + '.localhost'), null);
}
assert.equal(slugFromHostname('High-Peak.villagehub.uk.'), 'high-peak');
assert.equal(slugFromHostname('a'.repeat(63) + '.localhost'), 'a'.repeat(63));

const version = JSON.parse(readFileSync('package.json')).version;
const lock = JSON.parse(readFileSync('package-lock.json'));
const health = await worker.fetch(new Request('http://localhost/api/health'), {});
assert.equal((await health.json()).version, version);
assert.equal(lock.version, version);
assert.equal(lock.packages[''].version, version);
console.log('Calendar, validation and version checks passed.');
