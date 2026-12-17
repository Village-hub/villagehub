import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { productionConfig } from './production.mjs';
import { checkBeta } from './check-beta.mjs';
import { migrationHistorySql } from '../src/worker/lib/db.js';

export function verifyPromotion(env, prs, head, tree, candidateTree) {
  const sha = env.GITHUB_SHA;
  const candidate = env.BACKED_UP_UAT_SHA;
  if (env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_REPOSITORY !== 'Village-hub/villagehub' ||
      !/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{40}$/.test(candidate) ||
      head !== sha || !tree || tree !== candidateTree ||
      !prs.some(pr => pr.merged_at && pr.merge_commit_sha === sha &&
        pr.base.ref === 'main' && pr.head.ref === 'uat' && pr.head.sha === candidate &&
        pr.head.repo?.full_name === env.GITHUB_REPOSITORY)) {
    throw Error('Expected the current main promotion of the backed-up UAT revision');
  }
}

export function verifyTarget(config, db, settings) {
  const target = config.d1_databases[0];
  const bindings = settings.bindings;
  if (config.account_id !== 'f7aed40f6cb2019a8b104bde21641a97' ||
      db.uuid !== target.database_id || db.name !== target.database_name ||
      !bindings.some(b => b.name === 'DB' && b.type === 'd1' && b.id === db.uuid) ||
      bindings.some(b => b.name === 'DISPLAY_MAGIC_LINKS') ||
      !['SESSION_SECRET', 'MAIL_FROM', 'SITE_OWNER_EMAILS', 'BREVO_API_KEY']
        .every(name => bindings.some(b => b.name === name && b.type === 'secret_text'))) {
    throw Error('Production account, D1 or Worker binding mismatch');
  }
}

export function verifySchema(applied, files, complete = false) {
  if (!files.length || (complete && applied.length !== files.length) ||
      applied.some((row, i) => row.name !== files[i])) throw Error('Unexpected D1 migration history');
}

async function deploy(env) {
  const git = ref => execFileSync('git', ['rev-parse', '--verify', ref], { encoding: 'utf8' }).trim();
  const config = productionConfig(env);
  if (!env.CLOUDFLARE_API_TOKEN || !env.GH_TOKEN ||
      config.account_id !== 'f7aed40f6cb2019a8b104bde21641a97' ||
      env.UAT_ACCOUNT_ID !== '7e9712b093e47cc6feeb47798b0084d3' ||
      !/^[a-f0-9]{40}$/.test(env.BACKED_UP_UAT_SHA) || git('HEAD') !== env.GITHUB_SHA) {
    throw Error('Missing credentials, target or checkout mismatch');
  }
  async function api(url, token, body) {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw Error('Release preflight HTTP ' + response.status);
    return response.json();
  }
  const repo = 'https://api.github.com/repos/Village-hub/villagehub/';
  const current = async () => (await api(repo + 'git/ref/heads/main', env.GH_TOKEN)).object.sha;
  verifyPromotion(env, await api(repo + 'commits/' + env.GITHUB_SHA + '/pulls', env.GH_TOKEN),
    await current(), git('HEAD^{tree}'), git(env.BACKED_UP_UAT_SHA + '^{tree}'));
  async function cloud(path, body) {
    const data = await api('https://api.cloudflare.com/client/v4/accounts/' + config.account_id + path,
      env.CLOUDFLARE_API_TOKEN, body);
    if (!data.success) throw Error('Cloudflare preflight failed');
    return data.result;
  }
  const db = '/d1/database/' + config.d1_databases[0].database_id;
  verifyTarget(config, await cloud(db), await cloud('/workers/scripts/' + config.name + '/settings'));
  const files = readdirSync('migrations').filter(name => name.endsWith('.sql')).sort();
  const history = async () => {
    const [query] = await cloud(db + '/query', { sql: migrationHistorySql });
    if (!query.success) throw Error('Cannot verify migrations');
    return query.results;
  };
  const run = action => execFileSync(process.execPath, ['scripts/production.mjs', action],
    { stdio: ['ignore', 'inherit', 'inherit'], env: { ...env, GH_TOKEN: '' } });
  run('check');
  const applied = await history();
  verifySchema(applied, files);
  if (await current() !== env.GITHUB_SHA) throw Error('Superseded release');
  if (applied.length < files.length) run('migrate');
  verifySchema(await history(), files, true);
  if (await current() !== env.GITHUB_SHA) throw Error('Superseded release');
  run('deploy');
  const version = JSON.parse(readFileSync('package.json')).version;
  for (let i = 0; i < 4; i++) {
    const failures = await checkBeta(version);
    if (!failures.length) {
      console.log('Verified production', version, env.GITHUB_SHA);
      return;
    }
    if (i === 3) throw Error('Review production rollback: ' + failures.join(', '));
    await sleep(5000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await deploy(process.env);
