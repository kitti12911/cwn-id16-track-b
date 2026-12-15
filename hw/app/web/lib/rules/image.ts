// G2 content check: is this a whole, well-formed JPEG / PNG? Pure functions, no imports (no node:zlib, so it bundles anywhere).
// PNG is checked down to the pixel stream: chunk CRCs, IHDR fields, PLTE, consecutive IDAT, zlib header + inflate +
// Adler-32, and exactly the byte count the IHDR promises with a valid filter byte on every row.
// JPEG is checked by its marker structure: DQT, DHT (Huffman frames), SOFn fields, SOS fields, entropy-coded data, EOI.
// Bytes after IEND / EOI are allowed (zero padding up to the 5 MB edge stays a valid image).

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array, start = 0, end = buf.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];

// ---------------------------------------------------------------------------------------------------------------
// Inflate (RFC 1951) that does not keep the whole output: bytes go to `sink(out, from, to)` in pieces of up to
// 32 KiB while a 32 KiB history window is kept for back-references. Huffman codes are decoded with lookup tables.
// Returns the byte offset right after the deflate stream, or -1 when the stream is broken or sink() returns false.

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
  8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** lookup table indexed by the next `bits` input bits (LSB first): entry = symbol << 4 | code length, 0 = no code */
interface Huffman {
  table: Int32Array;
  bits: number;
}

/** canonical Huffman table; null when the lengths over-subscribe (incomplete codes are allowed, as zlib does) */
function huffman(lengths: ArrayLike<number>, n: number): Huffman | null {
  const count = new Uint16Array(16);
  for (let s = 0; s < n; s++) count[lengths[s]]++;
  count[0] = 0;
  let left = 1;
  let maxLen = 1;
  for (let len = 1; len < 16; len++) {
    left = (left << 1) - count[len];
    if (left < 0) return null;
    if (count[len]) maxLen = len;
  }
  const next = new Uint16Array(16);
  for (let len = 1, code = 0; len < 16; len++) {
    code = (code + count[len - 1]) << 1;
    next[len] = code;
  }
  const table = new Int32Array(1 << maxLen);
  for (let s = 0; s < n; s++) {
    const len = lengths[s];
    if (!len) continue;
    const code = next[len]++;
    let rev = 0;
    for (let k = 0; k < len; k++) rev |= ((code >> k) & 1) << (len - 1 - k);
    for (let r = rev; r < table.length; r += 1 << len) table[r] = (s << 4) | len;
  }
  return { table, bits: maxLen };
}

const FIXED = (() => {
  const l = new Uint8Array(288);
  l.fill(8, 0, 144);
  l.fill(9, 144, 256);
  l.fill(7, 256, 280);
  l.fill(8, 280, 288);
  return { lit: huffman(l, 288)!, dist: huffman(new Uint8Array(30).fill(5), 30)! };
})();

class BrokenStream extends Error {}

const WINDOW = 32768;

