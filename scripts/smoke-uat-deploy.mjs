import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTarget, probe } from './deploy-uat.mjs';

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^[ \t]*\/\/.*$/gm, ''));
const env = {
  GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/uat', GITHUB_SHA: 'a'.repeat(40),
  CLOUDFLARE_ACCOUNT_ID: '7e9712b093e47cc6feeb47798b0084d3', CLOUDFLARE_API_TOKEN: 'fixture',
};
const db = { name: 'village-hub-db', uuid: config.d1_databases[0].database_id };
const bindings = [{ name: 'DB', id: db.uuid }, { name: 'DISPLAY_MAGIC_LINKS' }];
validateTarget(env, config, db, { bindings });
assert.throws(() => validateTarget(env, { ...config, r2_buckets: [] }, db, { bindings }));
for (const change of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REF: 'refs/heads/main' },
  { GITHUB_SHA: '' }, { CLOUDFLARE_ACCOUNT_ID: 'wrong' }, { CLOUDFLARE_API_TOKEN: '' }]) {
  assert.throws(() => validateTarget({ ...env, ...change }, config, db, { bindings }));
}
assert.throws(() => validateTarget(env, { ...config, routes: ['example.org/*'] }, db, { bindings }));
assert.throws(() => validateTarget(env, config, { ...db, uuid: 'wrong' }, { bindings }));
for (const invalid of [bindings.slice(1), bindings.slice(0, 1), [...bindings, { name: 'BREVO_API_KEY' }]]) {
  assert.throws(() => validateTarget(env, config, db, { bindings: invalid }));
}
const request = html => async url => url.endsWith('/api/health')
  ? Response.json({ ok: true, version: 'test' }) : new Response(html);
await probe('test', request('<a href="/derbyshire/tideswell">Tideswell</a><a href="/derbyshire/tideswell/events">Events</a>'));
await assert.rejects(probe('wrong', request('')), /Version mismatch/);
await assert.rejects(probe('test', request('Search for Tideswell')), /village link/);
console.log('UAT branch, binding, credential separation and deployment probes passed.');
