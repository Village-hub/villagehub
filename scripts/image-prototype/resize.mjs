// Local browser prototype. Coordinates are fractions of the available travel.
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

export async function compress(canvas) {
  for (const quality of [.85, .75, .65, .5, .35]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
    if (blob?.type !== 'image/webp') throw new Error('This browser cannot export WebP.');
    if (blob.size <= 250_000) return blob;
  }
  throw new Error('This crop exceeds 250 KB. Try a simpler photo.');
}