export function inflateRaw(
  src: Uint8Array,
  start: number,
  end: number,
  sink: (out: Uint8Array, from: number, to: number) => boolean,
): number {
  let pos = start;
  let bitBuf = 0;
  let bitCnt = 0;
  // out[0, WINDOW) holds history once full; bytes [flushed, op) are not yet given to sink
  const out = new Uint8Array(2 * WINDOW + 258);
  let op = 0;
  let flushed = 0;
  let total = 0;
  const flush = () => {
    if (!sink(out, flushed, op)) throw new BrokenStream();
    out.copyWithin(0, op - WINDOW, op);
    op = WINDOW;
    flushed = WINDOW;
  };
  const need = (n: number) => {
    while (bitCnt < n) {
      if (pos >= end) throw new BrokenStream();
      bitBuf |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
  };
  const bits = (n: number): number => {
    if (n === 0) return 0;
    need(n);
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return v;
  };
  const decode = (h: Huffman): number => {
    // top up to h.bits when the input allows, else work with what is left
    while (bitCnt < h.bits && pos < end) {
      bitBuf |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
    const e = h.table[bitBuf & ((1 << h.bits) - 1)];
    const len = e & 15;
    if (len === 0 || len > bitCnt) throw new BrokenStream();
    bitBuf >>>= len;
    bitCnt -= len;
    return e >> 4;
  };
  try {
    let last = 0;
    do {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        // stored: drop the rest of the byte; whole bytes already in the bit buffer go back to the input
        pos -= bitCnt >> 3;
        bitBuf = 0;
        bitCnt = 0;
        if (pos + 4 > end) return -1;
        const len = src[pos] | (src[pos + 1] << 8);
        if ((len ^ 0xffff) !== (src[pos + 2] | (src[pos + 3] << 8))) return -1;
        pos += 4;
        if (pos + len > end) return -1;
        for (let i = 0; i < len; i++) {
          out[op++] = src[pos++];
          if (op >= 2 * WINDOW) flush();
        }
        total += len;
        continue;
      }
      let lit: Huffman;
      let dist: Huffman;
      if (type === 1) {
        ({ lit, dist } = FIXED);
      } else if (type === 2) {
        const nlen = bits(5) + 257;
        const ndist = bits(5) + 1;
        const ncode = bits(4) + 4;
        if (nlen > 286 || ndist > 30) return -1;
        const cl = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) cl[CL_ORDER[i]] = bits(3);
        const clh = huffman(cl, 19);
        if (!clh) return -1;
        const lengths = new Uint8Array(nlen + ndist);
        for (let i = 0; i < nlen + ndist; ) {
          const sym = decode(clh);
          if (sym < 16) {
            lengths[i++] = sym;
            continue;
          }
          let rep = 0;
          let val = 0;
          if (sym === 16) {
            if (i === 0) return -1;
            val = lengths[i - 1];
            rep = 3 + bits(2);
          } else if (sym === 17) rep = 3 + bits(3);
          else rep = 11 + bits(7);
          if (i + rep > nlen + ndist) return -1;
          while (rep--) lengths[i++] = val;
        }
        if (lengths[256] === 0) return -1;
        const lh = huffman(lengths.subarray(0, nlen), nlen);
        const dh = huffman(lengths.subarray(nlen), ndist);
        if (!lh || !dh) return -1;
        lit = lh;
        dist = dh;
      } else return -1;
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) {
          out[op++] = sym;
          total++;
        } else if (sym === 256) break;
        else {
          const li = sym - 257;
          if (li >= 29) return -1;
          const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
          const di = decode(dist);
          if (di >= 30) return -1;
          const d = DIST_BASE[di] + bits(DIST_EXTRA[di]);
          if (d > total || d > WINDOW) return -1;
          for (let k = 0; k < len; k++, op++) out[op] = out[op - d];
          total += len;
        }
        if (op >= 2 * WINDOW) flush();
      }
    } while (!last);
    if (op > flushed && !sink(out, flushed, op)) return -1;
  } catch (e) {
    if (e instanceof BrokenStream) return -1;
    throw e;
  }
  // bytes read ahead into the bit buffer belong to what follows the stream (the Adler-32)
  return pos - (bitCnt >> 3);
}

// ---------------------------------------------------------------------------------------------------------------
// PNG

const PNG_DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const PNG_CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

