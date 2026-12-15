// JPEG → RGB with the same numbers as libjpeg(-turbo) defaults, i.e. what Pillow gives (Image.open().convert('RGB')):
//   islow integer IDCT (jidctint.c) · "fancy" triangular chroma upsampling for h2v1 / h2v2 / h1v2 (jdsample.c), edge
//   rows / columns replicated · integer YCbCr → RGB tables (jdcolor.c).
// Used for problem 06 R3 (cloud pixel count W) so the web and the Python side (Pillow) count the same pixels.
// Supported: baseline / extended / progressive Huffman, 8-bit, 1 or 3 components, restart markers. Anything else
// (arithmetic coding, 12-bit, lossless, CMYK / YCCK, fractional sampling) → null; lib/pixels.ts then tries jpeg-js.
// The entropy decoding follows pdf.js / jpeg-js (Apache-2.0, © 2011 notmasteryet), rewritten in TypeScript.

const ZIGZAG = new Int32Array([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47,
  55, 62, 63,
]);

interface Huff {
  maxcode: Int32Array; // per length 1..16, -1 = none
  valptr: Int32Array;
  mincode: Int32Array;
  values: Uint8Array;
}

function buildHuff(counts: Uint8Array, values: Uint8Array): Huff {
  const maxcode = new Int32Array(18).fill(-1);
  const valptr = new Int32Array(17);
  const mincode = new Int32Array(17);
  let code = 0;
  let k = 0;
  for (let l = 1; l <= 16; l++) {
    const n = counts[l - 1];
    if (n) {
      valptr[l] = k;
      mincode[l] = code;
      code += n;
      k += n;
      maxcode[l] = code - 1;
    }
    code <<= 1;
  }
  return { maxcode, valptr, mincode, values };
}

interface Comp {
  id: number;
  h: number;
  v: number;
  tq: number;
  bpl: number; // blocks per line (component's own)
  bpc: number; // blocks per column
  bplMcu: number; // blocks per line in the MCU-padded layout
  bpcMcu: number;
  coef: Int32Array; // natural order, 64 per block, bplMcu × bpcMcu blocks
  pred: number;
  dc?: Huff;
  ac?: Huff;
}

class Broken extends Error {}

/** libjpeg-compatible RGB (3 bytes per pixel), or null when this decoder does not support the file */
export function decodeJpegRgb(buf: Uint8Array): { width: number; height: number; data: Uint8Array } | null {
  try {
    return decode(buf);
  } catch (e) {
    if (e instanceof Broken || e instanceof RangeError) return null;
    throw e;
  }
}

