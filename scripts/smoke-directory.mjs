#!/usr/bin/env node
/**
 * Phase 6 apex landing/directory smoke test (src/worker/routes/directory.js).
 *
 * Everything asserted here is public - no magic links, so unlike the other suites
 * this one never reads dev-server.log:
 *
 *   npm run db:migrate:local          # migrations through 0006 must be applied first
 *   npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1
 *   node scripts/smoke-directory.mjs      (or: npm run smoke:directory)
 *
 * Covers the Worker-rendered landing page: hero + search form, D1-driven village
 * cards with published-listing counts, ?q= LIKE filtering including literal %/_
 * escaping, HTML-escaping of the echoed query term, and subdomain precedence (a
 * village host must never serve the apex directory). Deterministic across runs:
 * scripts/reset-smoke-events.sql guarantees the smokedir/smoketown villages exist
 * and wipes their listings first; this suite seeds probe listings on top.
 */
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { request as nodeRequest } from 'node:http';
import { villagePrefix } from './village-address.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const base = new URL(BASE);
const PORT = Number(base.port || (base.protocol === 'https:' ? 443 : 80));

let pass = 0;
let fail = 0;
function check(name, cond) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.error(`  FAIL  ${name}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- wait for the dev server to be ready -----------------------------------
let up = false;
for (let i = 0; i < 15 && !up; i++) {
  try {
    const res = await fetch(`${BASE}/`, { signal: AbortSignal.timeout(3000) });
    if (res.status === 200) up = true;
  } catch {
    await sleep(2000);
  }
}
if (!up) {
  console.error(`Dev server not reachable at ${BASE}. Start it with:\n  npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1`);
  process.exit(1);
}
console.log(`Server ready at ${BASE}`);

// --- D1 access for state checks/seeding (same local DB the dev server uses) ----
function d1(sql) {
  const out = execSync(`npx wrangler d1 execute village-hub-db --local --json --command "${sql}"`, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 16 * 1024 * 1024,
  });
  const start = out.indexOf('[');
  if (start === -1) return [];
  const parsed = JSON.parse(out.slice(start));
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  return entry?.results ?? [];
}

// Migration precheck: the villages/listings tables must exist.
try {
  d1(`SELECT slug FROM villages LIMIT 1`);
} catch {
  console.error('villages table missing - run `npm run db:migrate:local` first (migration 0001_initial.sql).');
  process.exit(1);
}

// Deterministic state: reset-smoke-events.sql guarantees smokedir + smoketown exist
// and wipes their listings/memberships (its header documents this suite as a consumer).
execSync(`npx wrangler d1 execute village-hub-db --local --file="${join(ROOT, 'scripts', 'reset-smoke-events.sql')}"`, { stdio: 'ignore' });

const smokedirId = Number(d1(`SELECT id FROM villages WHERE slug = 'smokedir'`)[0]?.id ?? 0);
const smoketownId = Number(d1(`SELECT id FROM villages WHERE slug = 'smoketown'`)[0]?.id ?? 0);
check('reset SQL seeded smokedir + smoketown villages', smokedirId > 0 && smoketownId > 0);
if (!smokedirId || !smoketownId) process.exit(1);

// Probe listings: two published + one pending in smokedir, one published in smoketown.
// Exercises the card count text and its singular/plural branch; pending rows must not count.
// The reset SQL only wipes smokedir/tideswell listings, so delete our own probe titles
// first - repeated runs must stay deterministic for both villages.
const LISTING_COLS = `(village_id, category_id, title, description, url, status, featured, kind, owner_user_id)`;
execSync(`npx wrangler d1 execute village-hub-db --local --command "DELETE FROM listings WHERE title IN ('Dir probe A', 'Dir probe B', 'Dir probe pending', 'Dir probe town')"`, { stdio: 'ignore' });
execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO listings ${LISTING_COLS} VALUES (${smokedirId}, NULL, 'Dir probe A', '', '', 'published', 0, 'business', NULL), (${smokedirId}, NULL, 'Dir probe B', '', '', 'published', 0, 'business', NULL), (${smokedirId}, NULL, 'Dir probe pending', '', '', 'pending', 0, 'business', NULL)"`, { stdio: 'ignore' });
execSync(`npx wrangler d1 execute village-hub-db --local --command "INSERT INTO listings ${LISTING_COLS} VALUES (${smoketownId}, NULL, 'Dir probe town', '', '', 'published', 0, 'business', NULL)"`, { stdio: 'ignore' });

