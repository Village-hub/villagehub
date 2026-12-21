// Coordinates are fractions of the available travel.
export function crop(width, height, zoom = 1, x = .5, y = .5) {
  const scale = Math.min(width / 16, height / 9) / zoom;
  if (!(scale >= 1)) throw new Error('Choose a larger picture or zoom out.');
  const units = Math.min(80, Math.floor(scale));
  return {
    source: [(width - 16 * scale) * x, (height - 9 * scale) * y, 16 * scale, 9 * scale],
    width: 16 * units, height: 9 * units,
  };
}

export async function openPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 8_000_000) {
    throw new Error('Choose a JPEG, PNG or WebP up to 8 MB.');
  }
  const bitmap = await createImageBitmap(file);
  if (bitmap.width * bitmap.height > 24_000_000 || bitmap.width < 48 || bitmap.height < 27) {
    bitmap.close();
    throw new Error('Choose an image at least 48 × 27 and up to 24 megapixels.');
  }
  return bitmap;
}

// Chromium can wrap an opaque sRGB canvas in VP8X + ICCP + VP8.
// Keep the encoded pixels unchanged and send the same bare frame as other browsers.
export async function canvasWebP(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const tag = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(12) === 'VP8 ') return blob;
  const unsupported = new Error('This browser could not export a standard WebP photo.');
  if (bytes.length < 38 || tag(12) !== 'VP8X' || view.getUint32(16, true) !== 10 ||
      bytes[20] !== 0x20 || tag(30) !== 'ICCP') throw unsupported;
  const profileSize = view.getUint32(34, true);
  const frame = 38 + profileSize + (profileSize % 2);
  if (frame + 8 > bytes.length || tag(frame) !== 'VP8 ') throw unsupported;
  const size = view.getUint32(frame + 4, true);
  if (frame + 8 + size + (size % 2) !== bytes.length) throw unsupported;
  view.setUint32(4, bytes.length - frame + 4, true);
  return new Blob([bytes.subarray(0, 12), bytes.subarray(frame)], { type: 'image/webp' });
}

export async function compress(canvas, maxBytes = 250_000) {
  for (const quality of [.85, .75, .65, .5, .35]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
    if (blob?.type !== 'image/webp') throw new Error('This browser cannot export WebP.');
    if (blob.size <= maxBytes) return canvasWebP(blob);
  }
  throw new Error('This crop exceeds ' + maxBytes / 1000 + ' KB. Try a simpler photo.');
}
