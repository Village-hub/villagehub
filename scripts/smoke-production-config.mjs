import assert from 'node:assert/strict';
import { productionConfig, argumentsFor } from './production.mjs';
import worker from '../src/worker/index.js';

const ids = {
  UAT_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_ACCOUNT_ID: 'b'.repeat(32),
  PRODUCTION_DATABASE_ID: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
};
assert.throws(() => productionConfig({}));
assert.throws(() => productionConfig({ ...ids, UAT_ACCOUNT_ID: ids.CLOUDFLARE_ACCOUNT_ID }));
assert.throws(() => productionConfig({ ...ids, PRODUCTION_DATABASE_ID: '0019513E-805A-4114-9697-EC0358825094' }));
const config = productionConfig(ids);
assert.equal(config.main, './src/worker/entry.js');
assert.deepEqual(config.triggers.crons, []);
assert.equal(config.vars.WEEKLY_DIGESTS, '0');
assert.deepEqual(productionConfig({ ...ids, ENABLE_WEEKLY_DIGESTS: '1' }).triggers.crons, ['0-45/5 8 * * MON']);
assert.deepEqual(config.images, { binding: 'IMAGES' });
assert.deepEqual(config.r2_buckets, [{ binding: 'COVERS', bucket_name: 'village-hub-production-covers' }]);
assert.deepEqual(config.observability, { enabled: false });
assert.deepEqual(productionConfig({ ...ids, PRODUCTION_OBSERVABILITY: 'live' }).observability, {
  enabled: true,
  logs: { enabled: true, invocation_logs: false, persist: false },
  traces: { enabled: false },
});
assert.equal(config.d1_databases[0].database_id, ids.PRODUCTION_DATABASE_ID);
assert.equal(config.account_id, ids.CLOUDFLARE_ACCOUNT_ID);
assert.equal(config.workers_dev, false);
assert.equal(config.preview_urls, false);
assert.throws(() => argumentsFor('secret', 'DISPLAY_MAGIC_LINKS'));
assert.throws(() => argumentsFor('unknown'));
assert.ok(argumentsFor('seed').includes('--file=./seed-production.sql'));

const secrets = { SESSION_SECRET: 'test', SITE_OWNER_EMAILS: 'test@example.org',
  MAIL_FROM: 'test@example.org', BREVO_API_KEY: 'test' };
const live = { ...config.vars, ...secrets };
const status = async (host, env) =>
  (await worker.fetch(new Request('https://' + host + '/api/health'), env)).status;
for (const host of ['villagehub.uk']) {
  assert.equal(await status(host, live), 200);
  const http = 'http://' + host;
  for (const method of ['GET', 'HEAD']) {
    const redirect = await worker.fetch(new Request(http + '/?q=Tideswell', { method }), live);
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get('location'), 'https://' + host + '/?q=Tideswell');
    assert.equal(redirect.headers.has('strict-transport-security'), false);
  }
  for (const request of [new Request(http + '/api/auth/verify?token=fixture'),
    new Request(http + '/submit', { method: 'POST' })]) {
    const blocked = await worker.fetch(request, live);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.has('location'), false);
    assert.ok(!(await blocked.text()).includes('fixture'));
  }
  const policy = await worker.fetch(new Request('https://' + host + '/.well-known/security.txt'), live);
  assert.equal(policy.status, 200);
  assert.equal(policy.headers.get('strict-transport-security'), 'max-age=86400');
  assert.equal(policy.headers.get('content-type'), 'text/plain; charset=utf-8');
  const content = await policy.text();
  assert.match(content, /^Contact: mailto:contact@villagehub\.uk$/m);
  assert.ok(Date.parse(content.match(/^Expires: (.+)$/m)[1]) > Date.now(), 'Renew security.txt');
  assert.equal(await status(host, secrets), 503);
  assert.equal(await status(host, { ...live, DISPLAY_MAGIC_LINKS: 'false' }), 503);
  for (const key of Object.keys(secrets)) assert.equal(await status(host, { ...live, [key]: '' }), 503);
}
// Village subdomains are retired: nothing is served there, and the configuration guard still applies.
assert.equal(await status('tideswell.villagehub.uk', live), 404);
assert.equal(await status('tideswell.villagehub.uk', secrets), 503);
assert.equal(await status('www.villagehub.uk', live), 200);
assert.equal(await status('test.workers.dev', live), 503);
assert.equal((await worker.fetch(new Request('http://localhost/api/health'), {})).status, 200);
for (const [setting, expected] of [
  [undefined, 'contact@villagehub.uk'],
  ['unknown', 'contact@villagehub.uk'],
  ['proton', 'villagehub@proton.me'],
]) {
  const { vars } = productionConfig({ ...ids, PRODUCTION_CONTACT_ROLLBACK: setting });
  for (const host of ['villagehub.uk']) {
    const page = await worker.fetch(new Request('https://' + host + '/privacy'), { ...vars, ...secrets });
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes('mailto:' + expected));
  }
}
assert.equal(await status('test.workers.dev', { DISPLAY_MAGIC_LINKS: '1' }), 200);
console.log('Production target and Worker configuration checks passed.');
