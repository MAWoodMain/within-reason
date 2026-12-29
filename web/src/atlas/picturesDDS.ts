// Decode just the top mip. BAR build pictures are usually BGRA, while the
// model skins and a few build pictures use 4x4 S3TC blocks.
export function decodeDDS(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const word = (offset: number) => view.getUint32(offset, true);
  if (buffer.byteLength < 128 || word(0) !== 0x20534444 || word(4) !== 124 || word(76) !== 32) {
    throw new Error('Invalid DDS header');
  }
  const width = word(16), height = word(12);
  if (!width || !height || width > 4096 || height > 4096) throw new Error('Invalid DDS dimensions');
  const bytes = new Uint8Array(buffer, 128);
  const flags = word(80);
  if (flags & 4) {
    const format = String.fromCharCode(...new Uint8Array(buffer, 84, 4));
    if (!['DXT1', 'DXT3', 'DXT5'].includes(format)) throw new Error('Unsupported DDS compression');
    const step = format === 'DXT1' ? 8 : 16;
    if (bytes.length < Math.ceil(width / 4) * Math.ceil(height / 4) * step) throw new Error('Truncated DDS blocks');
    const data = new Uint8ClampedArray(width * height * 4);
    const palette = new Uint8Array(16);
    const alpha = new Uint8Array(8);
    let start = 128;
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4, start += step) {
        const rgb = start + step - 8;
        const a = view.getUint16(rgb, true), b = view.getUint16(rgb + 2, true);
        makePalette(palette, a, b, format === 'DXT1' && a <= b);
        if (format === 'DXT5') makeAlpha(alpha, view.getUint8(start), view.getUint8(start + 1));
        const indices = word(rgb + 4);
        for (let i = 0; i < 16; i++) {
          const px = x + (i & 3), py = y + (i >> 2);
          if (px >= width || py >= height) continue;
          const dest = (py * width + px) * 4;
          const color = ((indices >>> (2 * i)) & 3) * 4;
          data[dest] = palette[color];
          data[dest + 1] = palette[color + 1];
          data[dest + 2] = palette[color + 2];
          if (format === 'DXT5') {
            // The 48-bit alpha index stream packs three bits per pixel.
            const bit = 3 * i;
            const pair = view.getUint16(start + 2 + (bit >> 3), true);
            data[dest + 3] = alpha[(pair >> (bit & 7)) & 7];
          } else if (format === 'DXT3') {
            const pair = view.getUint8(start + (i >> 1));
            data[dest + 3] = ((pair >> (4 * (i & 1))) & 15) * 17;
          } else {
            data[dest + 3] = palette[color + 3];
          }
        }
      }
    }
    return { width, height, data };
  }

  const stride = word(88) / 8;
  const bgr = word(92) === 0xff0000 && word(100) === 0xff;
  const rgb = word(92) === 0xff && word(100) === 0xff0000;
  if (!(flags & 64) || (!bgr && !rgb) || word(96) !== 0xff00 || (stride !== 3 && stride !== 4)) {
    throw new Error('Unsupported DDS pixel format');
  }
  if (bytes.length < width * height * stride) throw new Error('Truncated DDS pixels');
  const data = new Uint8ClampedArray(width * height * 4);
  const hasAlpha = stride === 4 && word(104) === 0xff000000;
  for (let i = 0, j = 0; i < data.length; i += 4, j += stride) {
    data[i] = bytes[j + (bgr ? 2 : 0)];
    data[i + 1] = bytes[j + 1];
    data[i + 2] = bytes[j + (bgr ? 0 : 2)];
    data[i + 3] = hasAlpha ? bytes[j + 3] : 255;
  }
  return { width, height, data };
}

function unpack565(table: Uint8Array, offset: number, color: number) {
  const r = color >> 11, g = (color >> 5) & 63, b = color & 31;
  table[offset] = (r << 3) | (r >> 2);
  table[offset + 1] = (g << 2) | (g >> 4);
  table[offset + 2] = (b << 3) | (b >> 2);
  table[offset + 3] = 255;
}

function makePalette(table: Uint8Array, a: number, b: number, transparent: boolean) {
  unpack565(table, 0, a);
  unpack565(table, 4, b);
  for (let c = 0; c < 4; c++) {
    const first = table[c], last = table[c + 4];
    table[8 + c] = transparent ? (first + last) / 2 : (2 * first + last) / 3;
    table[12 + c] = transparent ? 0 : (first + 2 * last) / 3;
  }
}

function makeAlpha(table: Uint8Array, a: number, b: number) {
  table[0] = a;
  table[1] = b;
  const n = a > b ? 7 : 5;
  for (let i = 1; i < n; i++) table[i + 1] = (a * (n - i) + b * i) / n;
  if (a <= b) {
    table[6] = 0;
    table[7] = 255;
  }
}