// --- helpers ------------------------------------------------------------------
/** fetch-alike for village-subdomain hosts (same DNS-override trick as smoke-village/smoke-events). */
function vfetch(pathname, { host = 'smokedir.localhost' } = {}) {
  return new Promise((resolve, reject) => {
    const req = nodeRequest(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path: villagePrefix(host) + pathname,
        method: 'GET',
        // Node 24 calls custom lookups with all:true - must return an address array.
        lookup: (_hostname, _options, callback) => callback(null, [{ address: '127.0.0.1', family: 4 }]),
      },
      (res) => {
        const chunks = [];
        res.setEncoding('utf8');
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: async () => chunks.join('') }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Count directory cards linking to a village's address (one per card). */
const countCards = (html, slug) => (html.match(new RegExp(`href="/v/${slug}"`, 'g')) || []).length;
/** Extract the published-listing count from one village's own card (scoped by its href). */
const countFor = (html, slug) => {
  const m = html.match(new RegExp(`href="/v/${slug}"[\\s\\S]{0,300}?>(\\d+) published listing`));
  return m ? Number(m[1]) : -1;
};
const getQ = async (q) => (await fetch(`${BASE}/?${new URLSearchParams({ q })}`)).text();
// --- 1. apex landing renders the D1-backed directory ----------------------------
{
  const res = await fetch(`${BASE}/`);
  const html = await res.text();
  check('apex / serves 200 text/html', res.status === 200 && (res.headers.get('content-type') || '').includes('text/html'));
  check('hero copy renders', html.includes('<h1>Every village deserves a hub</h1>'));
  check('search targets village results without JS', html.includes('name="q"') && html.includes('action="/#villages"') && html.includes('id="villages"'));
  check('hero offers a directory shortcut and compressed artwork', html.includes('Browse villages') && html.includes('/img/hero-village.webp'));
  check('CTA links to the public request form', html.includes('/request-village'));
  check('OG/canonical meta carried over from the static landing', html.includes('property="og:title"') && html.includes('rel="canonical"'));

  // Cards come from D1, not hard-coded: both reset-SQL villages appear with correct counts.
  check('smokedir card lists exactly its 2 published listings (pending excluded)', countCards(html, 'smokedir') === 1 && countFor(html, 'smokedir') === 2);
  check('smoketown card lists exactly its 1 published listing', countCards(html, 'smoketown') === 1 && countFor(html, 'smoketown') === 1);
  check('village names are rendered escaped', html.includes('>Smoke Directory</a>') && html.includes('>Smoke Town</a>'));

  // /index.html must hit the Worker route now that public/index.html is gone -
  // if the static file were still around, asset-first routing would serve it instead.
  const idx = await fetch(`${BASE}/index.html`);
  check('/index.html serves the same Worker-rendered directory', idx.status === 200 && (await idx.text()).includes('<h1>Every village deserves a hub</h1>'));
}

// --- 2. ?q= filtering, including literal %/_ escaping ----------------------------
{
  const all = await getQ('');
  check('empty q lists every smoke village', countCards(all, 'smokedir') === 1 && countCards(all, 'smoketown') === 1);

  const byName = await getQ('Smoke Town');
  check('?q= matches on village name (case-insensitive LIKE)', countCards(byName, 'smoketown') === 1 && !byName.includes('>Smoke Directory</a>'));

  const bySlug = await getQ('smokedir');
  check('?q= matches on slug', countCards(bySlug, 'smokedir') === 1);

  // LIKE wildcards must be literal: an unescaped % would match every village.
  const pct = await getQ('%');
  check('?q=% is treated literally (no wildcard blow-up)', !pct.includes('>Smoke Town</a>') && !pct.includes('>Smoke Directory</a>'));

  const underscore = await getQ('_');
  check('?q=_ is treated literally', !underscore.includes('>Smoke Town</a>'));

  // The echoed term is escaped - a <script> probe must not appear raw in the HTML.
  const xss = await getQ('<script>x</script>');
  check('echoed ?q= term is HTML-escaped', !xss.includes('<script>x</script>') && xss.includes('&lt;script&gt;'));

  // No-match state renders the friendly banner, not an empty grid.
  const none = await getQ('zzz-no-such-village-zzz');
  check('no-match search shows the err banner', none.includes('No villages match that search'));
}

// --- 3. subdomain precedence: village hosts never serve the apex directory --------
{
  const v = await vfetch('/', { host: 'smokedir.localhost' });
  const html = await v.text();
  check('village subdomain / is not the apex landing', v.status === 200 && !html.includes('<h1>Every village deserves a hub</h1>'));
}

// --- 4. regressions ----------------------------------------------------------------
{
  const res = await fetch(`${BASE}/api/nope`);
  check('unknown /api route still returns 501 JSON', res.status === 501);
}

// Village cards lead to the village before offering social links.
{
  // smoketown gets a Facebook page URL directly in D1 (the settings endpoint is covered by
  // smoke-listings/smoke-phase5); the reset SQL guarantees it starts empty each run.
  execSync(`npx wrangler d1 execute village-hub-db --local --command "UPDATE villages SET facebook_url = 'https://www.facebook.com/smoketownpage' WHERE slug = 'smoketown'"`, { stdio: 'ignore' });
  const html = await fetch(`${BASE}/`).then((r) => r.text());
  check('configured village links only to its own page', countCards(html, 'smoketown') === 1 && !html.includes('facebook.com/smoketownpage'));
  // Negative branch: smokedir has none - no empty/placeholder link may render on its card.
  const dirCard = (html.match(new RegExp(`href="/v/smokedir"[\\s\\S]{0,400}?</article>`)) || [''])[0];
  check('village card shows no Facebook link when unset', !dirCard.includes('facebook.com'));

  // Defence-in-depth: a bad stored value must never navigate - render points re-check with isFacebookUrl().
  execSync(`npx wrangler d1 execute village-hub-db --local --command "UPDATE villages SET facebook_url = 'javascript:alert(1)' WHERE slug = 'smoketown'"`, { stdio: 'ignore' });
  const badHtml = await fetch(`${BASE}/`).then((r) => r.text());
  check('non-facebook stored URL is not rendered as a link', !badHtml.includes('javascript:alert'));
}

// --- 6. PR-4 launch readiness: privacy, sitemap, robots, branded 404 ---------------------
{
  const priv = await fetch(`${BASE}/privacy`);
  const privHtml = await priv.text();
  check('GET /privacy renders a privacy notice', priv.status === 200 && privHtml.includes('Privacy notice') && privHtml.includes('Erase your account yourself'));

  check('privacy notice includes a direct contact and retained records', privHtml.includes('href="mailto:contact@villagehub.uk"') && privHtml.includes('no automatic deletion date') && privHtml.includes('IP address'));
  const landing = await (await fetch(`${BASE}/`)).text();
  check('landing page has the same public contact', landing.includes('href="mailto:contact@villagehub.uk"'));
  const sm = await fetch(`${BASE}/sitemap.xml`);
  const smXml = await sm.text();
  check('GET /sitemap.xml is valid XML listing the apex', sm.status === 200 && (sm.headers.get('content-type') || '').includes('xml') && smXml.includes('<urlset') && smXml.includes(`<loc>${BASE}/</loc>`));
  // Every village in D1 must appear - sitemap is built from the DB at request time.
  const villages = d1(`SELECT slug, county, place FROM villages ORDER BY slug ASC`);
  check('sitemap lists every village address', villages.length > 0 && villages.every((v) => smXml.includes(`<loc>${BASE}${v.county ? '/' + v.county + '/' + v.place : '/v/' + v.slug}</loc>`)));

  const rb = await fetch(`${BASE}/robots.txt`);
  const rbText = await rb.text();
  check('GET /robots.txt allows crawling and points at the sitemap', rb.status === 200 && rbText.includes('Allow: /') && rbText.includes('/sitemap.xml'));

  const nf = await fetch(`${BASE}/definitely-not-a-page`);
  const nfHtml = await nf.text();
  check('unknown apex path → branded 404 page with real 404 status', nf.status === 404 && nfHtml.includes('Page not found') && nfHtml.includes('← Village Hub home'));

  // Privacy must also work on a village subdomain (host-agnostic route).
  const privV = await vfetch('/privacy', { host: 'smokedir.localhost' });
  check('GET /privacy works on village subdomains too', privV.status === 200 && (await privV.text()).includes('Privacy notice'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
