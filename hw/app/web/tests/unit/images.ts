// Real image fixtures for the G2 content check. The base64 files were written by Pillow (PIL) and decode there;
// pngFile() builds a real PNG with node:zlib (deflate + CRC-32), checked to open in Pillow too.

import { crc32, deflateSync } from 'node:zlib';

const b64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

export const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Pillow: 1×1 RGB baseline JPEG (DQT, SOF0, DHT, SOS, EOI) */
export const JPG_1X1 = b64(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDwKiiivzI/uM//2Q==',
);
/** Pillow: 24×16 RGB progressive JPEG (SOF2, several scans) */
export const JPG_PROGRESSIVE = b64(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wgARCAAQABgDASIAAhEBAxEB/8QAFwAAAwEAAAAAAAAAAAAAAAAAAAIDAf/EABYBAQEBAAAAAAAAAAAAAAAAAAMBAv/aAAwDAQACEAMQAAABfEvMSJjp/8QAGhABAQACAwAAAAAAAAAAAAAAAgEAAxESIf/aAAgBAQABBQJBiyylHlLtc1wyeVf/xAAaEQACAgMAAAAAAAAAAAAAAAAAAhJCUbHB/9oACAEDAQE/AZYFjZddP//EABsRAAEEAwAAAAAAAAAAAAAAAAEAAxEiQaHw/9oACAECAQE/AcTKabBFu2v/xAAfEAACAgIBBQAAAAAAAAAAAAABEQAxEiFBAiIyYdH/2gAIAQEABj8CzGyN04wAV74h7mRBiPEr7H0gq6i4q0p//8QAHxAAAgIBBAMAAAAAAAAAAAAAAREhMQBRYaHwQbHx/9oACAEBAAE/IRM7t0NaDk6DbBQyQkMRu2NvBgEzw2WrMwh9wgKqafAT69LBYNcpiKXeMDzwcgQ6rQ5//9oADAMBAAIAAwAAABDnD//EAB0RAAIBBAMAAAAAAAAAAAAAAAERIQAxQWFxkdH/2gAIAQMBAT8QwEkXHQZAi6tjVLJk4Ieq/8QAHhEAAQMEAwAAAAAAAAAAAAAAEQABMSFBUcFxkbH/2gAIAQIBAT8QIlCt2g+imwj9jvGMcN9Bf//EABsQAQEBAAMBAQAAAAAAAAAAAAERIQAxUUGR/9oACAEBAAE/EBWIqCUChlf0EFPIhSpxsdXsCtda04jYoSADEYfhGRNuzdHARUwsBek2+0GX4Tbywpq1Q2mYeG/AVFilRBFrrvV5/9k=',
);
/** Pillow: 9×7 grayscale JPEG (one component) */
export const JPG_GRAY = b64(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAHAAkBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/ALyxDT9f06wsW1AawTItosc0cQMcTMpib5SrBUhhA3YByTyRta/9gt/+g2P/AAXWn/yLX//Z',
);
/** Pillow: 13×11 palette PNG (PLTE, colour type 3) */
export const PNG_PALETTE = b64(
  'iVBORw0KGgoAAAANSUhEUgAAAA0AAAALCAMAAACTbPdTAAACplBMVEUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAzAABmAACZAADMAAD/AAAAMwAzMwBmMwCZMwDMMwD/MwAAZgAzZgBmZgCZZgDMZgD/ZgAAmQAzmQBmmQCZmQDMmQD/mQAAzAAzzABmzACZzADMzAD/zAAA/wAz/wBm/wCZ/wDM/wD//wAAADMzADNmADOZADPMADP/ADMAMzMzMzNmMzOZMzPMMzP/MzMAZjMzZjNmZjOZZjPMZjP/ZjMAmTMzmTNmmTOZmTPMmTP/mTMAzDMzzDNmzDOZzDPMzDP/zDMA/zMz/zNm/zOZ/zPM/zP//zMAAGYzAGZmAGaZAGbMAGb/AGYAM2YzM2ZmM2aZM2bMM2b/M2YAZmYzZmZmZmaZZmbMZmb/ZmYAmWYzmWZmmWaZmWbMmWb/mWYAzGYzzGZmzGaZzGbMzGb/zGYA/2Yz/2Zm/2aZ/2bM/2b//2YAAJkzAJlmAJmZAJnMAJn/AJkAM5kzM5lmM5mZM5nMM5n/M5kAZpkzZplmZpmZZpnMZpn/ZpkAmZkzmZlmmZmZmZnMmZn/mZkAzJkzzJlmzJmZzJnMzJn/zJkA/5kz/5lm/5mZ/5nM/5n//5kAAMwzAMxmAMyZAMzMAMz/AMwAM8wzM8xmM8yZM8zMM8z/M8wAZswzZsxmZsyZZszMZsz/ZswAmcwzmcxmmcyZmczMmcz/mcwAzMwzzMxmzMyZzMzMzMz/zMwA/8wz/8xm/8yZ/8zM/8z//8wAAP8zAP9mAP+ZAP/MAP//AP8AM/8zM/9mM/+ZM//MM///M/8AZv8zZv9mZv+ZZv/MZv//Zv8Amf8zmf9mmf+Zmf/Mmf//mf8AzP8zzP9mzP+ZzP/MzP//zP8A//8z//9m//+Z///M//////91g91EAAAApUlEQVR4nAGaAGX/ABlfjIudRzAmhrkXQz8AhHfZnH6MW0OcpKdSRACwLjiDbM92VURje5GtAC9KFz/ftchJfI+IOYMAfQtkYqrGX1qKSaRcRwCiqUjOq6ERGTV0ajkmADAMm7Y7tlyYfRxIXI8AYj48tM+2nt6DDmI1wwBBQnx+0Td61DMvoZiiAKI4o49TfJkXRXy/PooA0E6iiMSxOIWMNMqqOtlzQFg5IkpsAAAAAElFTkSuQmCC',
);
/** Pillow: 7×5 RGBA PNG */
export const PNG_RGBA = b64(
  'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAAnElEQVR4nAGRAG7/AIpd/3ThvPb0f9dZP5fYFNhcCtfqoH8fa6cD85EBApdcBV+2l1+GRR4HuxtyrjXmWOk7uQyBXw53CARwCwLbMuiwuF7AxsfUWHAoMlRdOrtFC2Qe/a80Alp846I2Y9cGKxUYwBux/qancobMaOlQ9xwEWNgCm0hH6RcGrERV+qts3DoJ60RSXsPs+8qi6mSN+khwRNTGaR54AAAAAElFTkSuQmCC',
);
/** Pillow: 17×3 1-bit grayscale PNG (rows are 3 bytes + filter byte) */
export const PNG_1BIT = b64('iVBORw0KGgoAAAANSUhEUgAAABEAAAADAQAAAABdCNnHAAAAFElEQVR4nGPYJc7AePXHZoZELQYAGZED3nZA4McAAAAASUVORK5CYII=');