export function isValidPng(buf: Uint8Array): boolean {
  if (buf.length < 8 || !PNG_SIG.every((b, i) => buf[i] === b)) return false;
  let i = 8;
  let ihdr: { w: number; h: number; depth: number; color: number; interlace: number } | null = null;
  let plte = false;
  let idatDone = false;
  const idat: [number, number][] = [];
  for (;;) {
    if (i + 12 > buf.length) return false;
    const len = u32(buf, i);
    if (len > 0x7fffffff || i + 12 + len > buf.length) return false;
    const type = String.fromCharCode(buf[i + 4], buf[i + 5], buf[i + 6], buf[i + 7]);
    if (!/^[A-Za-z]{4}$/.test(type)) return false;
    if (crc32(buf, i + 4, i + 8 + len) !== u32(buf, i + 8 + len)) return false;
    const d = i + 8;
    if (!ihdr && type !== 'IHDR') return false;
    if (idat.length > 0 && type !== 'IDAT') idatDone = true;
    if (type === 'IHDR') {
      if (ihdr || len !== 13) return false;
      const w = u32(buf, d);
      const h = u32(buf, d + 4);
      const [depth, color, comp, filter, interlace] = [buf[d + 8], buf[d + 9], buf[d + 10], buf[d + 11], buf[d + 12]];
      if (w < 1 || h < 1 || w > 0x7fffffff || h > 0x7fffffff) return false;
      if (!PNG_DEPTHS[color]?.includes(depth) || comp !== 0 || filter !== 0 || interlace > 1) return false;
      ihdr = { w, h, depth, color, interlace };
    } else if (type === 'PLTE') {
      if (plte || idat.length > 0 || len % 3 !== 0 || len < 3 || len > 768) return false;
      if (ihdr!.color === 0 || ihdr!.color === 4) return false;
      if (ihdr!.color === 3 && len / 3 > 1 << ihdr!.depth) return false;
      plte = true;
    } else if (type === 'IDAT') {
      if (idatDone) return false; // IDAT chunks must be consecutive
      idat.push([d, d + len]);
    } else if (type === 'IEND') {
      if (len !== 0 || idat.length === 0) return false;
      break;
    } else if (type.charCodeAt(0) < 0x61) return false; // unknown critical chunk
    i += 12 + len;
  }
  const { w, h, depth, color, interlace } = ihdr!;
  if (color === 3 && !plte) return false;
  return pixelStreamOk(buf, idat, rowPlan(w, h, depth * PNG_CHANNELS[color], interlace));
}

/** rows of the filtered stream as [row count, bytes per row including the filter byte] */
function rowPlan(w: number, h: number, bitsPerPixel: number, interlace: number): [number, number][] {
  const rowBytes = (pw: number) => 1 + Math.ceil((pw * bitsPerPixel) / 8);
  if (interlace === 0) return [[h, rowBytes(w)]];
  const plan: [number, number][] = [];
  for (const [x0, y0, dx, dy] of ADAM7) {
    const pw = Math.ceil((w - x0) / dx);
    const ph = Math.ceil((h - y0) / dy);
    if (pw > 0 && ph > 0) plan.push([ph, rowBytes(pw)]);
  }
  return plan;
}

