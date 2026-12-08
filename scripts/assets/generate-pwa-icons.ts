import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..', '..');
const OUTPUT_DIR = resolve(ROOT, 'apps/web/public/icons');

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const COLOR_PAPER: Rgba = { r: 245, g: 241, b: 232, a: 255 }; // #f5f1e8
const COLOR_FRAME: Rgba = { r: 229, g: 220, b: 201, a: 255 }; // #e5dcc9
const COLOR_OCHRE: Rgba = { r: 180, g: 138, b: 62, a: 255 }; // #b48a3e
const COLOR_GREEN: Rgba = { r: 58, g: 107, b: 76, a: 255 }; // #3a6b4c
const COLOR_PATH: Rgba = { r: 245, g: 241, b: 232, a: 255 }; // narrow sunlit path inner highlight

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    const entry = CRC_TABLE[(c ^ byte) & 0xff] ?? 0;
    c = entry ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const lenBytes = Buffer.alloc(4);
  lenBytes.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBytes = Buffer.alloc(4);
  crcBytes.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBytes, typeBytes, data, crcBytes]);
}

function encodeRgbaPng(width: number, height: number, pixels: Uint8Array): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const rawScanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    rawScanlines[rowStart] = 0; // filter type 0
    const srcStart = y * stride;
    rawScanlines.set(pixels.subarray(srcStart, srcStart + stride), rowStart + 1);
  }

  const compressed = deflateSync(rawScanlines, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function sampleEmblemColor(
  nx: number,
  ny: number,
  options: { safeScale: number; showFrame: boolean },
): Rgba {
  // Subtle rounded inner frame for non-maskable icons
  if (options.showFrame) {
    const edgeDist = Math.min(nx, 1 - nx, ny, 1 - ny);
    if (edgeDist >= 0.035 && edgeDist <= 0.055) {
      return COLOR_FRAME;
    }
  }

  // Transform normalized coordinates into safe-zone artwork coordinates [0..1]
  const sx = 0.5 + (nx - 0.5) / options.safeScale;
  const sy = 0.5 + (ny - 0.5) / options.safeScale;

  // Ochre gable roof matching favicon.svg: M16 5 L22 14 H10 Z (in 32x32 grid -> normalized)
  if (
    pointInTriangle(
      sx,
      sy,
      16 / 32,
      5 / 32,
      23 / 32,
      14.2 / 32,
      9 / 32,
      14.2 / 32,
    )
  ) {
    return COLOR_OCHRE;
  }

  // Green narrow gate / upright pillar: x in [12.5/32 .. 19.5/32], y in [16/32 .. 27/32]
  if (sx >= 12.2 / 32 && sx <= 19.8 / 32 && sy >= 15.8 / 32 && sy <= 27.2 / 32) {
    // Inner narrow doorway path cutout widening slightly toward bottom
    const pathHalfWidth = (0.9 + ((sy - 16 / 32) / (11 / 32)) * 1.1) / 32;
    if (Math.abs(sx - 0.5) <= pathHalfWidth && sy >= 18.2 / 32) {
      return COLOR_PATH;
    }
    return COLOR_GREEN;
  }

  return COLOR_PAPER;
}

function renderIconPixels(
  size: number,
  options: { safeScale: number; showFrame: boolean },
): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const subOffsets = [0.25, 0.75] as const;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (const oy of subOffsets) {
        for (const ox of subOffsets) {
          const sample = sampleEmblemColor((x + ox) / size, (y + oy) / size, options);
          rSum += sample.r;
          gSum += sample.g;
          bSum += sample.b;
          aSum += sample.a;
        }
      }

      const idx = (y * size + x) * 4;
      pixels[idx] = Math.round(rSum / 4);
      pixels[idx + 1] = Math.round(gSum / 4);
      pixels[idx + 2] = Math.round(bSum / 4);
      pixels[idx + 3] = Math.round(aSum / 4);
    }
  }

  return pixels;
}

async function main(): Promise<void> {
  await mkdir(OUTPUT_DIR, { recursive: true });

  const targets = [
    { filename: 'icon-192.png', size: 192, safeScale: 0.9, showFrame: true },
    { filename: 'icon-512.png', size: 512, safeScale: 0.9, showFrame: true },
    { filename: 'icon-512-maskable.png', size: 512, safeScale: 0.72, showFrame: false },
    { filename: 'apple-touch-icon.png', size: 180, safeScale: 0.86, showFrame: false },
  ] as const;

  const summary: Array<{ file: string; size: number; bytes: number }> = [];
  for (const target of targets) {
    const pixels = renderIconPixels(target.size, {
      safeScale: target.safeScale,
      showFrame: target.showFrame,
    });
    const png = encodeRgbaPng(target.size, target.size, pixels);
    const outPath = resolve(OUTPUT_DIR, target.filename);
    await writeFile(outPath, png);
    summary.push({
      file: `apps/web/public/icons/${target.filename}`,
      size: target.size,
      bytes: png.length,
    });
  }

  console.log(JSON.stringify({ ok: true, icons: summary }, null, 2));
}

await main();
