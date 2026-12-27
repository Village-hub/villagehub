import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import decodeWebP, { init } from '@jsquash/webp/decode.js';
import worker from '../src/worker/index.js';
import { createSession } from '../src/worker/lib/auth.js';
import { reserveCover, beginCover } from '../src/worker/lib/db.js';
import { validCover, decodeImage, readImage } from '../src/worker/lib/cover-image.js';
import { compress } from '../public/cover-preview/resize.mjs';

init(new WebAssembly.Module(readFileSync('node_modules/@jsquash/webp/codec/dec/webp_dec.wasm')));
async function decode(input, width, height) {
  const pixels = await decodeWebP(input);
  return pixels.width === width && pixels.height === height;
}
const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()) {
  if (file.startsWith('0021')) db.exec(`
    INSERT INTO users(email) VALUES('owner@example.org'),('other@example.org'),('co@example.org');
    INSERT INTO villages(slug,name) VALUES('hill','Hill'),('vale','Vale');
    INSERT INTO listings(village_id,title,kind,status,owner_user_id)
      VALUES(1,'Cafe','business','published',1),(1,'Club','group','published',1);
    INSERT INTO listing_owners(listing_id,user_id) VALUES(1,1),(2,1),(2,3);`);
  db.exec(readFileSync('migrations/' + file, 'utf8'));
}
const objects = new Map();
let gets = 0, puts = 0;
const env = { SESSION_SECRET: 'cover-test', decodeCover: decode,
  COVERS: {
    put(key, bytes) { puts++; objects.set(key, bytes); },
    get(key) { gets++; return { body: objects.get(key) }; },
    delete(key) { objects.delete(key); },
  },
  DB: { batch: statements => statements.map(stmt => stmt.all()), prepare(sql) {
    const stmt = db.prepare(sql);
    return { bind: (...args) => ({
      first: () => stmt.get(...args), all: () => ({ results: stmt.all(...args) }),
      run: () => ({ meta: stmt.run(...args) }),
    }) };
  } },
};
const origin = 'https://village-hub.askewholdings.workers.dev';
const hour = Date.parse('2090-06-01T00:00Z');
const attempt = t => beginCover(env,1,'hill',{uid:1,email:'owner@example.org'},null,0,t);
for (let i=0; i<60; i++) assert.equal(await attempt(hour+i*10000),'allowed');
assert.equal(await attempt(hour+600000),'limited');
assert.equal(db.prepare("SELECT count FROM rate_limits WHERE bucket='cover-global'").get().count,60);
db.exec("UPDATE rate_limits SET count=150 WHERE bucket='cover-global'");
assert.equal(await attempt(hour+3600000),'limited');
db.exec('UPDATE listings SET cover_attempt=NULL');
const session = async (name, id) => 'vh_session=' + (await createSession(env, name + '@example.org', id)).value;
const owner = await session('owner', 1), other = await session('other', 2), co = await session('co', 3);
const image = (width = 640, height = 360) => sharp({ create: { width, height, channels: 3, background: 'green' } });
const bytes = await image().webp().toBuffer();
const chunks = (parts, length) => readImage({
  headers: new Headers({ 'content-type': 'image/webp', ...(length ? { 'content-length': length } : {}) }),
  body: new ReadableStream({ start(controller) {
    for (const part of parts) controller.enqueue(new Uint8Array(part));
    controller.close();
  } }),
});
assert.deepEqual(await chunks([bytes.subarray(0, 27), bytes.subarray(27)]), new Uint8Array(bytes));
assert.equal(await chunks([bytes, bytes], bytes.length), null);
assert.equal(await chunks([bytes], bytes.length + 1), null);
assert.equal(await chunks([bytes, Buffer.alloc(250000)]), null);
const images = {
  input(stream) {
    return {
      transform(options) {
        assert.deepEqual(options, { width: 16, height: 9, fit: 'scale-down' });
        return this;
      },
      async output({ format }) {
        assert.equal(format, 'image/png');
        const png = await sharp(await new Response(stream).arrayBuffer()).resize(16, 9).png().toBuffer();
        return { response: () => new Response(png) };
      },
    };
  },
};
assert.equal(await validCover(bytes, input => decodeImage(images, input)), true);
assert.equal(await validCover(bytes, input => decodeImage({
  input: () => ({ transform() { return this; }, output: () => ({ response: () => new Response('bad') }) }),
}, input)), false);
assert.equal(await validCover(bytes, async () => false), false);
// Reproduce a browser adding an sRGB colour profile to the canvas export.
const profiled = await image().withIccProfile('srgb').webp().toBuffer();
assert.equal(profiled.toString('ascii', 30, 34), 'ICCP');
assert.equal(await validCover(profiled, decode), false);
const canvas = { toBlob: (done, type) => done(new Blob([profiled], { type })) };
const exported = await compress(canvas);
assert.equal(exported.type, 'image/webp');
assert.equal(await validCover(new Uint8Array(await exported.arrayBuffer()), decode), true);
const post = (cookie, id = 1, version = 'none', body = bytes, headers = {}) =>
  worker.fetch(new Request(origin + '/api/covers/hill/' + id, {
    method: body ? 'POST' : 'DELETE', body, headers: { origin, cookie, 'content-type': 'image/webp',
      'x-cover-alt': encodeURIComponent('Café <test>'), 'x-cover-version': version, 'x-cover-rights': 'yes', ...headers },
  }), env);