function decode(d: Uint8Array): { width: number; height: number; data: Uint8Array } | null {
  if (d.length < 4 || d[0] !== 0xff || d[1] !== 0xd8) return null;
  const qt: (Int32Array | undefined)[] = [];
  const dcT: (Huff | undefined)[] = [];
  const acT: (Huff | undefined)[] = [];
  let comps: Comp[] = [];
  let W = 0;
  let H = 0;
  let maxH = 1;
  let maxV = 1;
  let mcusPerLine = 0;
  let mcusPerColumn = 0;
  let progressive = false;
  let restart = 0;
  let jfif = false;
  let adobe: number | null = null;
  let i = 2;
  const u16 = (p: number) => (d[p] << 8) | d[p + 1];
  for (;;) {
    if (i + 1 >= d.length) throw new Broken();
    if (d[i] !== 0xff) throw new Broken();
    while (d[i + 1] === 0xff) i++;
    const m = d[i + 1];
    i += 2;
    if (m === 0xd9) break; // EOI
    if (m >= 0xd0 && m <= 0xd7) continue;
    const len = u16(i);
    const s = i + 2;
    const end = i + len;
    if (end > d.length) throw new Broken();
    if (m === 0xdb) {
      let k = s;
      while (k < end) {
        const pq = d[k] >> 4;
        const tq = d[k] & 15;
        k++;
        const t = new Int32Array(64);
        for (let z = 0; z < 64; z++) {
          t[ZIGZAG[z]] = pq ? u16(k) : d[k];
          k += pq ? 2 : 1;
        }
        qt[tq] = t;
      }
    } else if (m === 0xc4) {
      let k = s;
      while (k < end) {
        const tc = d[k] >> 4;
        const th = d[k] & 15;
        const counts = d.subarray(k + 1, k + 17);
        let n = 0;
        for (const c of counts) n += c;
        const h = buildHuff(counts.slice(), d.slice(k + 17, k + 17 + n));
        if (tc === 0) dcT[th] = h;
        else acT[th] = h;
        k += 17 + n;
      }
    } else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      progressive = m === 0xc2;
      if (d[s] !== 8) return null; // 12-bit
      H = u16(s + 1);
      W = u16(s + 3);
      const nf = d[s + 5];
      comps = [];
      for (let c = 0; c < nf; c++) {
        const o = s + 6 + 3 * c;
        comps.push({ id: d[o], h: d[o + 1] >> 4, v: d[o + 1] & 15, tq: d[o + 2] } as Comp);
      }
      if (W < 1 || H < 1 || (nf !== 1 && nf !== 3)) return null;
      maxH = Math.max(...comps.map((c) => c.h));
      maxV = Math.max(...comps.map((c) => c.v));
      mcusPerLine = Math.ceil(W / (8 * maxH));
      mcusPerColumn = Math.ceil(H / (8 * maxV));
      for (const c of comps) {
        if (maxH % c.h || maxV % c.v) return null; // fractional sampling: libjpeg refuses too
        c.bpl = Math.ceil(Math.ceil((W * c.h) / maxH) / 8);
        c.bpc = Math.ceil(Math.ceil((H * c.v) / maxV) / 8);
        c.bplMcu = mcusPerLine * c.h;
        c.bpcMcu = mcusPerColumn * c.v;
        c.coef = new Int32Array(c.bplMcu * c.bpcMcu * 64);
        c.pred = 0;
      }
    } else if ((m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) || m === 0xc8) {
      return null; // lossless / arithmetic / hierarchical
    } else if (m === 0xdd) {
      restart = u16(s);
    } else if (m === 0xe0) {
      if (len >= 7 && String.fromCharCode(d[s], d[s + 1], d[s + 2], d[s + 3]) === 'JFIF' && d[s + 4] === 0) jfif = true;
    } else if (m === 0xee) {
      if (len >= 14 && String.fromCharCode(d[s], d[s + 1], d[s + 2], d[s + 3], d[s + 4]) === 'Adobe') adobe = d[s + 11];
    } else if (m === 0xda) {
      if (!comps.length) throw new Broken();
      const ns = d[s];
      const sc: Comp[] = [];
      for (let c = 0; c < ns; c++) {
        const comp = comps.find((x) => x.id === d[s + 1 + 2 * c]);
        if (!comp) throw new Broken();
        comp.dc = dcT[d[s + 2 + 2 * c] >> 4];
        comp.ac = acT[d[s + 2 + 2 * c] & 15];
        sc.push(comp);
      }
      const p = s + 1 + 2 * ns;
      i = scan(d, end, sc, { mcusPerLine, mcusPerColumn, progressive, restart }, d[p], d[p + 1], d[p + 2] >> 4, d[p + 2] & 15);
      continue;
    }
    i = end;
  }
  if (!comps.length) throw new Broken();
  for (const c of comps) if (!qt[c.tq]) throw new Broken();

  // IDCT every block into a plane per component, then upsample to W × H
  const planes = comps.map((c) => {
    const pw = c.bplMcu * 8;
    const plane = new Uint8Array(pw * c.bpcMcu * 8);
    const q = qt[c.tq]!;
    for (let br = 0; br < c.bpcMcu; br++)
      for (let bc = 0; bc < c.bplMcu; bc++) idctIslow(c.coef, (br * c.bplMcu + bc) * 64, q, plane, br * 8 * pw + bc * 8, pw);
    const dw = Math.ceil((W * c.h) / maxH);
    const dh = Math.ceil((H * c.v) / maxV);
    return upsample(plane, pw, dw, dh, maxH / c.h, maxV / c.v, W, H);
  });

  const out = new Uint8Array(W * H * 3);
  if (comps.length === 1) {
    const y = planes[0];
    for (let k = 0; k < W * H; k++) out[3 * k] = out[3 * k + 1] = out[3 * k + 2] = y[k];
    return { width: W, height: H, data: out };
  }
  let rgb: boolean;
  if (jfif) rgb = false;
  else if (adobe !== null) rgb = adobe === 0;
  else rgb = comps[0].id === 82 && comps[1].id === 71 && comps[2].id === 66;
  const [a, b, c] = planes;
  for (let k = 0; k < W * H; k++) {
    if (rgb) {
      out[3 * k] = a[k];
      out[3 * k + 1] = b[k];
      out[3 * k + 2] = c[k];
    } else {
      const Y = a[k];
      const cb = b[k];
      const cr = c[k];
      out[3 * k] = clamp(Y + CR_R[cr]);
      out[3 * k + 1] = clamp(Y + Math.floor((CB_G[cb] + CR_G[cr]) / 65536));
      out[3 * k + 2] = clamp(Y + CB_B[cb]);
    }
  }
  return { width: W, height: H, data: out };
}

