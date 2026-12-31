export class ImageError extends Error {
  readonly reason: 'image' | 'dimensions' | 'incomplete' | 'format';
  constructor(reason: ImageError['reason']) {
    super(reason);
    this.reason = reason;
  }
}

function checkSize(width: number, height: number) {
  if (!width || !height) throw new ImageError('image');
  if (Math.max(width,height) > 16000 || width * height > 40000000) {
    throw new ImageError('dimensions');
  }
}

// Android photos can append a video or gain map. Walk the primary JPEG's
// markers so a thumbnail's end marker inside EXIF can't truncate the photo.
function primaryJpeg(bytes: Uint8Array, view: DataView) {
  let offset = 2;
  let frame = false;
  let scanning = false;
  let sawScan = false;
  while (offset < bytes.length) {
    if (scanning) {
      offset = bytes.indexOf(0xff, offset);
      if (offset < 0) break;
    }
    if (bytes[offset] !== 0xff) throw new ImageError('image');
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    // Escaped FF bytes and restart markers are part of compressed scan data.
    if (scanning && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9) {
      if (!sawScan) throw new ImageError('image');
      return bytes.subarray(0, offset);
    }
    if (marker === 0 || (marker >= 0xd0 && marker <= 0xd8)) throw new ImageError('image');
    if (offset + 2 > bytes.length) break;
    const length = view.getUint16(offset);
    if (length < 2) throw new ImageError('image');
    if (offset + length > bytes.length) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
      if (frame || marker > 0xc2 || length < 11 || length !== 8 + 3 * bytes[offset + 7]) {
        throw new ImageError('image');
      }
      checkSize(view.getUint16(offset + 5), view.getUint16(offset + 3));
      frame = true;
    }
    scanning = marker === 0xda;
    if (scanning) {
      if (!frame || length < 8 || length !== 6 + 2 * bytes[offset + 2]) throw new ImageError('image');
      sawScan = true;
    }
    offset += length;
  }
  throw new ImageError('incomplete');
}

// Check the container and dimensions before forwarding only the still image.
// This is not a full pixel decoder.
export function checkImage(bytes: Uint8Array, mime: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === 'image/png' && bytes.length > 45 &&
      view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a &&
      view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 &&
      view.getUint32(bytes.length - 8) === 0x49454e44) {
    checkSize(view.getUint32(16), view.getUint32(20));
    return bytes;
  }
  if (mime === 'image/jpeg' && bytes.length >= 2 && view.getUint16(0) === 0xffd8) {
    return primaryJpeg(bytes, view);
  }
  throw new ImageError('format');
}

export async function bounded(source: Request | Response, limit: number) {
  if (!source.body || Number(source.headers.get('content-length')) > limit) throw Error('Invalid length');
  const reader = source.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw Error('Too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
