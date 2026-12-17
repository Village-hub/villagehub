// Check local Markdown references against git's case-sensitive file list, even on Windows.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const files = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean));
const scripts = JSON.parse(readFileSync('package.json')).scripts;
let guides = 0;
for (const path of files) {
  if (!path.endsWith('.md')) continue;
  guides++;
  const source = readFileSync(path, 'utf8');
  function fail(index, reason) {
    console.error('FAIL', path, 'line', source.slice(0, index).split('\n').length, reason);
    process.exitCode = 1;
  }
  for (const match of source.matchAll(/\]\(([^)\s]+)\)/g)) {
    const [link] = match[1].split(/[?#]/);
    if (!link || /^(?:[a-z]+:|\/\/)/i.test(link)) continue;
    const target = posix.join(posix.dirname(path), decodeURIComponent(link)).replace(/\/$/, '');
    if (!files.has(target) && ![...files].some(file => file.startsWith(target + '/'))) {
      fail(match.index, 'missing local link target');
    }
  }
  for (const match of source.matchAll(/\bnpm run ([a-z][\w:-]*)(?=\s|\x60|$)/g)) {
    if (!Object.hasOwn(scripts, match[1])) fail(match.index, 'unknown npm script');
  }
}
console.log('Checked local link paths and npm commands in', guides, 'Markdown files.');
