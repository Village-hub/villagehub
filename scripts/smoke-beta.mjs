import assert from 'node:assert/strict';
import { checkBeta } from './check-beta.mjs';
import { verifyDeployment } from './verify-deployment.mjs';

const seen = [];
const failures = await checkBeta('0.10.0', async (url, options) => {
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
  seen.push(url);
  if (url.endsWith('/api/health')) return Response.json({ ok: true, version: 'old' });
  if (url.endsWith('/feed')) throw Error('private details');
  if (url.endsWith('/sitemap.xml')) return new Response('https://villagehub.uk/derbyshire/tideswell');
  if (url.includes('?q=')) return new Response('href="/derbyshire/tideswell"');
  return new Response('<a href="https://example.org/listings/7">External</a>');
});
assert.equal(seen.length, 7);
assert.equal(failures.length, 6);
assert.ok(failures.includes('RSS'));
assert.ok(failures.includes('public listing link'));
assert.ok(failures.every(name => !name.includes('private details')));
assert.equal(seen.at(-1), 'https://villagehub.uk/sitemap.xml');
const waits = [];
const wait = async ms => waits.push(ms);
await verifyDeployment(async () => {}, wait);
assert.deepEqual(waits, []);
let attempts = 0;
await verifyDeployment(async () => {
  if (++attempts < 5) throw Error('Old Worker still responding');
}, wait);
assert.equal(attempts, 5);
assert.deepEqual(waits, [5000, 10000, 15000, 20000]);
attempts = 0;
waits.length = 0;
await assert.rejects(verifyDeployment(async () => {
  throw Error(++attempts === 7 ? 'Missing public listing' : 'Version mismatch');
}, wait), /Missing public listing/);
assert.equal(attempts, 7);
assert.deepEqual(waits, [5000, 10000, 15000, 20000, 30000, 40000]);
console.log('Beta probe isolation, destination and deployment retry checks passed.');