/** one PNG chunk with its real CRC-32 */
export function pngChunk(type: string, data: Uint8Array | number[] = []): Uint8Array {
  const body = new Uint8Array([...Buffer.from(type, 'latin1'), ...data]);
  const out = new Uint8Array(12 + body.length - 4);
  const len = body.length - 4;
  out.set([len >>> 24, (len >>> 16) & 255, (len >>> 8) & 255, len & 255]);
  out.set(body, 4);
  const crc = crc32(body);
  out.set([crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255], 8 + len);
  return out;
}

const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/**
 * A real w×h 8-bit RGB PNG (filter 0 rows, zlib via node:zlib). `rows` overrides the filtered pixel stream
 * (to build broken files with valid CRCs); `idatSplit` cuts the zlib stream over that many IDAT chunks.
 */
export function pngFile(w = 1, h = 1, opts: { rows?: Uint8Array; idatSplit?: number; interlace?: number } = {}): Uint8Array {
  const interlace = opts.interlace ?? 0;
  // [width, height] of each pass (Adam7 when interlaced)
  const passes =
    interlace === 0
      ? [[w, h]]
      : ADAM7.map(([x0, y0, dx, dy]) => [Math.ceil((w - x0) / dx), Math.ceil((h - y0) / dy)]).filter(([pw, ph]) => pw > 0 && ph > 0);
  let raw = opts.rows;
  if (!raw) {
    const rows: number[] = [];
    for (const [pw, ph] of passes)
      for (let y = 0; y < ph; y++) {
        rows.push(0);
        for (let x = 0; x < pw * 3; x++) rows.push((x * 7 + y * 13 + pw) & 255);
      }
    raw = new Uint8Array(rows);
  }
  const z = new Uint8Array(deflateSync(raw));
  const split = Math.max(1, opts.idatSplit ?? 1);
  const step = Math.ceil(z.length / split);
  const idats: Uint8Array[] = [];
  for (let i = 0; i < z.length; i += step) idats.push(pngChunk('IDAT', z.subarray(i, i + step)));
  const ihdr = pngChunk('IHDR', [...be32(w), ...be32(h), 8, 2, 0, 0, interlace]);
  return concat(new Uint8Array(PNG_SIG), ihdr, ...idats, pngChunk('IEND'));
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** a real JPEG: the 1×1 Pillow file */
export const jpgFile = () => JPG_1X1.slice();

/** the 1×1 JPEG with its SOF0 width / height bytes replaced */
export function jpgWithSize(w: number, h: number): Uint8Array {
  const b = JPG_1X1.slice();
  for (let i = 2; i + 9 < b.length; i++)
    if (b[i] === 0xff && b[i + 1] === 0xc0) {
      b.set([h >> 8, h & 255, w >> 8, w & 255], i + 5);
      return b;
    }
  throw new Error('no SOF0');
}

/**
 * A real 8-bit PNG of any colour type from a pixel function (samples per pixel = channels of the colour type).
 * Every row uses filter (row index % 5), encoded for real, so a decoder must undo Sub / Up / Average / Paeth.
 * interlace 1 = Adam7 (each pass filtered on its own). depth 16: each sample s is written as s × 257 + lo16.
 */
export function encodePng(
  w: number,
  h: number,
  px: (x: number, y: number) => number[],
  opts: { color?: number; depth?: 8 | 16; interlace?: number; plte?: number[]; lo16?: number } = {},
): Uint8Array {
  const color = opts.color ?? 2;
  const depth = opts.depth ?? 8;
  const interlace = opts.interlace ?? 0;
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color as 0 | 2 | 3 | 4 | 6];
  const bpp = (ch * depth) / 8;
  const passes =
    interlace === 0
      ? [[0, 0, 1, 1]]
      : ADAM7;
  const out: number[] = [];
  for (const [x0, y0, dx, dy] of passes) {
    const pw = Math.ceil((w - x0) / dx);
    const ph = Math.ceil((h - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    let prev = new Array(pw * bpp).fill(0);
    for (let j = 0; j < ph; j++) {
      const raw: number[] = [];
      for (let i = 0; i < pw; i++)
        for (const s of px(x0 + i * dx, y0 + j * dy)) {
          if (depth === 8) raw.push(s & 255);
          else {
            const v = Math.min(65535, s * 257 + (opts.lo16 ?? 0));
            raw.push(v >> 8, v & 255);
          }
        }
      const f = j % 5;
      out.push(f);
      for (let k = 0; k < raw.length; k++) {
        const a = k >= bpp ? raw[k - bpp] : 0;
        const b = prev[k];
        const c = k >= bpp ? prev[k - bpp] : 0;
        let pred = 0;
        if (f === 1) pred = a;
        else if (f === 2) pred = b;
        else if (f === 3) pred = (a + b) >> 1;
        else if (f === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        out.push((raw[k] - pred) & 255);
      }
      prev = raw;
    }
  }
  const ihdr = pngChunk('IHDR', [...be32(w), ...be32(h), depth, color, 0, 0, interlace]);
  const plte = opts.plte ? [pngChunk('PLTE', opts.plte)] : [];
  return concat(new Uint8Array(PNG_SIG), ihdr, ...plte, pngChunk('IDAT', new Uint8Array(deflateSync(new Uint8Array(out)))), pngChunk('IEND'));
}

/** p06 test image (§4 / §5): w × h RGB PNG, the top `whiteRows` rows white (255, 255, 255), the rest gray (128, 128, 128) */
export function grayPng(w: number, h: number, whiteRows = 0): Uint8Array {
  return encodePng(w, h, (_x, y) => (y < whiteRows ? [255, 255, 255] : [128, 128, 128]));
}