/** zlib stream over the IDAT data: header, inflate, Adler-32, exact byte count, filter byte 0–4 on every row */
function pixelStreamOk(buf: Uint8Array, parts: [number, number][], plan: [number, number][]): boolean {
  let size = 0;
  for (const [s, e] of parts) size += e - s;
  const z = new Uint8Array(size);
  let o = 0;
  for (const [s, e] of parts) {
    z.set(buf.subarray(s, e), o);
    o += e - s;
  }
  if (z.length < 6) return false;
  const cmf = z[0];
  const flg = z[1];
  if ((cmf & 0x0f) !== 8 || cmf >> 4 > 7 || (cmf * 256 + flg) % 31 !== 0 || flg & 0x20) return false;
  let expected = 0;
  for (const [rows, bytes] of plan) expected += rows * bytes;
  let part = 0;
  let rowsLeft = plan[0][0];
  let nextFilter = 0; // offset in the stream of the next row's filter byte
  let n = 0;
  let a = 1;
  let b = 0;
  const end = inflateRaw(z, 2, z.length, (out, from, to) => {
    if (n + (to - from) > expected) return false;
    while (nextFilter < n + (to - from)) {
      if (out[from + nextFilter - n] > 4) return false;
      nextFilter += plan[part][1];
      if (--rowsLeft === 0 && part + 1 < plan.length) rowsLeft = plan[++part][0];
    }
    for (let i = from; i < to; ) {
      const stop = Math.min(to, i + 5552); // Adler-32 sums stay exact below 2^53 for 5552 bytes
      for (; i < stop; i++) {
        a += out[i];
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
    n += to - from;
    return true;
  });
  if (end < 0 || n !== expected || end + 4 !== z.length) return false;
  return u32(z, end) === ((b << 16) | a) >>> 0;
}

// ---------------------------------------------------------------------------------------------------------------
// PNG pixel count (06 R3: W = pixels with R ≥ min and G ≥ min and B ≥ min, P = width × height)
//
// Colour per pixel as an 8-bit RGB triple: gray g → (g, g, g); palette index → PLTE entry (an index outside the
// palette → black); alpha is ignored (the colour values are compared, as a decoder that drops alpha shows them);
// 16-bit samples use their high byte (v >> 8, as Pillow reads 16-bit RGB); 1/2/4-bit gray is scaled to 0–255
// (v × 255 / (2^d − 1)). Interlaced files: every pass pixel is one image pixel, so passes are counted as they come.

export interface BrightCount {
  bright: number; // W
  total: number; // P
  width: number;
  height: number;
}

/** W and P of a PNG, or null when the file is not a valid PNG (isValidPng) */
export function pngBrightCount(buf: Uint8Array, min: number): BrightCount | null {
  if (!isValidPng(buf)) return null;
  let i = 8;
  let w = 0;
  let h = 0;
  let depth = 8;
  let color = 2;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  const parts: [number, number][] = [];
  for (;;) {
    const len = u32(buf, i);
    const type = String.fromCharCode(buf[i + 4], buf[i + 5], buf[i + 6], buf[i + 7]);
    const d = i + 8;
    if (type === 'IHDR') {
      w = u32(buf, d);
      h = u32(buf, d + 4);
      depth = buf[d + 8];
      color = buf[d + 9];
      interlace = buf[d + 12];
    } else if (type === 'PLTE') palette = buf.subarray(d, d + len);
    else if (type === 'IDAT') parts.push([d, d + len]);
    else if (type === 'IEND') break;
    i += 12 + len;
  }
  const channels = PNG_CHANNELS[color];
  const bitsPerPixel = depth * channels;
  const fbpp = Math.max(1, bitsPerPixel >> 3); // filter distance in bytes
  const passes: [number, number][] =
    interlace === 0
      ? [[w, h]]
      : ADAM7.map(([x0, y0, dx, dy]) => [Math.ceil((w - x0) / dx), Math.ceil((h - y0) / dy)] as [number, number]).filter(
          ([pw, ph]) => pw > 0 && ph > 0,
        );
  const maxRow = 1 + Math.ceil((w * bitsPerPixel) / 8);
  let cur = new Uint8Array(maxRow);
  let prev = new Uint8Array(maxRow);
  let pass = 0;
  let rowsLeft = passes[0][1];
  let rowLen = 1 + Math.ceil((passes[0][0] * bitsPerPixel) / 8);
  let fill = 0;
  let bright = 0;
  const lowScale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
  const sample = (row: Uint8Array, x: number, c: number): number => {
    if (depth === 8) return row[1 + x * channels + c];
    if (depth === 16) return row[1 + (x * channels + c) * 2];
    const bit = (x * channels + c) * depth;
    return (row[1 + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
  };
  const countRow = (row: Uint8Array, pw: number) => {
    for (let x = 0; x < pw; x++) {
      let r: number;
      let g: number;
      let b: number;
      if (color === 3) {
        const k = sample(row, x, 0) * 3;
        if (palette && k + 2 < palette.length) [r, g, b] = [palette[k], palette[k + 1], palette[k + 2]];
        else r = g = b = 0;
      } else if (color === 0 || color === 4) {
        r = g = b = depth < 8 ? Math.round(sample(row, x, 0) * lowScale) : sample(row, x, 0);
      } else {
        r = sample(row, x, 0);
        g = sample(row, x, 1);
        b = sample(row, x, 2);
      }
      if (r >= min && g >= min && b >= min) bright++;
    }
  };
  const unfilter = (row: Uint8Array, up: Uint8Array, len: number) => {
    const f = row[0];
    for (let k = 1; k < len; k++) {
      const a = k > fbpp ? row[k - fbpp] : 0;
      const c = k > fbpp ? up[k - fbpp] : 0;
      const bb = up[k];
      let v = row[k];
      if (f === 1) v += a;
      else if (f === 2) v += bb;
      else if (f === 3) v += (a + bb) >> 1;
      else if (f === 4) {
        const p = a + bb - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - bb);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? bb : c;
      }
      row[k] = v & 0xff;
    }
  };
  let size = 0;
  for (const [s, e] of parts) size += e - s;
  const z = new Uint8Array(size);
  let o = 0;
  for (const [s, e] of parts) {
    z.set(buf.subarray(s, e), o);
    o += e - s;
  }
  const end = inflateRaw(z, 2, z.length, (out, from, to) => {
    for (let k = from; k < to; k++) {
      if (pass >= passes.length) return true; // isValidPng checked the exact length
      cur[fill++] = out[k];
      if (fill === rowLen) {
        unfilter(cur, prev, rowLen);
        countRow(cur, passes[pass][0]);
        [cur, prev] = [prev, cur];
        fill = 0;
        if (--rowsLeft === 0) {
          pass++;
          if (pass < passes.length) {
            rowsLeft = passes[pass][1];
            rowLen = 1 + Math.ceil((passes[pass][0] * bitsPerPixel) / 8);
            prev.fill(0); // a new pass starts with an empty "row above"
          }
        }
      }
    }
    return true;
  });
  if (end < 0) return null;
  return { bright, total: w * h, width: w, height: h };
}

// ---------------------------------------------------------------------------------------------------------------
// JPEG

const isSofMarker = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

/**
 * A DHT table's 16 code-length counts build a canonical prefix code (libjpeg jpeg_make_d_derived_tbl): after the
 * codes of length L are assigned the next code must stay below 2^L, so an over-subscribed table (and the all-ones
 * code the standard forbids) is broken, as Pillow/libjpeg reports it.
 */
function huffmanCountsOk(buf: Uint8Array, at: number): boolean {
  let code = 0;
  for (let len = 1; len <= 16; len++) {
    code += buf[at + len - 1];
    if (code >= 1 << len) return false;
    code <<= 1;
  }
  return true;
}

export function isValidJpeg(buf: Uint8Array): boolean {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return false;
  const quant = new Set<number>();
  // defined Huffman tables: key = class × 4 + id (class 0 = DC, 1 = AC)
  const huffmanTables = new Set<number>();
  let frame: { components: Map<number, number>; huffman: boolean; progressive: boolean; lossless: boolean } | null =
    null;
  let scans = 0;
  let i = 2;
  for (;;) {
    if (i + 2 > buf.length || buf[i] !== 0xff) return false;
    while (buf[i + 1] === 0xff && i + 2 < buf.length) i++; // fill bytes
    const m = buf[i + 1];
    if (m === 0xd9) return frame !== null && scans > 0; // EOI
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0x00) return false;
    if (i + 4 > buf.length) return false;
    const len = u16(buf, i + 2);
    const d = i + 4;
    const segEnd = i + 2 + len;
    if (len < 2 || segEnd > buf.length) return false;
    if (m === 0xdb) {
      // DQT: one or more tables of 1 + 64 × (1 or 2) bytes
      let k = d;
      while (k < segEnd) {
        const pq = buf[k] >> 4;
        const tq = buf[k] & 0x0f;
        if (pq > 1 || tq > 3) return false;
        k += 1 + 64 * (pq + 1);
        quant.add(tq);
      }
      if (k !== segEnd) return false;
    } else if (m === 0xc4) {
      // DHT: one or more tables of 1 + 16 counts + their symbols
      let k = d;
      while (k < segEnd) {
        if (k + 17 > segEnd || buf[k] >> 4 > 1 || (buf[k] & 0x0f) > 3) return false;
        let symbols = 0;
        for (let c = 1; c <= 16; c++) symbols += buf[k + c];
        if (symbols === 0 || symbols > 256 || !huffmanCountsOk(buf, k + 1) || k + 17 + symbols > segEnd) return false;
        huffmanTables.add((buf[k] >> 4) * 4 + (buf[k] & 0x0f));
        k += 17 + symbols;
      }
      if (k !== segEnd) return false;
    } else if (isSofMarker(m)) {
      if (frame || len < 8) return false;
      const precision = buf[d];
      const height = u16(buf, d + 1);
      const width = u16(buf, d + 3);
      const nf = buf[d + 5];
      if ((precision !== 8 && precision !== 12) || height < 1 || width < 1 || nf < 1 || nf > 4 || len !== 8 + 3 * nf)
        return false;
      const components = new Map<number, number>();
      for (let c = 0; c < nf; c++) {
        const id = buf[d + 6 + 3 * c];
        const hv = buf[d + 7 + 3 * c];
        const tq = buf[d + 8 + 3 * c];
        if (components.has(id) || hv >> 4 < 1 || hv >> 4 > 4 || (hv & 0x0f) < 1 || (hv & 0x0f) > 4 || tq > 3) return false;
        components.set(id, tq);
      }
      const process = m & 3; // 0/1 sequential, 2 progressive, 3 lossless
      frame = { components, huffman: m < 0xc8, progressive: process === 2, lossless: process === 3 };
    } else if (m === 0xda) {
      if (!frame || len < 6) return false;
      const ns = buf[d];
      if (ns < 1 || ns > 4 || len !== 6 + 2 * ns) return false;
      // Huffman tables the scan decodes with: sequential DC + AC, lossless DC, progressive DC first scan DC,
      // progressive AC scans AC, progressive DC refinement none
      const ss = buf[d + 1 + 2 * ns];
      const ah = buf[d + 3 + 2 * ns] >> 4;
      const needDc = frame.huffman && (frame.progressive ? ss === 0 && ah === 0 : true);
      const needAc = frame.huffman && (frame.progressive ? ss > 0 : !frame.lossless);
      for (let c = 0; c < ns; c++) {
        const tq = frame.components.get(buf[d + 1 + 2 * c]);
        if (tq === undefined || !quant.has(tq)) return false;
        const td = buf[d + 2 + 2 * c] >> 4;
        const ta = buf[d + 2 + 2 * c] & 0x0f;
        if ((needDc && !huffmanTables.has(td)) || (needAc && !huffmanTables.has(4 + ta))) return false;
      }
      // entropy-coded data runs to the next marker that is not FF00 (stuffed) or RSTn
      let k = segEnd;
      const dataStart = k;
      while (k + 1 < buf.length) {
        if (buf[k] === 0xff && buf[k + 1] !== 0x00 && !(buf[k + 1] >= 0xd0 && buf[k + 1] <= 0xd7) && buf[k + 1] !== 0xff)
          break;
        k++;
      }
      if (k + 1 >= buf.length || k === dataStart) return false;
      scans++;
      i = k;
      continue;
    } else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xcc) {
      return false; // JPG extension / reserved
    }
    i = segEnd;
  }
}

/** G2: the bytes are one whole JPEG or PNG (anything after its end marker is ignored). */
export function isValidImage(buf: Uint8Array): boolean {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return isValidJpeg(buf);
  return isValidPng(buf);
}
