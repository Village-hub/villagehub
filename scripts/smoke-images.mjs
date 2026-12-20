import assert from 'node:assert/strict';
import sharp from 'sharp';
import { crop, openPhoto, compress } from '../public/cover-preview/resize.mjs';
import { storeImage } from './image-prototype/store.mjs';
import { statSync } from 'node:fs';

for (const [name, size] of [['logo-mark', 88], ['favicon', 64], ['apple-touch-icon', 180]]) {
  const path = 'public/img/' + name + '.png';
  const image = await sharp(path).metadata();
  assert.deepEqual([image.width, image.height], [size, size]);
  if (name === 'logo-mark') assert.ok(statSync(path).size < 10000);
}

assert.deepEqual(crop(4000, 3000), { source: [0, 375, 4000, 2250], width: 1280, height: 720 });
assert.deepEqual(crop(2000, 4000, 2, 1, 0).source, [1000, 0, 1000, 562.5]);
assert.deepEqual(crop(64, 48), { source: [0, 6, 64, 36], width: 64, height: 36 });
await assert.rejects(openPhoto({ type: 'image/jpeg', size: 8000001 }), /8 MB/);
await assert.rejects(openPhoto({ type: 'image/svg+xml', size: 100 }), /JPEG/);
const mock = limit => ({ toBlob(done, type, quality) {
  const bytes = Buffer.alloc(quality > limit ? 250001 : 250000);
  bytes.write('VP8 ', 12);
  done(new Blob([bytes], { type }));
} });
assert.equal((await compress(mock(.65))).size, 250000);
await assert.rejects(compress(mock(0)), /250 KB/);

const objects = new Map();
const storage = { put: (key, bytes) => objects.set(key, bytes) };
const fixture = (width, height = 720) => sharp({ create: { width, height, channels: 3, background: 'green' } });
const input = await fixture(1280).withMetadata().webp().toBuffer();
assert.ok((await sharp(input).metadata()).exif);
const key = await storeImage(input, storage);
const saved = await sharp(objects.get(key)).metadata();
assert.equal(saved.exif, undefined);
assert.equal(saved.width, 1280);
assert.equal(saved.format, 'webp');
for (const invalid of [
  Buffer.alloc(0), Buffer.alloc(250001), Buffer.from('not an image'), input.subarray(0, 20),
  await fixture(1296, 729).webp().toBuffer(), await fixture(1280).png().toBuffer(),
  await fixture(640, 480).webp().toBuffer(), await fixture(1280).withMetadata({ orientation: 6 }).webp().toBuffer(),
]) await assert.rejects(storeImage(invalid, storage));
assert.equal(objects.size, 1);
console.log('Local resize geometry, image decoding, metadata removal and storage checks passed.');
