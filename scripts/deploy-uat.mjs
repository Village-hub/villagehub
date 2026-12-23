import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const account = '7e9712b093e47cc6feeb47798b0084d3';
const database = '0019513e-805a-4114-9697-ec0358825094';
const origin = 'https://village-hub.askewholdings.workers.dev';

export function validateTarget(env, config, db, settings) {
  const bindings = config.d1_databases;
  const buckets = config.r2_buckets;
  const remote = settings.bindings || [];
  if (env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_REF !== 'refs/heads/uat' ||
      !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) || env.CLOUDFLARE_ACCOUNT_ID !== account ||
      !env.CLOUDFLARE_API_TOKEN?.trim() || config.name !== 'village-hub' ||
      (config.account_id && config.account_id !== account) || config.routes || config.route ||
      buckets?.length !== 1 || buckets[0].binding !== 'COVERS' ||
      buckets[0].bucket_name !== 'village-hub-uat-covers' ||
      bindings?.length !== 1 || bindings[0].binding !== 'DB' || bindings[0].database_id !== database ||
      bindings[0].database_name !== 'village-hub-db' || db.uuid !== database || db.name !== 'village-hub-db' ||
      !remote.some(b => b.name === 'DB' && b.id === database) ||
      !remote.some(b => b.name === 'DISPLAY_MAGIC_LINKS') ||
      remote.some(b => ['BREVO_API_KEY', 'RESEND_API_KEY'].includes(b.name))) {
    throw Error('Refusing deployment outside the isolated UAT target');
  }
}

export async function probe(version, request = fetch) {
  const options = () => ({ redirect: 'error', signal: AbortSignal.timeout(10000), cache: 'no-store' });
  const health = await request(origin + '/api/health', options());
  if (!health.ok) throw Error('Health unavailable');
  const data = await health.json();
  if (!data.ok || data.version !== version) throw Error('Version mismatch');
  const directory = await request(origin + '/?q=Tideswell', options());
  if (!directory.ok || !(await directory.text()).includes('href="/derbyshire/tideswell"')) {
    throw Error('Missing database-backed village link');
  }
  const village = await request(origin + '/derbyshire/tideswell', options());
  if (!village.ok || !(await village.text()).includes('href="/derbyshire/tideswell/events"')) throw Error('UAT village unavailable');
}

async function deploy(env) {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (head !== env.GITHUB_SHA || env.CLOUDFLARE_ACCOUNT_ID !== account || !env.CLOUDFLARE_API_TOKEN) {
    throw Error('Missing UAT target or incorrect checkout');
  }
  const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^[ \t]*\/\/.*$/gm, ''));
  async function inspect(path) {
    const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + path, {
      headers: { Authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error('UAT preflight failed: HTTP ' + response.status);
    const body = await response.json();
    if (!body.success) throw Error('Cloudflare preflight failed');
    return body.result;
  }
  validateTarget(env, config, await inspect('/d1/database/' + database),
    await inspect('/workers/scripts/village-hub/settings'));
  const wrangler = (...args) => execFileSync(process.execPath,
    ['node_modules/wrangler/bin/wrangler.js', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
  wrangler('deploy', '--dry-run');
  wrangler('d1', 'migrations', 'apply', 'DB', '--remote');
  wrangler('deploy', '--message', 'UAT ' + head);
  const version = JSON.parse(readFileSync('package.json')).version;
  for (let attempt = 1; ; attempt++) {
    try {
      await probe(version);
      console.log('Verified UAT', version, head);
      return;
    } catch (error) {
      if (attempt === 6) throw error;
      await sleep(5000);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await deploy(process.env);
