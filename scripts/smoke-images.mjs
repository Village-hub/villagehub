import assert from 'node:assert/strict';
import sharp from 'sharp';
import { dimensions } from './image-prototype/resize.mjs';
import { storeImage } from './image-prototype/store.mjs';

assert.deepEqual(dimensions(4000, 3000), [1280, 960]);
assert.deepEqual(dimensions(2000, 4000), [640, 1280]);
assert.deepEqual(dimensions(64, 48), [64, 48]);

const objects = new Map();
const storage = { put: (key, bytes) => objects.set(key, bytes) };
const fixture = width => sharp({ create: { width, height: 32, channels: 3, background: 'green' } });
const input = await fixture(1280).withMetadata().webp().toBuffer();
assert.ok((await sharp(input).metadata()).exif);
const key = await storeImage(input, storage);
const saved = await sharp(objects.get(key)).metadata();
assert.equal(saved.exif, undefined);
assert.equal(saved.width, 1280);
assert.equal(saved.format, 'webp');
for (const invalid of [
  Buffer.alloc(0), Buffer.alloc(250001), Buffer.from('not an image'), input.subarray(0, 20),
  await fixture(1281).webp().toBuffer(), await fixture(64).png().toBuffer(),
]) await assert.rejects(storeImage(invalid, storage));
assert.equal(objects.size, 1);
console.log('Local resize geometry, image decoding, metadata removal and storage checks passed.');
