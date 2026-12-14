// Generates the extension icons as real PNG files, without any image dependency.
// The mark is a rounded square with an accent gradient holding a page and the
// aside strip beside it.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
const SIZES = [16, 32, 48, 128];
const SUBSAMPLES = 4;

// --- PNG encoding ---------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = -1;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: truecolour with alpha
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0; // filter: none
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- Mark rendering -------------------------------------------------------

const DESIGN = 128; // the mark is designed on a 128x128 grid
const CORNER_RADIUS = 26;
const HALF = 58;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;

function insideRoundedSquare(x, y) {
  const qx = Math.abs(x - DESIGN / 2) - (HALF - CORNER_RADIUS);
  const qy = Math.abs(y - DESIGN / 2) - (HALF - CORNER_RADIUS);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - CORNER_RADIUS;
  return outside <= 0;
}

/** Signed-distance test for an axis-aligned rounded rectangle. */
function insideRoundedRect(x, y, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2 - r;
  const hy = (y1 - y0) / 2 - r;
  const dx = Math.abs(x - cx) - hx;
  const dy = Math.abs(y - cy) - hy;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r <= 0;
}

// Page (thinner, slightly shorter) and the aside strip next to it.
const PAGE = [26, 34, 62, 98, 10];
const ASIDE = [70, 26, 104, 102, 13];

function sample(x, y) {
  const t = clamp01((x + y) / (DESIGN * 2));
  const r = lerp(0x7d, 0x4c, t);
  const g = lerp(0x7f, 0x49, t);
  const b = lerp(0xf6, 0xc8, t);
  if (!insideRoundedSquare(x, y)) return [0, 0, 0, 0];
  if (insideRoundedRect(x, y, ...ASIDE)) return [255, 255, 255, 255];
  if (insideRoundedRect(x, y, ...PAGE)) return [255, 255, 255, 210];
  return [r, g, b, 255];
}

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = DESIGN / size;
  const step = 1 / SUBSAMPLES;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SUBSAMPLES; sy += 1) {
        for (let sx = 0; sx < SUBSAMPLES; sx += 1) {
          const x = (px + (sx + 0.5) * step) * scale;
          const y = (py + (sy + 0.5) * step) * scale;
          const [sr, sg, sb, sa] = sample(x, y);
          const alpha = sa / 255;
          r += sr * alpha;
          g += sg * alpha;
          b += sb * alpha;
          a += alpha;
        }
      }
      const count = SUBSAMPLES * SUBSAMPLES;
      const index = (py * size + px) * 4;
      if (a > 0) {
        rgba[index] = Math.round(r / a);
        rgba[index + 1] = Math.round(g / a);
        rgba[index + 2] = Math.round(b / a);
      }
      rgba[index + 3] = Math.round((a / count) * 255);
    }
  }
  return rgba;
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const file = join(OUT_DIR, `icon${size}.png`);
  writeFileSync(file, encodePng(size, size, render(size)));
  console.log(`icons: wrote ${file}`);
}