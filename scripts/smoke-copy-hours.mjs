import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { profileFields, parseProfile } from '../src/worker/lib/profile.js';

const html = profileFields(null);
const buttons = [...html.matchAll(/type="button" hidden data-copy-hours="(\d)">Copy (\w+)’s hours/g)];
assert.deepEqual(buttons.map(match => match[2]), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
const elements = {};
for (const [, name] of html.matchAll(/name="(\w+_\d+)"/g)) elements[name] = { value: '' };
const rows = buttons.map(([, copyHours]) => {
  const details = {};
  const row = { dispatchEvent(event) {
    assert.equal(event.type, 'input');
    assert.ok(event.bubbles);
    this.input();
  }, querySelector: () => details, addEventListener(type, fn) { this[type] = fn; } };
  return { dataset: { copyHours }, form: { elements }, nextElementSibling: {}, details,
    closest: () => row, addEventListener(type, fn) { this[type] = fn; } };
});
runInNewContext(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), {
  Event,
  document: { addEventListener() {}, querySelectorAll: selector => selector === 'button[data-copy-hours]' ? rows : [] }
});
elements.start_1.value = '08:00';
rows[0].click();
assert.equal(elements.start_1.value, '08:00', 'An empty day must not erase existing hours');
elements.start_0.value = '09:00';
elements.end_0.value = '12:00';
elements.second_0.value = '14:00';
elements.finish_0.value = '17:00';
for (const row of rows) {
  assert.equal(row.hidden, false);
  row.click();
  assert.equal(row.details.open, true);
}
const readHours = () => JSON.parse(parseProfile({ get: name => elements[name]?.value }).json).hours;
assert.deepEqual(readHours()[6], readHours()[0]);
for (const mode of ['closed', 'arrange']) {
  elements.mode_0.value = mode;
  for (const key of ['start_0', 'end_0', 'second_0', 'finish_0']) elements[key].value = '';
  rows[0].click();
  assert.equal(rows[0].details.open, false);
  assert.deepEqual(readHours()[1], { mode });
  assert.equal(readHours()[2].start, '09:00');
}
console.log('Weekly hours copy checks passed.');
