// Anonymous, read-only checks. Never follow redirects or print response bodies.
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

const home = 'https://villagehub.uk';
const path = '/derbyshire/tideswell';
const village = home + path;

export async function checkBeta(version, request = fetch) {
  const failures = [];
  async function check(label, url, verify) {
    try {
      const res = await request(url, {
        redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10000),
      });
      if (res.status === 200 && await verify(res)) return;
    } catch {
      // Network errors may include URLs and infrastructure details.
    }
    failures.push(label);
  }
  const html = res => res.headers.get('content-type')?.includes('text/html') &&
    res.headers.get('content-security-policy')?.includes("frame-ancestors 'none'");
  let listing;
  for (const origin of [home, village]) {
    await check(origin + ' health', origin + '/api/health', async res => {
      const data = await res.json();
      return data.ok === true && data.version === version;
    });
    await check(origin + ' page and metadata', origin + '/', async res => {
      const body = await res.text();
      if (origin === village) listing = body.match(/href="\/derbyshire\/tideswell(\/listings\/\d+)"/)?.[1];
      return html(res) && body.includes('rel="canonical" href="' + origin + '/"') &&
        body.includes('property="og:url" content="' + origin + '/"') &&
        /property="og:title" content="[^"]+"/.test(body) &&
        /property="og:description" content="[^"]+"/.test(body);
    });
  }
  await check('directory search', home + '/?q=Tideswell', async res =>
    (await res.text()).includes('href="' + path + '"'));
  if (listing) {
    await check('public listing', village + listing, async res =>
      html(res) && (await res.text()).includes('/events?listing_id=' + listing.split('/').pop()));
  } else failures.push('public listing link');
  await check('RSS', village + '/feed', async res => (await res.text()).includes('<rss'));
  await check('sitemap', home + '/sitemap.xml', async res => (await res.text()).includes(village));
  return failures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2] || JSON.parse(readFileSync('package.json')).version;
  const failures = await checkBeta(version);
  for (const failure of failures) console.error('FAIL', failure);
  if (failures.length) process.exitCode = 1;
  else console.log('Public beta checks passed for', version);
}
