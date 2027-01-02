import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const storage = {
  getItem(key) { return this[key] ?? null; },
  setItem(key, value) { this[key] = value; },
  removeItem(key) { delete this[key]; },
};
const control = () => ({ addEventListener(type, fn) { this[type] = fn; } });
function visit(item, sessionStorage = storage) {
  const logout = control(), toggle = control(), clear = control();
  const panel = {
    ...control(), dataset: { recent: '1', item, prefix: '/v/hill' },
    querySelector(selector) {
      return { '[data-switch]': toggle, '[data-clear]': clear, ul: { replaceChildren() {} } }[selector] || {};
    },
  };
  runInNewContext(script, { sessionStorage, window: control(), document: {
    addEventListener() {},
    querySelectorAll(selector) {
      if (selector === 'form[action="/api/auth/logout"]') return [logout];
      return selector === 'details[data-recent]' ? [panel] : [];
    },
  } });
  return { logout, toggle, clear, panel };
}

const key = 'vh-recent:1';
const first = visit('events/1');
assert.equal(storage.getItem(key), null);
await first.toggle.click();
assert.equal(storage[key], 'events/1');
for (let id = 1; id <= 5; id++) visit('listings/' + id);
const last = visit('listings/2');
assert.equal(storage[key], 'listings/2,listings/5,listings/4,listings/3,listings/1');
await last.clear.click();
assert.equal(storage[key], '');
await last.toggle.click();
assert.equal(storage.getItem(key), null);
storage['vh-recent:2'] = 'events/7';
storage.other = 'keep';
await last.toggle.click();
last.logout.submit();
assert.equal(storage.getItem(key), null);
assert.equal(storage.getItem('vh-recent:2'), null);
assert.equal(storage.other, 'keep');
assert.equal(visit('events/1', null).panel.hidden, true);
console.log('Recently viewed tab storage checks passed.');
