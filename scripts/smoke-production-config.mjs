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
for (const host of ['villagehub.uk', 'tideswell.villagehub.uk']) {
  assert.equal(await status(host, live), 200);
  assert.equal(await status(host, secrets), 503);
  assert.equal(await status(host, { ...live, DISPLAY_MAGIC_LINKS: 'false' }), 503);
  for (const key of Object.keys(secrets)) assert.equal(await status(host, { ...live, [key]: '' }), 503);
}
assert.equal(await status('test.workers.dev', live), 503);
for (const [setting, expected] of [
  [undefined, 'villagehub@proton.me'],
  ['wrong@example.org', 'villagehub@proton.me'],
  ['contact@villagehub.uk', 'contact@villagehub.uk'],
]) {
  const { vars } = productionConfig({ ...ids, PRODUCTION_CONTACT_VERIFIED: setting });
  for (const host of ['villagehub.uk', 'tideswell.villagehub.uk']) {
    const page = await worker.fetch(new Request('https://' + host + '/privacy'), { ...vars, ...secrets });
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes('mailto:' + expected));
  }
}
assert.equal(await status('test.workers.dev', { DISPLAY_MAGIC_LINKS: '1' }), 200);
console.log('Production target and Worker configuration checks passed.');
