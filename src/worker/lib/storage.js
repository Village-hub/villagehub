import { reserveCover } from './db.js';

// beginCover reserves the exact write in D1 before validation and storage.
export async function saveReservedCover(env, bytes) {
  const key = crypto.randomUUID() + '.webp';
  await env.COVERS.put(key, bytes, { httpMetadata: { contentType: 'image/webp' } });
  return key;
}

export async function readCover(env, key) {
  if (!await reserveCover(env)) return null;
  return (await env.COVERS.get(key))?.body;
}

// R2 deletes are free. Cleanup must still work after the pilot reaches its limits.
export async function discardCover(env, key) {
  if (!key) return;
  try {
    await env.COVERS.delete(key);
  } catch {
    console.error('cover_cleanup_failed', key);
  }
}
