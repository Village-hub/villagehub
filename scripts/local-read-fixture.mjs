import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';

export async function withLocalD1(measure) {
  // A private local binding, independent of the checkout's D1, secrets and dev server.
  const dir = mkdtempSync(join(tmpdir(), 'vh-read-check-'));
  const configPath = join(dir, 'wrangler.json');
  writeFileSync(configPath, JSON.stringify({
    name: 'read-check', compatibility_date: '2026-01-01',
    d1_databases: [{ binding: 'DB', database_name: 'fixture', database_id: 'local-only' }],
  }));
  let proxy;
  try {
    proxy = await getPlatformProxy({ configPath, persist: false });
    await measure(proxy.env.DB);
  } finally {
    await proxy?.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}