const get = (path, cookie = '', headers = {}) =>
  worker.fetch(new Request(origin + path, { headers: { cookie, ...headers } }), env);
const key = () => db.prepare('SELECT cover_key FROM listings WHERE id=1').get().cover_key;
const url = k => '/api/covers/hill/1?v=' + k;
for (const bad of [await image().png().toBuffer(), await image(656, 369).webp().toBuffer(), await image(800, 450).webp().toBuffer(),
  await image(64, 64).webp().toBuffer(), await image().withMetadata().webp().toBuffer(),
  bytes.subarray(0, 35), Buffer.concat([bytes, bytes])]) assert.equal(await validCover(bad, decode), false);
const publicPage = await (await get('/v/hill/listings/1', owner)).text();
assert.match(publicPage, /href="\/v\/hill\/#directory">Directory/);
assert.match(publicPage, /aria-current="page">Cafe/);
assert.match(publicPage, /href="\/v\/hill\/manage\?listings=hill&amp;edit=1">Manage page/);
assert.doesNotMatch(publicPage, /type="file"|Add cover photo/);
assert.doesNotMatch(await (await get('/v/hill/listings/1', other)).text(), /Manage page|type="file"/);
const edit = '/v/hill/manage?listings=hill&edit=1';
const dashboard = await (await get('/manage?section=business', owner)).text();
assert.match(dashboard, /<section class="card" id="owned-pages">/);
assert.match(dashboard, /href="\/v\/hill\/manage\?listings=hill&amp;edit=1">Manage page/);
assert.match(dashboard, /href="\/v\/hill\/listings\/2">View public page/);
const editing = await (await get(edit, owner)).text();
assert.match(editing, /href="\/v\/hill\/listings\/1">View public page/);
assert.match(editing, /href="\/v\/hill\/manage\?section=business#owned-pages">My businesses and groups/);
assert.match(editing, /href="\/v\/hill\/manage\?listings=hill&amp;edit=1&amp;tab=cover"/);
assert.match(await (await get(edit + '&tab=cover', owner)).text(), /Add cover photo/);
assert.match(await (await get('/v/hill/manage?listings=hill&edit=2&tab=cover', co)).text(), /Add cover photo/);
assert.equal((await get(edit + '&tab=cover', other)).status, 302);
assert.equal((await get('/v/vale/manage?listings=hill&edit=1&tab=cover', owner)).status, 302);
assert.equal((await post(other)).status, 403);
assert.equal((await post(await session('owner', 9001))).status, 403);
assert.equal(db.prepare('SELECT cover_attempt FROM listings WHERE id=1').get().cover_attempt, null);
assert.equal((await post('')).status, 403);
assert.equal((await post(owner, 1, 'none', bytes, { origin: 'https://other.example' })).status, 403);
assert.equal((await post(owner, 1, 'none', bytes, { 'x-cover-rights': 'no' })).status, 400);
assert.equal((await post(owner, 1, 'none', Buffer.alloc(250001))).status, 400);
db.exec('UPDATE listings SET cover_attempt=NULL');
assert.equal((await post(owner, 1, 'none', await image(656,369).webp().toBuffer())).status, 400);
assert.equal(puts, 0);
db.exec('UPDATE listings SET cover_attempt=NULL');
assert.equal((await post(owner)).status, 204);
const first = key();
const ledger = () => db.prepare('SELECT writes, bytes FROM cover_budget').get();
assert.equal(ledger().writes, 1);
assert.equal(ledger().bytes, bytes.length);
assert.equal((await post(await session('owner', 9001), 1, first, null)).status, 403);
assert.equal((await post(owner, 1, 'stale', null)).status, 409);
assert.equal(db.prepare('SELECT count(*) AS n FROM governance_events').get().n, 0);
assert.equal(key(), first);
assert.equal((await post(owner, 1, first)).status, 429);
assert.equal(ledger().writes, 1);
assert.match(await (await get('/v/hill/listings/1')).text(), /Café &lt;test&gt;/);
assert.deepEqual(Buffer.from(await (await get(url(first))).arrayBuffer()), bytes);
assert.equal((await get(url(first), '', { 'if-none-match': '"' + first + '"' })).status, 304);
assert.equal((await get(url(first).replace('hill', 'vale'))).status, 404);
db.exec("UPDATE villages SET status='suspended' WHERE id=1");
assert.equal((await get(url(first))).status, 404);
db.exec("UPDATE villages SET status='active'; UPDATE listings SET archived_at=datetime('now')");
assert.equal((await get(url(first))).status, 404);
db.exec('UPDATE listings SET archived_at=NULL, cover_attempt=NULL');
assert.equal((await post(owner, 1, first)).status, 204);
assert.equal(objects.size, 1);
assert.equal((await get(url(first))).status, 404);
assert.equal((await post(owner, 1, first, null)).status, 409);
assert.equal((await post(co, 2)).status, 204);
assert.equal(objects.size, 2);
db.exec('UPDATE cover_budget SET reads=5000000, writes=500000; UPDATE listings SET cover_attempt=NULL');
assert.equal((await get(url(key()))).status, 404);
assert.equal((await post(owner, 1, key())).status, 503);
assert.equal(gets, 1);
assert.equal(puts, 3);
assert.equal((await post(other, 1, key(), null)).status, 403);
db.exec("INSERT INTO village_members(user_id,village_id,role) VALUES(2,1,'editor'),(2,2,'owner')");
const groupKey = db.prepare('SELECT cover_key FROM listings WHERE id=2').get().cover_key;
const groupPage = async () => (await get('/v/hill/listings/2', other)).text();
assert.doesNotMatch(await groupPage(), /Moderate cover photo|type="file"/);
assert.equal((await post(other, 2, groupKey, null)).status, 403);
db.exec("UPDATE village_members SET role='owner' WHERE village_id=1 AND user_id=2");
for (const role of ['village', 'site']) {
  if (role === 'site') {
    db.exec('DELETE FROM village_members WHERE user_id=2; UPDATE users SET is_site_owner=1 WHERE id=2');
  }
  const html = await groupPage();
  assert.match(html, /Remove published cover/);
  assert.doesNotMatch(html, /type="file"|Replace cover/);
  assert.equal((await post(other, 2, groupKey)).status, 403);
  assert.equal((await post(other, 2, groupKey, null)).status, 204);
  assert.doesNotMatch(await groupPage(), /Moderate cover photo|type="file"/);
  if (role === 'village') {
    assert.equal(objects.has(groupKey), false);
    // Restore the synthetic fixture for the independent Site Owner check.
    objects.set(groupKey, bytes);
    db.prepare('UPDATE listings SET cover_key=?,cover_alt=? WHERE id=2').run(groupKey, 'Club');
  }
}
assert.equal(db.prepare(`SELECT count(*) n FROM governance_events WHERE action='listing_cover_removed'
  AND target_id='2' AND village_slug='hill' AND actor_email='other@example.org'`).get().n, 2);