// ---------------------------------------------------------------------------------------------------------------
// jdcolor.c build_ycc_rgb_table (SCALEBITS 16)

const FIX16 = (x: number) => Math.floor(x * 65536 + 0.5);
const CR_R = new Int32Array(256);
const CB_B = new Int32Array(256);
const CR_G = new Float64Array(256);
const CB_G = new Float64Array(256);
for (let k = 0; k < 256; k++) {
  const x = k - 128;
  CR_R[k] = Math.floor((FIX16(1.402) * x + 32768) / 65536);
  CB_B[k] = Math.floor((FIX16(1.772) * x + 32768) / 65536);
  CR_G[k] = -FIX16(0.71414) * x;
  CB_G[k] = -FIX16(0.34414) * x + 32768;
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

// ---------------------------------------------------------------------------------------------------------------
// jidctint.c jpeg_idct_islow (CONST_BITS 13, PASS1_BITS 2); doubles + floor keep the C JLONG arithmetic exact

const F = {
  a: 2446, // 0.298631336
  b: 3196, // 0.390180644
  c: 4433, // 0.541196100
  d: 6270, // 0.765366865
  e: 7373, // 0.899976223
  f: 9633, // 1.175875602
  g: 12299, // 1.501321110
  h: 15137, // 1.847759065
  i: 16069, // 1.961570560
  j: 16819, // 2.053119869
  k: 20995, // 2.562915447
  l: 25172, // 3.072711026
};
const ws = new Float64Array(64);
const descale = (x: number, n: number) => Math.floor((x + 2 ** (n - 1)) / 2 ** n);
const rangeLimit = (v: number) => {
  let x = v & 1023; // RANGE_MASK, as the C table lookup
  if (x >= 512) x -= 1024;
  return clamp(x + 128);
};

function idctIslow(coef: Int32Array, at: number, q: Int32Array, out: Uint8Array, o: number, stride: number): void {
  for (let col = 0; col < 8; col++) {
    const c = (k: number) => coef[at + col + 8 * k] * q[col + 8 * k];
    if (
      !coef[at + col + 8] && !coef[at + col + 16] && !coef[at + col + 24] && !coef[at + col + 32] &&
      !coef[at + col + 40] && !coef[at + col + 48] && !coef[at + col + 56]
    ) {
      const dc = c(0) * 4;
      for (let k = 0; k < 8; k++) ws[col + 8 * k] = dc;
      continue;
    }
    let z2 = c(2);
    let z3 = c(6);
    let z1 = (z2 + z3) * F.c;
    let tmp2 = z1 + z3 * -F.h;
    let tmp3 = z1 + z2 * F.d;
    z2 = c(0);
    z3 = c(4);
    let tmp0 = (z2 + z3) * 8192;
    let tmp1 = (z2 - z3) * 8192;
    const t10 = tmp0 + tmp3;
    const t13 = tmp0 - tmp3;
    const t11 = tmp1 + tmp2;
    const t12 = tmp1 - tmp2;
    tmp0 = c(7);
    tmp1 = c(5);
    tmp2 = c(3);
    tmp3 = c(1);
    z1 = tmp0 + tmp3;
    z2 = tmp1 + tmp2;
    z3 = tmp0 + tmp2;
    let z4 = tmp1 + tmp3;
    const z5 = (z3 + z4) * F.f;
    tmp0 *= F.a;
    tmp1 *= F.j;
    tmp2 *= F.l;
    tmp3 *= F.g;
    z1 *= -F.e;
    z2 *= -F.k;
    z3 = z3 * -F.i + z5;
    z4 = z4 * -F.b + z5;
    tmp0 += z1 + z3;
    tmp1 += z2 + z4;
    tmp2 += z2 + z3;
    tmp3 += z1 + z4;
    ws[col] = descale(t10 + tmp3, 11);
    ws[col + 56] = descale(t10 - tmp3, 11);
    ws[col + 8] = descale(t11 + tmp2, 11);
    ws[col + 48] = descale(t11 - tmp2, 11);
    ws[col + 16] = descale(t12 + tmp1, 11);
    ws[col + 40] = descale(t12 - tmp1, 11);
    ws[col + 24] = descale(t13 + tmp0, 11);
    ws[col + 32] = descale(t13 - tmp0, 11);
  }
  for (let row = 0; row < 8; row++) {
    const w = (k: number) => ws[row * 8 + k];
    const p = o + row * stride;
    if (!w(1) && !w(2) && !w(3) && !w(4) && !w(5) && !w(6) && !w(7)) {
      const v = rangeLimit(descale(w(0), 5));
      for (let k = 0; k < 8; k++) out[p + k] = v;
      continue;
    }
    let z2 = w(2);
    let z3 = w(6);
    let z1 = (z2 + z3) * F.c;
    let tmp2 = z1 + z3 * -F.h;
    let tmp3 = z1 + z2 * F.d;
    let tmp0 = (w(0) + w(4)) * 8192;
    let tmp1 = (w(0) - w(4)) * 8192;
    const t10 = tmp0 + tmp3;
    const t13 = tmp0 - tmp3;
    const t11 = tmp1 + tmp2;
    const t12 = tmp1 - tmp2;
    tmp0 = w(7);
    tmp1 = w(5);
    tmp2 = w(3);
    tmp3 = w(1);
    z1 = tmp0 + tmp3;
    z2 = tmp1 + tmp2;
    z3 = tmp0 + tmp2;
    let z4 = tmp1 + tmp3;
    const z5 = (z3 + z4) * F.f;
    tmp0 *= F.a;
    tmp1 *= F.j;
    tmp2 *= F.l;
    tmp3 *= F.g;
    z1 *= -F.e;
    z2 *= -F.k;
    z3 = z3 * -F.i + z5;
    z4 = z4 * -F.b + z5;
    tmp0 += z1 + z3;
    tmp1 += z2 + z4;
    tmp2 += z2 + z3;
    tmp3 += z1 + z4;
    out[p] = rangeLimit(descale(t10 + tmp3, 18));
    out[p + 7] = rangeLimit(descale(t10 - tmp3, 18));
    out[p + 1] = rangeLimit(descale(t11 + tmp2, 18));
    out[p + 6] = rangeLimit(descale(t11 - tmp2, 18));
    out[p + 2] = rangeLimit(descale(t12 + tmp1, 18));
    out[p + 5] = rangeLimit(descale(t12 - tmp1, 18));
    out[p + 3] = rangeLimit(descale(t13 + tmp0, 18));
    out[p + 4] = rangeLimit(descale(t13 - tmp0, 18));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// jdsample.c: fullsize · h2v1 / h2v2 / h1v2 fancy (libjpeg-turbo) · other integral factors by replication.
// Rows above the first / below the last real row repeat that row (jdmainct.c context rows).

function upsample(
  plane: Uint8Array,
  pw: number,
  dw: number,
  dh: number,
  hx: number,
  vx: number,
  W: number,
  H: number,
): Uint8Array {
  const out = new Uint8Array(W * H);
  const row = (r: number) => Math.min(Math.max(r, 0), dh - 1) * pw;
  const at = (r: number, x: number) => plane[row(r) + x];
  if (hx === 1 && vx === 1) {
    for (let y = 0; y < H; y++) out.set(plane.subarray(y * pw, y * pw + W), y * W);
    return out;
  }
  if (hx === 2 && vx === 1) {
    const line = new Uint8Array(dw * 2 + 2);
    for (let y = 0; y < H; y++) {
      h2v1(plane, row(y), dw, line);
      out.set(line.subarray(0, W), y * W);
    }
    return out;
  }
  if (hx === 1 && vx === 2) {
    for (let y = 0; y < H; y++) {
      const r = y >> 1;
      const v = y & 1;
      const other = v === 0 ? r - 1 : r + 1;
      const bias = v === 0 ? 1 : 2;
      for (let x = 0; x < W; x++) out[y * W + x] = (at(r, x) * 3 + at(other, x) + bias) >> 2;
    }
    return out;
  }
  if (hx === 2 && vx === 2) {
    const line = new Uint8Array(dw * 2 + 2);
    for (let y = 0; y < H; y++) {
      const r = y >> 1;
      const other = (y & 1) === 0 ? r - 1 : r + 1;
      h2v2(plane, row(r), row(other), dw, line);
      out.set(line.subarray(0, W), y * W);
    }
    return out;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = at(Math.floor(y / vx), Math.floor(x / hx));
  return out;
}

function h2v1(p: Uint8Array, r: number, dw: number, o: Uint8Array): void {
  let k = 0;
  let v = p[r];
  o[k++] = v;
  o[k++] = (v * 3 + p[r + 1] + 2) >> 2;
  let x = 1;
  for (let n = dw - 2; n > 0; n--, x++) {
    v = p[r + x] * 3;
    o[k++] = (v + p[r + x - 1] + 1) >> 2;
    o[k++] = (v + p[r + x + 1] + 2) >> 2;
  }
  v = p[r + x];
  o[k++] = (v * 3 + p[r + x - 1] + 1) >> 2;
  o[k++] = v;
}

function h2v2(p: Uint8Array, r0: number, r1: number, dw: number, o: Uint8Array): void {
  let k = 0;
  const sum = (x: number) => p[r0 + x] * 3 + p[r1 + x];
  let thiscol = sum(0);
  let nextcol = sum(1);
  o[k++] = (thiscol * 4 + 8) >> 4;
  o[k++] = (thiscol * 3 + nextcol + 7) >> 4;
  let lastcol = thiscol;
  thiscol = nextcol;
  let x = 2;
  for (let n = dw - 2; n > 0; n--, x++) {
    nextcol = sum(x);
    o[k++] = (thiscol * 3 + lastcol + 8) >> 4;
    o[k++] = (thiscol * 3 + nextcol + 7) >> 4;
    lastcol = thiscol;
    thiscol = nextcol;
  }
  o[k++] = (thiscol * 3 + lastcol + 8) >> 4;
  o[k++] = (thiscol * 4 + 7) >> 4;
}

// ---------------------------------------------------------------------------------------------------------------
// Entropy decoding of one scan (baseline + progressive), returns the offset of the marker after the scan

function scan(
  d: Uint8Array,
  start: number,
  comps: Comp[],
  f: { mcusPerLine: number; mcusPerColumn: number; progressive: boolean; restart: number },
  ss: number,
  se: number,
  ah: number,
  al: number,
): number {
  let off = start;
  let bits = 0;
  let nbits = 0;
  const bit = (): number => {
    if (nbits === 0) {
      if (off >= d.length) throw new Broken();
      bits = d[off++];
      if (bits === 0xff) {
        const nx = d[off++];
        if (nx) {
          // a marker inside the data: libjpeg pads with zero bits from here
          off -= 2;
          bits = 0;
          nbits = 8;
          return 0;
        }
      }
      nbits = 8;
    }
    nbits--;
    return (bits >> nbits) & 1;
  };
  const huff = (h: Huff | undefined): number => {
    if (!h) throw new Broken();
    let code = 0;
    for (let l = 1; l <= 16; l++) {
      code = (code << 1) | bit();
      if (h.maxcode[l] >= 0 && code <= h.maxcode[l]) return h.values[h.valptr[l] + code - h.mincode[l]];
    }
    throw new Broken();
  };
  const receive = (n: number) => {
    let v = 0;
    for (let k = 0; k < n; k++) v = (v << 1) | bit();
    return v;
  };
  const extend = (n: number) => {
    if (n === 0) return 0;
    const v = receive(n);
    return v >= 1 << (n - 1) ? v : v - (1 << n) + 1;
  };
  let eobrun = 0;
  let acState = 0;
  let acNext = 0;
  const baseline = (c: Comp, b: number) => {
    const t = huff(c.dc);
    c.pred += extend(t);
    c.coef[b] = c.pred;
    for (let k = 1; k < 64; ) {
      const rs = huff(c.ac);
      const s = rs & 15;
      const r = rs >> 4;
      if (s === 0) {
        if (r < 15) break;
        k += 16;
        continue;
      }
      k += r;
      if (k > 63) throw new Broken();
      c.coef[b + ZIGZAG[k]] = extend(s);
      k++;
    }
  };
  const dcFirst = (c: Comp, b: number) => {
    c.pred += extend(huff(c.dc));
    c.coef[b] = c.pred * (1 << al);
  };
  const dcRefine = (c: Comp, b: number) => {
    if (bit()) c.coef[b] |= 1 << al;
  };
  const acFirst = (c: Comp, b: number) => {
    if (eobrun > 0) {
      eobrun--;
      return;
    }
    for (let k = ss; k <= se; ) {
      const rs = huff(c.ac);
      const s = rs & 15;
      const r = rs >> 4;
      if (s === 0) {
        if (r < 15) {
          eobrun = receive(r) + (1 << r) - 1;
          break;
        }
        k += 16;
        continue;
      }
      k += r;
      if (k > 63) throw new Broken();
      c.coef[b + ZIGZAG[k]] = extend(s) * (1 << al);
      k++;
    }
  };
  const acRefine = (c: Comp, b: number) => {
    let r = 0;
    for (let k = ss; k <= se; k++) {
      const z = b + ZIGZAG[k];
      const dir = c.coef[z] < 0 ? -1 : 1;
      switch (acState) {
        case 0: {
          const rs = huff(c.ac);
          const s = rs & 15;
          r = rs >> 4;
          if (s === 0) {
            if (r < 15) {
              eobrun = receive(r) + (1 << r);
              acState = 4;
            } else {
              r = 16;
              acState = 1;
            }
          } else {
            if (s !== 1) throw new Broken();
            acNext = extend(s);
            acState = r ? 2 : 3;
          }
          k--; // stay on this coefficient
          continue;
        }
        case 1:
        case 2:
          if (c.coef[z]) c.coef[z] += (bit() << al) * dir;
          else if (--r === 0) acState = acState === 2 ? 3 : 0;
          break;
        case 3:
          if (c.coef[z]) c.coef[z] += (bit() << al) * dir;
          else {
            c.coef[z] = acNext * (1 << al);
            acState = 0;
          }
          break;
        case 4:
          if (c.coef[z]) c.coef[z] += (bit() << al) * dir;
          break;
      }
    }
    if (acState === 4 && --eobrun === 0) acState = 0;
  };
  const fn = !f.progressive ? baseline : ss === 0 ? (ah === 0 ? dcFirst : dcRefine) : ah === 0 ? acFirst : acRefine;
  if (f.progressive && ss === 0 && se !== 0) throw new Broken();
  const single = comps.length === 1;
  const total = single ? comps[0].bpl * comps[0].bpc : f.mcusPerLine * f.mcusPerColumn;
  const interval = f.restart || total;
  let mcu = 0;
  while (mcu < total) {
    for (const c of comps) c.pred = 0;
    eobrun = 0;
    acState = 0;
    nbits = 0;
    for (let n = 0; n < interval && mcu < total; n++, mcu++) {
      if (single) {
        const c = comps[0];
        const br = Math.floor(mcu / c.bpl);
        const bc = mcu % c.bpl;
        fn(c, (br * c.bplMcu + bc) * 64);
      } else {
        const mr = Math.floor(mcu / f.mcusPerLine);
        const mc = mcu % f.mcusPerLine;
        for (const c of comps)
          for (let v = 0; v < c.v; v++)
            for (let h = 0; h < c.h; h++) fn(c, ((mr * c.v + v) * c.bplMcu + mc * c.h + h) * 64);
      }
    }
    // to the next marker: RSTn continues the scan, anything else ends it
    nbits = 0;
    while (off + 1 < d.length && !(d[off] === 0xff && d[off + 1] !== 0 && d[off + 1] !== 0xff)) off++;
    while (off + 1 < d.length && d[off] === 0xff && d[off + 1] === 0xff) off++;
    if (off + 1 >= d.length) throw new Broken();
    if (d[off + 1] >= 0xd0 && d[off + 1] <= 0xd7) {
      if (mcu < total) off += 2;
    } else break;
  }
  return off;
}
