// Keep remote targets explicit. The temporary config contains IDs only.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function productionConfig(env) {
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim().toLowerCase();
  const uat = env.UAT_ACCOUNT_ID?.trim().toLowerCase();
  const database = env.PRODUCTION_DATABASE_ID?.trim().toLowerCase();
  const validAccount = id => /^[a-f0-9]{32}$/.test(id);
  if (!validAccount(account) || !validAccount(uat) || account === uat) {
    throw Error('Provide distinct CLOUDFLARE_ACCOUNT_ID (production) and UAT_ACCOUNT_ID.');
  }
  // The project JSONC uses whole-line comments. Reject any unsupported syntax.
  const base = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^[ \t]*\/\/.*$/gm, ''));
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(database)
      || base.d1_databases.some(db => db.database_id.toLowerCase() === database)) {
    throw Error('Provide a valid PRODUCTION_DATABASE_ID separate from UAT.');
  }
  return {
    name: 'village-hub-production', account_id: account,
    minify: base.minify, main: './src/worker/entry.js', compatibility_date: base.compatibility_date, assets: base.assets,
    images: { binding: 'IMAGES' },
    r2_buckets: [{ binding: 'COVERS', bucket_name: 'village-hub-production-covers' }],
    workers_dev: false, preview_urls: false,
    triggers: { crons: env.ENABLE_WEEKLY_DIGESTS === '1' ? ['0-45/5 8 * * MON'] : [] },
    vars: {
      DEPLOYMENT_ENV: 'production',
      WEEKLY_DIGESTS: env.ENABLE_WEEKLY_DIGESTS === '1' ? '1' : '0',
      CONTACT_EMAIL: env.PRODUCTION_CONTACT_ROLLBACK === 'proton'
        ? 'villagehub@proton.me' : 'contact@villagehub.uk',
    },
    observability: env.PRODUCTION_OBSERVABILITY === 'live'
      ? base.observability : { enabled: false },
    d1_databases: [{ binding: 'DB', database_name: 'village-hub-production-db',
      database_id: database, migrations_dir: './migrations' }],
  };
}

export function argumentsFor(action, secret) {
  switch (action) {
    case 'check': return ['deploy', '--dry-run'];
    case 'migrate': return ['d1', 'migrations', 'apply', 'DB', '--remote'];
    case 'seed': return ['d1', 'execute', 'DB', '--remote', '--file=./seed-production.sql'];
    case 'backup': return ['d1', 'export', 'DB', '--remote', '--output=./exports/production-' + Date.now() + '.sql'];
    case 'secret':
      if (!['SESSION_SECRET', 'SITE_OWNER_EMAILS', 'BREVO_API_KEY', 'MAIL_FROM',
        'GITHUB_OAUTH_CLIENT_ID', 'GITHUB_OAUTH_CLIENT_SECRET'].includes(secret)) {
        throw Error('Unsupported production secret.');
      }
      return ['secret', 'put', secret];
    case 'deploy': return ['deploy'];
    default: throw Error('Choose check, migrate, seed, backup, secret or deploy.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [action, secret] = process.argv.slice(2);
  if (process.argv.length !== (action === 'secret' ? 4 : 3)) throw Error('Unexpected production arguments.');
  const config = productionConfig(process.env);
  const args = argumentsFor(action, secret);
  if (action !== 'check' && !process.env.CLOUDFLARE_API_TOKEN?.trim()) {
    throw Error('Use a production-scoped CLOUDFLARE_API_TOKEN.');
  }
  const file = 'wrangler.production-' + randomUUID() + '.json';
  writeFileSync(file, JSON.stringify(config), { flag: 'wx' });
  try {
    const result = spawnSync(process.execPath, [
      'node_modules/wrangler/bin/wrangler.js', ...args, '--config', file,
    ], { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: config.account_id } });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    unlinkSync(file);
  }
}