assert.equal((await post(owner, 1, key(), null)).status, 204);
assert.equal(key(), null);
db.exec('UPDATE cover_budget SET bytes=4999999999, reads=4999999, writes=0');
assert.equal(await reserveCover(env, 2), false);
assert.deepEqual(await Promise.all([reserveCover(env, 1), reserveCover(env, 1)]), [true, false]);
assert.deepEqual(await Promise.all([reserveCover(env), reserveCover(env)]), [true, false]);
db.exec('UPDATE cover_budget SET enabled=0, reads=0, bytes=0');
assert.equal(await reserveCover(env, 1), false);
assert.equal(await reserveCover(env), false);
// Rehearse production subdomains against the same disposable database and mock bucket.
db.exec('UPDATE cover_budget SET enabled=1; UPDATE listings SET cover_attempt=NULL');
const live = { ...env, DEPLOYMENT_ENV: 'production', SITE_OWNER_EMAILS: 'site@example.org',
  MAIL_FROM: 'mail@example.org', BREVO_API_KEY: 'fixture' };
const site = 'https://villagehub.uk';
const village = site + '/v/hill';
const livePage = await worker.fetch(new Request(village + '/listings/1', { headers: { cookie: owner } }), live);
const markup = await livePage.text();
assert.match(markup, /Manage page/);
assert.doesNotMatch(markup, /type="file"/);
const liveEditor = await worker.fetch(new Request(village + '/manage?listings=hill&edit=1&tab=cover',
  { headers: { cookie: owner } }), live);
