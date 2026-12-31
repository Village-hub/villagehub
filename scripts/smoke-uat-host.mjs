import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forward } from '../src/uat-host.mjs';
import worker from '../src/worker/index.js';
import { uatOrigin, uatHost } from '../src/worker/lib/uat.js';

const request = (path, options) => new Request(uatOrigin + path, options);
const isolated = req => worker.fetch(req, { DISPLAY_MAGIC_LINKS: '1' });
const blocked = () => assert.fail('Unexpected upstream call');
for (const origin of [null, 'https://villagehub.uk', 'https://example.org']) {
  assert.equal((await forward(request('/manage', {
    method: 'POST', headers: origin ? { origin } : {},
  }), blocked)).status, 403);
}
assert.equal((await forward(new Request('https://villagehub.uk/'), blocked)).status, 403);
const health = await forward(request('/api/health'), isolated);
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
assert.equal(lock.version, version);
assert.equal(lock.packages[''].version, version);
const status = await health.json();
assert.equal(status.ok, true);
assert.equal(status.version, version);
assert.equal(health.headers.get('X-Robots-Tag'), 'noindex, nofollow');
const robots = await forward(request('/robots.txt'), isolated);
assert.equal(await robots.text(), 'User-agent: *\nDisallow: /\n');
assert.equal(await (await isolated(new Request('https://' + uatHost + '/robots.txt'))).text(), 'User-agent: *\nDisallow: /\n');
const publicRobots = await worker.fetch(new Request('https://villagehub.uk/robots.txt'), {
  DEPLOYMENT_ENV: 'production', SESSION_SECRET: 'fixture', SITE_OWNER_EMAILS: 'owner@example.org',
  BREVO_API_KEY: 'fixture', MAIL_FROM: 'test@example.org',
});
assert.match(await publicRobots.text(), /Allow: \/[\s\S]*Sitemap: https:\/\/villagehub.uk\/sitemap.xml/);
const response = await forward(request('/api/auth/logout?test=1', {
  method: 'POST', headers: {
    origin: uatOrigin, cookie: 'vh_session=live; __Host-vh_uat=test', authorization: 'ignored',
  },
}), async req => {
  assert.equal(req.url, 'https://' + uatHost + '/api/auth/logout?test=1');
  assert.equal(req.headers.get('cookie'), 'vh_session=test');
  assert.equal(req.headers.get('authorization'), null);
  assert.equal(req.redirect, 'manual');
  return isolated(req);
});
assert.equal(response.status, 302);
assert.equal(response.headers.get('location'), '/');
assert.match(response.headers.get('set-cookie'), /^__Host-vh_uat=;.*Max-Age=0.*Secure/);
assert.equal((await isolated(request('/api/health'))).status, 503);
console.log('UAT hostname forwarding and session isolation passed.');
