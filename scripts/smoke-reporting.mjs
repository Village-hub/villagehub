import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = mkdtempSync(join(tmpdir(), 'villagehub-report-'));
const runner = fileURLToPath(new URL('./run-smoke.mjs', import.meta.url));
const summary = join(cwd, 'results.md');
try {
  mkdirSync(join(cwd, 'scripts'));
  for (const [name, source] of Object.entries({
    helpers: 'console.error("FAIL user@example.org token=private"); process.exitCode=1',
    images: 'throw Error("cookie=private")',
    'production-seed': 'console.log("later success")',
    village: 'throw Error("unexpected server call")',
  })) writeFileSync(join(cwd, 'scripts', 'smoke-' + name + '.mjs'), source);
  const run = spawnSync(process.execPath, [runner], {
    cwd, encoding: 'utf8', env: { ...process.env, SERVER_READY: 'false', GITHUB_STEP_SUMMARY: summary },
  });
  assert.equal(run.status, 1);
  const report = readFileSync(summary, 'utf8');
  assert.match(report, /helpers \| FAIL.*\n.*images \| FAIL.*\n.*production-seed \| PASS.*\n.*village \| SKIP/);
  assert.doesNotMatch(report + run.stdout + run.stderr, /private|example\.org|unexpected server call/);
  console.log('Two failures, later success, dependent skip and private diagnostics verified.');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
