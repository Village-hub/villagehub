export async function readImage(request) {
  if (request.headers.get('content-type') !== 'image/webp' || !request.body ||
      Number(request.headers.get('content-length')) > 250000) return null;
  const length = Number(request.headers.get('content-length'));
  const buffer = new Uint8Array(Number.isInteger(length) && length > 0 ? length : 250000);
  const reader = request.body.getReader();
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return size === buffer.length ? buffer : buffer.slice(0, size);
    if (size + value.length > buffer.length) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, size);
    size += value.length;
  }
}

// Accept only a bare lossy WebP key frame. Reject EXIF, XMP, alpha, animation,
// extra chunks, scaling flags and oversized dimensions before allocating pixels.
export async function validCover(bytes, decode) {
  if (!bytes || bytes.length < 30 || bytes.length > 250000) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const length = view.getUint32(16, true);
  const width = view.getUint16(26, true);
  const height = view.getUint16(28, true);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(4, true) !== bytes.length - 8 ||
      view.getUint32(8) !== 0x57454250 || view.getUint32(12) !== 0x56503820 ||
      20 + length + (length % 2) !== bytes.length || (length % 2 && bytes.at(-1) !== 0) ||
      (bytes[20] & 1) || bytes[23] !== 157 || bytes[24] !== 1 || bytes[25] !== 42 ||
      !width || width > 640 || height > 360 || width * 9 !== height * 16) return false;
  try {
    const pixels = await decode(bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer : new Uint8Array(bytes).buffer);
    return pixels.width === width && pixels.height === height;
  } catch {
    return false;
  }
}

// Force a full decode to a different format. Discard the PNG after checking its
// dimensions. Only the original metadata-free WebP goes into private storage.
export async function decodeImage(images, bytes) {
  const output = await images.input(new Response(bytes).body).output({ format: 'image/png' });
  const response = output.response();
  if (!response.ok) throw new Error('Image decode failed');
  const png = new DataView(await response.arrayBuffer());
  if (png.getUint32(0) !== 0x89504e47 || png.getUint32(4) !== 0x0d0a1a0a ||
      png.getUint32(12) !== 0x49484452 || png.getUint32(png.byteLength - 8) !== 0x49454e44) {
    throw new Error('Incomplete decoded image');
  }
  return { width: png.getUint32(16), height: png.getUint32(20) };
}
