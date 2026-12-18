import { createCipheriv, createDecipheriv, createHash, createPublicKey, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { verifyBackup } from './verify-backup.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = value => Buffer.from(value, 'base64');
const repository = 'https://api.github.com/repos/Village-hub/villagehub-backups';

export function encryptSnapshot(sql, pem) {
  const sha256 = verifyBackup(sql);
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(gzipSync(sql)), cipher.final()]);
  const wrapped = publicEncrypt({ key: pem, oaepHash: 'sha256' }, key);
  return Buffer.from(JSON.stringify({
    version: 1, sha256, wrapped: wrapped.toString('base64'), iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64'),
  }));
}

export function recoverSnapshot(bytes, pem) {
  const file = JSON.parse(bytes);
  if (file.version !== 1) throw Error('Unknown snapshot version');
  const key = privateDecrypt({ key: pem, oaepHash: 'sha256' }, decode(file.wrapped));
  const cipher = createDecipheriv('aes-256-gcm', key, decode(file.iv));
  cipher.setAuthTag(decode(file.tag));
  const sql = gunzipSync(Buffer.concat([cipher.update(decode(file.data)), cipher.final()]));
  if (verifyBackup(sql) !== file.sha256) throw Error('Snapshot digest mismatch');
  return sql;
}

export async function storeSnapshot(bytes, token, request = fetch) {
  if (!token || bytes.length > 50 * 1024 * 1024) throw Error('Missing backup writer or snapshot exceeds 50 MiB');
  async function api(path, body, raw = false) {
    const response = await request(repository + path, {
      method: body ? 'PUT' : 'GET', redirect: 'error', signal: AbortSignal.timeout(90000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw Error('Backup repository HTTP ' + response.status);
    return raw ? Buffer.from(await response.arrayBuffer()) : response.json();
  }
  const repo = await api('');
  if (repo.id !== 1501757592 || !repo.private || repo.default_branch !== 'main') throw Error('Unsafe backup destination');
  const name = 'production-' + new Date().toISOString().replaceAll(':', '-') + '.vhenc';
  const path = '/contents/snapshots/' + name;
  const { commit } = await api(path, { message: 'Verified production snapshot ' + name, content: bytes.toString('base64') });
  if (!/^[a-f0-9]{40}$/.test(commit?.sha) ||
      !bytes.equals(await api(path + '?ref=' + commit.sha, null, true))) throw Error('Backup read-back failed');
  console.log('Verified encrypted snapshot', name, commit.sha);
}

export async function archiveProduction(sql, env) {
  const publicKey = createPublicKey(env.BACKUP_PUBLIC_KEY);
  const pem = publicKey.export({ format: 'pem', type: 'spki' });
  if (digest(pem) !== '76e9b73cd200f94267bc7e8db7cbc6db8318970d5456a5f158664c470adbd2c4') {
    throw Error('Unrecognised backup key');
  }
  await storeSnapshot(encryptSnapshot(sql, pem), env.BACKUP_REPO_TOKEN);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , input, output] = process.argv;
  if (!input || !output) throw Error('Provide encrypted snapshot and new private SQL output paths. Supply recovery PEM on stdin.');
  const sql = recoverSnapshot(readFileSync(input), readFileSync(0));
  writeFileSync(output, sql, { flag: 'wx', mode: 0o600 });
  console.log('Verified restored SQL', digest(sql));
}
