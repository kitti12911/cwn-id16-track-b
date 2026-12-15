// Fixture generator for the conformance tests (SPEC section 9).
// Small, complete JPG / PNG files (real encoder output: jpeg-js for JPEG, node zlib + CRC-32 for PNG, so the web's
// G2 content check accepts them) named by the problem's mock format, the 5 MB edge files (a complete small image
// padded with zero bytes after EOI / IEND to exactly 5 × 1024 × 1024 and one byte more), and text items.
// Used two ways: in memory by the tests (payloads for setInputFiles) and on disk by gen-fixtures.ts.

import { deflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { getProblem } from '../../web/problems';
import type { BoundaryCase, Problem } from '../../web/problems';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // G2

export interface FilePayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** the problem under test: PROBLEM from env (CI sets it from the repository's .env), else 07 */
export function problemUnderTest(): Problem {
  return getProblem(process.env.PROBLEM || '07');
}

// ---------------------------------------------------------------------------------------------------------------
// Encoders

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** RGB pixel (x, y) of a simple gradient with a seed so different files differ */
function pixel(x: number, y: number, w: number, h: number, seed: number): [number, number, number] {
  return [
    (Math.floor((x * 255) / Math.max(1, w - 1)) + seed * 37) & 0xff,
    (Math.floor((y * 255) / Math.max(1, h - 1)) + seed * 91) & 0xff,
    ((x ^ y) * 4 + seed * 13) & 0xff,
  ];
}

type Px = (x: number, y: number) => [number, number, number];

/** p06 §4 / §5: gray (128, 128, 128) with the first `whiteRows` rows white (255, 255, 255) */
function grayPx(whiteRows = 0): Px {
  return (_x, y) => (y < whiteRows ? [255, 255, 255] : [128, 128, 128]);
}

export function encodePng(width: number, height: number, seed = 0, px?: Px): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const rows = Buffer.alloc(height * (1 + width * 3));
  let o = 0;
  for (let y = 0; y < height; y++) {
    rows[o++] = 0; // filter type None
    for (let x = 0; x < width; x++) {
      const [r, g, b] = px ? px(x, y) : pixel(x, y, width, height, seed);
      rows[o++] = r;
      rows[o++] = g;
      rows[o++] = b;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function encodeJpeg(width: number, height: number, seed = 0, px?: Px): Buffer {
  const data = Buffer.alloc(width * height * 4);
  let o = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = px ? px(x, y) : pixel(x, y, width, height, seed);
      data[o++] = r;
      data[o++] = g;
      data[o++] = b;
      data[o++] = 255;
    }
  return Buffer.from(jpeg.encode({ data, width, height }, 85).data);
}

// ---------------------------------------------------------------------------------------------------------------
// Payloads

/** default pixel size per problem: p04 §5 test images are 60 × 80 · p06 §4 128 × 128 gray; track A any small photo */
export function defaultImageSize(problem: Problem = problemUnderTest()): { width: number; height: number } {
  if (problem.id === '04') return { width: 60, height: 80 };
  if (problem.id === '06') return { width: 128, height: 128 };
  return { width: 64, height: 48 };
}

const cache = new Map<string, Buffer>();

/** one image file payload; the format follows the extension; padTo = total bytes (zero padding after the image) */
export function imageFile(
  name: string,
  size: { width: number; height: number; whiteRows?: number } = defaultImageSize(),
  padTo?: number,
  problem: Problem = problemUnderTest(),
): FilePayload {
  const isPng = /\.png$/i.test(name);
  // problems that count bright pixels (p06 R3) get the §4 gray image (+ white rows), others a gradient
  const px = problem.brightMin !== undefined ? grayPx(size.whiteRows) : undefined;
  const key = `${isPng ? 'png' : 'jpg'}:${size.width}x${size.height}:${padTo ?? 0}:${px ? `gray${size.whiteRows ?? 0}` : 'grad'}`;
  let buffer = cache.get(key);
  if (!buffer) {
    const img = isPng
      ? encodePng(size.width, size.height, size.width, px)
      : encodeJpeg(size.width, size.height, size.width, px);
    if (padTo !== undefined) {
      if (padTo < img.length) throw new Error(`padTo ${padTo} < image ${img.length}`);
      buffer = Buffer.concat([img, Buffer.alloc(padTo - img.length)]);
    } else buffer = img;
    cache.set(key, buffer);
  }
  return { name, mimeType: isPng ? 'image/png' : 'image/jpeg', buffer };
}

/** add a suffix before the extension, allowed by every mock format ("_a"): p5_nh0_nm1_nv0.jpg → p5_nh0_nm1_nv0_a.jpg */
export function withSuffix(name: string, suffix: string): string {
  const m = /^(.*?)(\.[A-Za-z0-9]+)$/.exec(name);
  return m ? `${m[1]}_${suffix}${m[2]}` : `${name}_${suffix}`;
}

/** what the test submits for a list of cases: unique file names (suffix _b, _c … on repeats) or the texts */
export interface Item {
  /** expected data-item: file name, or '1', '2' … (position in the batch) for text problems */
  key: string;
  file?: FilePayload;
  text?: string;
  expect?: string;
  label: string;
}

export function itemsFromCases(cases: BoundaryCase[], problem: Problem = problemUnderTest()): Item[] {
  const seen = new Map<string, number>();
  return cases.map((c, i) => {
    if (problem.itemKind === 'text')
      return { key: String(i + 1), text: c.input, expect: c.expect, label: `${c.rule} ${c.note ?? c.input}` };
    const n = seen.get(c.input) ?? 0;
    seen.set(c.input, n + 1);
    const name = n === 0 ? c.input : withSuffix(c.input, String.fromCharCode(97 + n)); // _b, _c …
    return {
      key: name,
      file: imageFile(name, c.image ?? defaultImageSize(problem), undefined, problem),
      expect: c.expect,
      label: `${c.rule} ${c.note ?? c.input}`,
    };
  });
}

/** a case of the problem with the given expected status (first one in boundaryCases, MOCK default preferred for OK) */
export function caseWithStatus(status: string, problem: Problem = problemUnderTest()): BoundaryCase {
  const cases = problem.boundaryCases;
  const found =
    (status === 'OK' ? cases.find((c) => c.rule === 'MOCK' && c.expect === 'OK') : undefined) ??
    cases.find((c) => c.expect === status && c.rule !== 'MOCK');
  if (!found) throw new Error(`problem ${problem.id}: no boundary case with expect ${status}`);
  return found;
}

/**
 * n items that all give `status`. Images: unique names (case name + suffix tag + number [+ _extra]). Texts: the case
 * text (+ ' ' + extra). `extra` is what the mock must see (e.g. 'fail2_<run>', 'poison'); the mock prefix stays first.
 */
export function makeItems(status: string, n: number, tag: string, extra = '', problem = problemUnderTest()): Item[] {
  const c = caseWithStatus(status, problem);
  const out: Item[] = [];
  for (let i = 1; i <= n; i++) {
    const t = `${tag}${String(i).padStart(3, '0')}${extra ? '_' + extra : ''}`;
    // text: the case text as is (rows are told apart by position); only `extra` is appended so the mock sees it
    if (problem.itemKind === 'text')
      out.push({ key: String(i), text: extra ? `${c.input} ${extra}` : c.input, expect: status, label: t });
    else {
      const name = withSuffix(c.input, t);
      out.push({ key: name, file: imageFile(name, c.image ?? defaultImageSize(problem), undefined, problem), expect: status, label: t });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// G2 edge items

/** text of exactly n code points after trim (Thai with vowels / tone marks, each counted as 1), no mock prefix */
export function textOfLength(n: number): string {
  const base = [...'สินค้าที่สั่งมาถึงแล้วคุณภาพดีมาก'];
  const out: string[] = [];
  while (out.length < n) out.push(...base);
  return out.slice(0, n).join('');
}

/** G2 image edge: the default OK image padded to exactly `bytes` */
export function edgeImage(bytes: number, tag: string, problem = problemUnderTest()): Item {
  const c = caseWithStatus('OK', problem);
  const name = withSuffix(c.input, tag);
  return {
    key: name,
    file: imageFile(name, c.image ?? defaultImageSize(problem), bytes, problem),
    expect: 'OK',
    label: `${bytes} bytes`,
  };
}
