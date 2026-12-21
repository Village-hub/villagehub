import { appendFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const standalone = new Set(['beta', 'helpers', 'images', 'production-config', 'production-deploy', 'production-seed', 'reporting', 'uat-deploy']);
const files = readdirSync('scripts').filter(name => /^smoke-[a-z0-9-]+\.mjs$/.test(name)).sort();
if (!files.length) throw Error('No smoke suites discovered');
const rows = [];
standalone.add('handover');
standalone.add('claim-notices');
standalone.add('docs');
standalone.add('backup');
standalone.add('covers');
standalone.add('location');
for (const file of files) {
  const suite = file.slice(6, -4);
  let result = 'SKIP (local setup failed)';
  if (process.env.SERVER_READY !== 'false' || standalone.has(suite)) {
    const run = spawnSync(process.execPath, ['scripts/' + file], {
      encoding: 'utf8', timeout: 240_000, maxBuffer: 4_000_000,
    });
    // Never forward arbitrary test output, error bodies or server logs to Actions.
    const output = (run.stdout || '') + '\n' + (run.stderr || '');
    const failures = output.match(/^\s*FAIL\b/gm)?.length || 0;
    const locations = [...new Set([...output.matchAll(/smoke-[a-z0-9-]+\.mjs:\d+:\d+/g)].map(m => m[0]))];
    const skips = output.match(/^SKIP (?:token journey|database hygiene)$/gm) || [];
    result = run.status === 0 && !failures && !skips.length ? 'PASS' :
      ['FAIL', run.error?.code === 'ETIMEDOUT' ? 'timeout' : 'exit ' + run.status,
        failures ? failures + ' failed checks' : '', ...locations, ...skips].filter(Boolean).join(' · ');
    if (!standalone.has(suite)) await sleep(2000);
  }
  console.log(suite, result);
  rows.push(`| ${suite} | ${result} |`);
  if (result !== 'PASS') process.exitCode = 1;
}
const summary = ['## Smoke results', '', '| Suite | Result |', '| --- | --- |', ...rows, ''].join('\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
