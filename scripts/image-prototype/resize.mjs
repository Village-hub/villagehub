// Browser-only experiment. The application does not import this module.
export function dimensions(width, height) {
  const scale = Math.min(1, 1280 / Math.max(width, height));
  return [width, height].map(n => Math.max(1, Math.round(n * scale)));
}

export async function resize(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8_000_000) {
    throw new Error('Choose a JPEG, PNG or WebP up to 8 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 24_000_000) throw new Error('Image exceeds 24 megapixels.');
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = dimensions(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.8));
    if (result?.type !== 'image/webp' || result.size > 250_000) throw new Error('Choose a smaller image.');
    return result;
  } finally {
    bitmap.close();
  }
}
