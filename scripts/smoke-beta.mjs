import assert from 'node:assert/strict';
import { checkBeta } from './check-beta.mjs';

const seen = [];
const failures = await checkBeta('0.10.0', async (url, options) => {
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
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
console.log('Beta probe failure isolation and destination checks passed.');