assert.match(await liveEditor.text(), /Add cover photo/);
assert.doesNotMatch(markup, /UAT only/);
const submit = (host, slug = 'hill') => worker.fetch(new Request(host + '/api/covers/' + slug + '/1', {
  method: 'POST', body: bytes, headers: { origin: host, cookie: owner, 'content-type': 'image/webp',
    'x-cover-alt': 'Coffee shop', 'x-cover-version': 'none', 'x-cover-rights': 'yes' },
}), live);
// The slug in the address scopes a cover to its village. Retired subdomains serve nothing.
assert.equal((await submit(site, 'vale')).status, 404);
assert.equal((await submit('https://vale.villagehub.uk')).status, 404);
assert.equal((await submit(site)).status, 204);
const liveImage = await worker.fetch(new Request(site + url(key())), live);
assert.equal(liveImage.status, 200);
assert.deepEqual(Buffer.from(await liveImage.arrayBuffer()), bytes);
assert.equal((await worker.fetch(new Request('https://vale.villagehub.uk' + url(key())), live)).status, 404);
console.log('Cover upgrade, WebP validation, ownership, replacement, removal, visibility and budgets passed.');

const square = await image(160,160).webp().toBuffer();
const logoPath = '/api/covers/hill/1?slot=logo';
const logoRequest = (cookie, data, version = 'none') => worker.fetch(new Request(origin + logoPath, {
  method: data ? 'POST' : 'DELETE', body: data, headers: { origin, cookie, 'content-type':'image/webp',
    'x-cover-alt':'Square', 'x-cover-rights':'yes', 'x-cover-version':version }
}), env);
db.exec('UPDATE listings SET cover_attempt=NULL');
const originalCover = key();
assert.equal((await logoRequest(other, square)).status, 403);
assert.equal((await logoRequest(owner, bytes)).status, 400);
db.exec('UPDATE listings SET cover_attempt=NULL');
assert.equal((await logoRequest(owner, square)).status, 204);
const logoKey = db.prepare('SELECT logo_key FROM listings WHERE id=1').get().logo_key;
assert.equal(key(), originalCover);
assert.equal((await get(logoPath+'&v='+logoKey)).status, 200);
assert.match(await (await get('/v/hill/listings/1')).text(), /alt="Square"/);
for (const path of ['/v/hill', '/v/hill?kind=business']) {
  assert.match(await (await get(path)).text(), /loading="lazy"[^>]*slot=logo/);
}
assert.equal((await logoRequest(co, null, logoKey)).status, 403);
assert.equal((await logoRequest(other, null, logoKey)).status, 204);
assert.equal((await get(logoPath+'&v='+logoKey)).status, 404);
assert.equal(key(), originalCover);
