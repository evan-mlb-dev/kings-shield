// Reads and writes PNG files, for the scripts that fetch images
import { crc32, deflateSync, inflateSync } from 'node:zlib';

/**
 * Pixels (RGBA) of a PNG. `palette` replaces its own colours, the first one being transparent;
 * `firstIsClear` makes the first one transparent too in an indexed image that does not say it.
 */
export function decode(png, palette = null, firstIsClear = false) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const [depth, colour, , , interlaced] = png.subarray(24, 29);
  if (interlaced) throw new Error('interlaced PNG');
  let plte = null;
  let trns = null;
  const data = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + size);
    if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') data.push(body);
    at += size + 12;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour];
  const line = Math.ceil((width * channels * depth) / 8);
  const bpp = Math.max(1, (channels * depth) >> 3);
  const raw = inflateSync(Buffer.concat(data));
  const rows = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? rows[y * line + x - bpp] : 0;
      const b = y ? rows[(y - 1) * line + x] : 0;
      const c = y && x >= bpp ? rows[(y - 1) * line + x - bpp] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      rows[y * line + x] = raw[y * (line + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  const pixels = Buffer.alloc(width * height * 4);
  const sample = (x, y, channel) => {
    const i = x * channels + channel;
    if (depth === 8) return rows[y * line + i];
    if (depth === 16) return rows[y * line + i * 2];
    return (
      (rows[y * line + ((i * depth) >> 3)] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1)
    );
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = sample(x, y, 0);
      let rgba;
      if (palette) {
        // Indexed, or the same indexes drawn in greys (the first one white)
        const index =
          colour === 3 ? v : Math.round(((1 << depth) - 1 - v) / (((1 << depth) - 1) / 15));
        rgba = [...(palette[index] ?? [0, 0, 0]), index ? 255 : 0];
      } else if (colour === 3) {
        rgba = [...plte.subarray(v * 3, v * 3 + 3), trns?.[v] ?? (firstIsClear && !v ? 0 : 255)];
      } else if (colour === 6) {
        rgba = [v, sample(x, y, 1), sample(x, y, 2), sample(x, y, 3)];
      } else if (colour === 2) {
        rgba = [v, sample(x, y, 1), sample(x, y, 2), 255];
      } else {
        const grey = depth < 8 ? (v * 255) / ((1 << depth) - 1) : v;
        const seen = colour === 4 ? sample(x, y, 1) : trns && v === trns.readUInt16BE(0) ? 0 : 255;
        rgba = [grey, grey, grey, seen];
      }
      pixels.set(rgba, (y * width + x) * 4);
    }
  }
  return { width, height, pixels };
}

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
}

/** Lines of RGBA pixels, each after a 0 (no filter) */
export function encode(raw, width, height) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
