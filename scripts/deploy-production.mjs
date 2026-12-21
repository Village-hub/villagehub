import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdirSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { productionConfig } from './production.mjs';
import { checkBeta } from './check-beta.mjs';
import { migrationHistorySql } from '../src/worker/lib/db.js';
import { archiveProduction } from './snapshot.mjs';

// GitHub enforces organisation ownership at merge time. Its read-only token
// cannot see the bypass list, so pin the audited rule revision as well as
// checking its current application to main. Re-audit before changing this pin.
const ownerRule = 30123060;
const auditedAt = Date.parse('2026-12-21T13:45:32.716Z');

export function verifyReleaseOwner(env, merged, policy, rules) {
  const actor = merged.merged_by;
  const applies = rules.some(rule => rule.type === 'update' && rule.ruleset_id === ownerRule &&
    rule.ruleset_source === env.GITHUB_REPOSITORY && rule.ruleset_source_type === 'Repository');
  if (!applies || policy.id !== ownerRule || policy.enforcement !== 'active' ||
      policy.source !== env.GITHUB_REPOSITORY || Date.parse(policy.updated_at) !== auditedAt ||
      !(Date.parse(merged.merged_at) >= auditedAt) || merged.merge_commit_sha !== env.GITHUB_SHA ||
      actor?.type !== 'User' || !Number.isSafeInteger(actor.id) || actor.id <= 0 ||
      String(actor.id) !== env.GITHUB_ACTOR_ID || !env.GITHUB_ACTOR ||
      env.GITHUB_TRIGGERING_ACTOR !== env.GITHUB_ACTOR) {
    throw Error('Expected a promotion merged by an organisation owner under the audited main ruleset');
  }
}

export function verifyPromotion(env, prs, head, tree, candidateTree) {
  const sha = env.GITHUB_SHA;
  const candidate = env.UAT_PARENT;
  const promotion = prs.find(pr => pr.merged_at && pr.merge_commit_sha === sha &&
    pr.base.ref === 'main' && pr.head.ref === 'uat' && pr.head.sha === candidate &&
    pr.head.repo?.full_name === env.GITHUB_REPOSITORY);
  if (env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_REPOSITORY !== 'Village-hub/villagehub' ||
      !/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{40}$/.test(candidate) ||
      head !== sha || !tree || tree !== candidateTree || !promotion) {
    throw Error('Expected the current main merge commit of the exact UAT revision');
  }
  return promotion;
}

export function verifyTarget(config, db, settings) {
  const target = config.d1_databases[0];
  const bindings = settings.bindings;
  if (config.account_id !== 'f7aed40f6cb2019a8b104bde21641a97' ||
      config.r2_buckets?.length !== 1 || config.r2_buckets[0].binding !== 'COVERS' ||
      config.r2_buckets[0].bucket_name !== 'village-hub-production-covers' ||
      target.database_id !== '7cd27f74-524c-402e-bcf5-a418c7ee7707' ||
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

export async function withSnapshot(env, run, archive = archiveProduction) {
  mkdirSync('exports', { recursive: true });
  const before = new Set(readdirSync('exports'));
  run('backup');
  const files = readdirSync('exports').filter(f => /^production-\d+\.sql$/.test(f) && !before.has(f));
  if (files.length !== 1) throw Error('Expected exactly one new production dump');
  const path = 'exports/' + files[0];
  try {
    await archive(readFileSync(path), env);
  } finally {
    unlinkSync(path);
  }
}

async function deploy(env) {
  const git = ref => execFileSync('git', ['rev-parse', '--verify', ref], { encoding: 'utf8' }).trim();
  const config = productionConfig(env);
  const scheduled = env.GITHUB_EVENT_NAME === 'schedule';
  if (!env.CLOUDFLARE_API_TOKEN || !env.GH_TOKEN || !env.BACKUP_PUBLIC_KEY || !env.BACKUP_REPO_TOKEN ||
      env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_REPOSITORY !== 'Village-hub/villagehub' ||
      config.account_id !== 'f7aed40f6cb2019a8b104bde21641a97' ||
      env.UAT_ACCOUNT_ID !== '7e9712b093e47cc6feeb47798b0084d3' ||
      git('HEAD') !== env.GITHUB_SHA) {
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
  // Require a merge commit and compare its second parent to GitHub's merged PR.
  if (!scheduled) {
    const promotion = verifyPromotion({ ...env, UAT_PARENT: git('HEAD^2') },
      await api(repo + 'commits/' + env.GITHUB_SHA + '/pulls', env.GH_TOKEN),
      await current(), git('HEAD^{tree}'), git('HEAD^2^{tree}'));
    const merged = await api(repo + 'pulls/' + promotion.number, env.GH_TOKEN);
    verifyReleaseOwner(env, merged,
      await api(repo + 'rulesets/' + ownerRule, env.GH_TOKEN),
      await api(repo + 'rules/branches/main', env.GH_TOKEN));
  }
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
    { stdio: action === 'backup' ? 'ignore' : ['ignore', 'inherit', 'inherit'],
      env: { ...env, GH_TOKEN: '', BACKUP_REPO_TOKEN: '' } });
  if (scheduled) {
    if (await current() !== env.GITHUB_SHA) throw Error('Stale backup workflow');
    await withSnapshot(env, run);
    return;
  }
  run('check');
  const applied = await history();
  verifySchema(applied, files);
  await withSnapshot(env, run);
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
