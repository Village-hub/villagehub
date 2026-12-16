// Local Node reference implementation only. No route, account or bucket.
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';

export async function storeImage(bytes, storage) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 250_000) {
    throw new Error('Invalid byte count');
  }
  const image = sharp(bytes, { limitInputPixels: 1280 ** 2, failOn: 'warning' });
  const meta = await image.metadata();
  if (meta.format !== 'webp' || meta.width > 1280 || meta.height > 1280 || (meta.pages || 1) !== 1) {
    throw new Error('Expected a single WebP frame up to 1280 pixels per side');
  }
  // Decode and re-encode to discard metadata, original filenames and trailing data.
  const clean = await image.autoOrient().webp({ quality: 80 }).toBuffer();
  if (clean.length > 250_000) throw new Error('Output too large');
  const key = randomUUID() + '.webp';
  await storage.put(key, clean);
  return key;
}
