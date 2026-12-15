// G1–G12 edges (ref/brief.md "กติกากลาง") and the BUG_MODE flips (SPEC section 6).

import { describe, expect, it } from 'vitest';
import {
  afterFailedAttempt,
  buildReportRow,
  can,
  charLength,
  checkBatchSize,
  checkImageItem,
  checkOverride,
  checkQueueCap,
  checkTextItem,
  ceilScaled,
  countBoxesAnswer,
  countsForRate,
  CSV_COLUMNS,
  imageSize,
  isCompleteImage,
  isAttemptSuccess,
  isRed,
  MAX_IMAGE_BYTES,
  nextPickGroup,
  nextUrgentRun,
  okRateText,
  okRateTenths,
  PLANTED_BUGS,
  reportCsv,
  retryAfterSeconds,
  sniffImageType,
  parseJsonObject,
  splitTextLines,
  statusFor,
  validateBatch,
  visibleUnits,
  worstStatus,
} from '../../lib/rules';
import { PROBLEMS } from '../../problems';
import { p02 } from '../../problems/p02';
import { p07 } from '../../problems/p07';
import { deflateRawSync } from 'node:zlib';
import { inflateRaw } from '../../lib/rules/image';
import { brightCount } from '../../lib/pixels';
import { pngBrightCount } from '../../lib/rules';
import jpeg from 'jpeg-js';
import {
  concat,
  encodePng,
  grayPng,
  JPG_1X1,
  JPG_GRAY,
  JPG_PROGRESSIVE,
  jpgFile,
  jpgWithSize,
  PNG_1BIT,
  PNG_PALETTE,
  PNG_RGBA,
  PNG_SIG,
  pngChunk,
  pngFile,
} from './images';

const p02raw = (text: string) => ({ text, logprobs: [{ token: text, logprob: 0 }] });
const img = (name: string, size: number) => ({ name, size });
describe('character count', () => {
  it('code points after trim; Thai vowels and tone marks count 1 each', () => {
    expect(charLength('  ดีๆ  ')).toBe(3);
    expect(charLength('ที่นี่')).toBe(6);
    expect(charLength('😀a')).toBe(2);
    expect(charLength('   ')).toBe(0);
  });
  it('textarea lines: trailing newline is not an item, blank lines are', () => {
    expect(splitTextLines('')).toEqual([]);
    expect(splitTextLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitTextLines('a\r\n\r\nb')).toEqual(['a', '', 'b']);
  });
});

describe('G1 batch size 1–30', () => {
  it('0 → reject · 1 · 30 → accept · 31 → reject', () => {
    expect(checkBatchSize(0, false)).toMatchObject({ ok: false, rule: 'G1' });
    expect(checkBatchSize(1, false).ok).toBe(true);
    expect(checkBatchSize(30, false).ok).toBe(true);
    expect(checkBatchSize(31, false)).toMatchObject({ ok: false, rule: 'G1', http: 400 });
  });
});

describe('G2 item size', () => {
  it('image: 5 × 1024 × 1024 bytes → accept · +1 byte → reject', () => {
    expect(MAX_IMAGE_BYTES).toBe(5242880);
    expect(checkImageItem(img('a.jpg', 5 * 1024 * 1024)).ok).toBe(true);
    expect(checkImageItem(img('a.jpg', 5 * 1024 * 1024 + 1))).toMatchObject({ ok: false, rule: 'G2' });
  });
  it('image: only JPG / PNG', () => {
    for (const n of ['a.jpg', 'a.JPG', 'a.jpeg', 'a.png', 'a.PNG']) expect(checkImageItem(img(n, 10)).ok).toBe(true);
    for (const n of ['a.gif', 'a.webp', 'a.txt', 'a.pdf', 'a.jpg.exe'])
      expect(checkImageItem(img(n, 10))).toMatchObject({ ok: false, rule: 'G2' });
    expect(checkImageItem(img('a.jpg', 0)).ok).toBe(false);
    expect(checkImageItem({ name: 'noext', size: 20, bytes: jpgFile() }).ok).toBe(true);
    expect(checkImageItem({ name: 'noext', size: 3, bytes: new Uint8Array([1, 2, 3]) }).ok).toBe(false);
  });
  it('G2 checks the content too: non-image bytes named .jpg/.png are rejected', () => {
    const jpg = jpgFile();
    const png = pngFile();
    const text = new TextEncoder().encode('hello world');
    expect(checkImageItem({ name: 'a.jpg', size: jpg.length, bytes: jpg }).ok).toBe(true);
    expect(checkImageItem({ name: 'a.png', size: png.length, bytes: png }).ok).toBe(true);
    expect(checkImageItem({ name: 'a.jpg', size: 11, bytes: text })).toMatchObject({ ok: false, rule: 'G2' });
    expect(checkImageItem({ name: 'a.png', size: 11, bytes: text })).toMatchObject({ ok: false, rule: 'G2' });
    expect(checkImageItem({ name: 'a.gif', size: 4, bytes: jpg })).toMatchObject({ ok: false, rule: 'G2' });
    expect(checkImageItem({ name: 'a.jpg', size: 0, bytes: new Uint8Array() })).toMatchObject({ ok: false, rule: 'G2' });
    const big = new Uint8Array(5 * 1024 * 1024);
    big.set(jpg);
    expect(checkImageItem({ name: 'big.jpg', size: big.length, bytes: big }).ok).toBe(true);
    const bigPng = new Uint8Array(5 * 1024 * 1024 + 1);
    bigPng.set(png);
    expect(checkImageItem({ name: 'big.png', size: bigPng.length, bytes: bigPng })).toMatchObject({ ok: false, rule: 'G2' });
    expect(
      validateBatch({
        problem: { itemKind: 'image' },
        urgent: false,
        files: [{ name: 'ok.jpg', size: jpg.length, bytes: jpg }, { name: 'fake.png', size: 11, bytes: text }],
        pendingNormal: 0,
      }),
    ).toMatchObject({ ok: false, rule: 'G2', http: 400 });
  });
  it('G2 rejects truncated files: a signature alone or a file cut before its end marker', () => {
    const jpg = jpgFile();
    const png = pngFile(60, 80);
    expect(isCompleteImage(jpg)).toBe(true);
    expect(isCompleteImage(png)).toBe(true);
    const cuts: Uint8Array[] = [
      new Uint8Array([0xff, 0xd8, 0xff]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      new Uint8Array(PNG_SIG),
      jpg.slice(0, 10), // inside APP0
      jpg.slice(0, jpg.length - 2), // no EOI
      png.slice(0, 20), // inside IHDR
      png.slice(0, png.length - 4), // IEND cut
      png.slice(0, 33), // IHDR only, no IDAT / IEND
      new Uint8Array([...jpg.slice(0, jpg.length - 2), ...Array(100).fill(0)]), // zero padding instead of EOI
      jpgWithSize(0, 80), // zero width
      pngFile(60, 0), // zero height
    ];
    for (const b of cuts) {
      expect(isCompleteImage(b)).toBe(false);
      expect(checkImageItem({ name: 'cut.jpg', size: b.length, bytes: b })).toMatchObject({ ok: false, rule: 'G2' });
      expect(checkImageItem({ name: 'cut.png', size: b.length, bytes: b })).toMatchObject({ ok: false, rule: 'G2' });
    }
    expect(
      validateBatch({
        problem: { itemKind: 'image' },
        urgent: false,
        files: [{ name: 'ok.png', size: png.length, bytes: png }, { name: 'sig.png', size: 8, bytes: new Uint8Array(PNG_SIG) }],
        pendingNormal: 0,
      }),
    ).toMatchObject({ ok: false, rule: 'G2', http: 400 });
    // trailing bytes after the end marker are fine (padding up to the 5 MB edge)
    expect(isCompleteImage(new Uint8Array([...png, 0, 0, 0]))).toBe(true);
  });
  it('G2 accepts real encoder output: Pillow JPEG (baseline, progressive, gray) and PNG (RGB, palette, RGBA, 1-bit, interlaced, split IDAT)', () => {
    for (const b of [JPG_1X1, JPG_PROGRESSIVE, JPG_GRAY, PNG_PALETTE, PNG_RGBA, PNG_1BIT, pngFile(60, 80)])
      expect(isCompleteImage(b)).toBe(true);
    expect(isCompleteImage(pngFile(13, 9, { interlace: 1 }))).toBe(true);
    expect(isCompleteImage(pngFile(30, 20, { idatSplit: 3 }))).toBe(true);
  });
  it('G2 rejects a PNG with IHDR + IEND but no image data, or with a bad CRC (review round 4)', () => {
    const ihdr = pngChunk('IHDR', [0, 0, 0, 60, 0, 0, 0, 80, 8, 2, 0, 0, 0]);
    const noIdat = concat(new Uint8Array(PNG_SIG), ihdr, pngChunk('IEND'));
    expect(isCompleteImage(noIdat)).toBe(false);
    // the round-3 fixture: right structure, every CRC zero
    const zeroCrc = (type: string, data: number[] = []) => [0, 0, 0, data.length, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
    const oldFixture = new Uint8Array([...PNG_SIG, ...zeroCrc('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]), ...zeroCrc('IEND')]);
    expect(isCompleteImage(oldFixture)).toBe(false);
    expect(checkImageItem({ name: 'a.png', size: oldFixture.length, bytes: oldFixture })).toMatchObject({ ok: false, rule: 'G2' });
    // one flipped bit anywhere in a chunk breaks its CRC
    const png = pngFile(4, 4);
    for (const at of [20, 40, png.length - 6]) {
      const bad = png.slice();
      bad[at] ^= 1;
      expect(isCompleteImage(bad)).toBe(false);
    }
  });
  it('G2 rejects a PNG whose pixel data does not match the IHDR (valid CRCs)', () => {
    const rows = (h: number, w: number, filter = 0) => {
      const r = new Uint8Array(h * (1 + 3 * w));
      for (let y = 0; y < h; y++) r[y * (1 + 3 * w)] = filter;
      return r;
    };
    expect(isCompleteImage(pngFile(4, 4, { rows: rows(4, 4) }))).toBe(true);
    expect(isCompleteImage(pngFile(4, 4, { rows: rows(3, 4) }))).toBe(false); // a row short
    expect(isCompleteImage(pngFile(4, 4, { rows: rows(5, 4) }))).toBe(false); // a row too many
    expect(isCompleteImage(pngFile(4, 4, { rows: rows(4, 4, 5) }))).toBe(false); // filter type 5 does not exist
    const ihdr = pngChunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    const notZlib = concat(new Uint8Array(PNG_SIG), ihdr, pngChunk('IDAT', [1, 2, 3, 4, 5, 6, 7, 8]), pngChunk('IEND'));
    expect(isCompleteImage(notZlib)).toBe(false);
    const badDepth = concat(new Uint8Array(PNG_SIG), pngChunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 7, 2, 0, 0, 0]), pngChunk('IEND'));
    expect(isCompleteImage(badDepth)).toBe(false);
    // palette image without PLTE
    const pal = PNG_PALETTE.slice();
    const plteAt = 8 + 25;
    const plteLen = (pal[plteAt] << 24) | (pal[plteAt + 1] << 16) | (pal[plteAt + 2] << 8) | pal[plteAt + 3];
    expect(String.fromCharCode(...pal.slice(plteAt + 4, plteAt + 8))).toBe('PLTE');
    expect(isCompleteImage(concat(pal.slice(0, plteAt), pal.slice(plteAt + 12 + plteLen)))).toBe(false);
    // IDAT chunks must be consecutive
    const split = pngFile(30, 20, { idatSplit: 2 });
    const firstIdat = 33;
    const firstLen = (split[firstIdat] << 24) | (split[firstIdat + 1] << 16) | (split[firstIdat + 2] << 8) | split[firstIdat + 3];
    const cut = firstIdat + 12 + firstLen;
    const gap = concat(split.slice(0, cut), pngChunk('tEXt', [0x61, 0, 0x62]), split.slice(cut));
    expect(isCompleteImage(gap)).toBe(false);
    // an ancillary chunk before IDAT is fine
    expect(isCompleteImage(concat(split.slice(0, firstIdat), pngChunk('tEXt', [0x61, 0, 0x62]), split.slice(firstIdat)))).toBe(true);
  });
  it('the PNG check inflates exactly what node:zlib deflates (stored, fixed, dynamic blocks, > 64 KiB)', () => {
    for (const level of [0, 1, 9])
      for (const size of [0, 1, 70000]) {
        const src = new Uint8Array(size);
        for (let i = 0; i < size; i++) src[i] = (i % 251 < 100 ? i * 31 : i % 7) & 255;
        const z = new Uint8Array(deflateRawSync(src, { level }));
        const got: number[] = [];
        const end = inflateRaw(z, 0, z.length, (o, f, t) => {
          for (let i = f; i < t; i++) got.push(o[i]);
          return true;
        });
        expect(end).toBe(z.length);
        expect(Buffer.from(got).equals(Buffer.from(src))).toBe(true);
        if (z.length > 4) expect(inflateRaw(z, 0, z.length - 3, () => true)).toBe(-1); // cut stream
      }
  });
  it('G2 rejects JPEG marker structures that are not an image', () => {
    const find = (b: Uint8Array, m: number) => {
      for (let i = 2; i + 1 < b.length; i++) if (b[i] === 0xff && b[i + 1] === m) return i;
      return -1;
    };
    const seg = (b: Uint8Array, at: number) => 2 + ((b[at + 2] << 8) | b[at + 3]);
    // drop every segment with marker m that comes before the first scan
    const without = (b: Uint8Array, m: number) => {
      const keep: Uint8Array[] = [b.slice(0, 2)];
      let i = 2;
      while (b[i + 1] !== 0xda) {
        const end = i + seg(b, i);
        if (b[i + 1] !== m) keep.push(b.slice(i, end));
        i = end;
      }
      return concat(...keep, b.slice(i));
    };
    const jpg = JPG_1X1;
    expect(isCompleteImage(without(jpg, 0xdb))).toBe(false); // no quantization table
    expect(isCompleteImage(without(jpg, 0xc4))).toBe(false); // no Huffman table
    const sos = find(jpg, 0xda);
    expect(isCompleteImage(concat(jpg.slice(0, sos), new Uint8Array([0xff, 0xd9])))).toBe(false); // no scan
    const sosEnd = sos + seg(jpg, sos);
    expect(isCompleteImage(concat(jpg.slice(0, sosEnd), new Uint8Array([0xff, 0xd9])))).toBe(false); // empty scan data
    const badPrecision = jpg.slice();
    badPrecision[find(jpg, 0xc0) + 4] = 9;
    expect(isCompleteImage(badPrecision)).toBe(false);
    const badComponent = jpg.slice();
    badComponent[sos + 5] = 9; // scan names a component the frame does not have
    expect(isCompleteImage(badComponent)).toBe(false);
  });
  it('G2 rejects a JPEG whose Huffman table is over-subscribed or not defined for the scan (review round 5)', () => {
    // each broken variant below was checked: Pillow raises "broken data stream when reading image file"
    const jpg = JPG_1X1;
    let dht = -1;
    for (let i = 2; i + 1 < jpg.length; i++)
      if (jpg[i] === 0xff && jpg[i + 1] === 0xc4) {
        dht = i;
        break;
      }
    expect(jpg[dht + 4]).toBe(0x00); // first DHT = DC table 0, counts 0 1 5 1 1 1 1 1 1 0 …
    const dc = jpg.slice();
    dc.set([0, 5, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], dht + 5); // same 12 symbols, 5 codes of length 2 > 4
    expect(isCompleteImage(dc)).toBe(false);
    expect(checkImageItem({ name: 'a.jpg', size: dc.length, bytes: dc })).toMatchObject({ ok: false, rule: 'G2' });
    const ac2 = dht + 2 + ((jpg[dht + 2] << 8) | jpg[dht + 3]); // second DHT = AC table 0
    expect(jpg[ac2 + 4]).toBe(0x10);
    const ac = jpg.slice();
    ac[ac2 + 6]++; // one more code of length 2, one fewer of length 16 (same symbol count)
    ac[ac2 + 20]--;
    expect(isCompleteImage(ac)).toBe(false);
    // the scan names DC/AC table 3, never defined
    let sos = -1;
    for (let i = 2; i + 1 < jpg.length; i++)
      if (jpg[i] === 0xff && jpg[i + 1] === 0xda) {
        sos = i;
        break;
      }
    const undef = jpg.slice();
    undef[sos + 6] = 0x33;
    expect(isCompleteImage(undef)).toBe(false);
    expect(isCompleteImage(jpg)).toBe(true);
  });
  it('text: 500 → accept · 501 → reject · blank line (0) → reject', () => {
    expect(checkTextItem('ก'.repeat(500)).ok).toBe(true);
    expect(checkTextItem('ก'.repeat(501))).toMatchObject({ ok: false, rule: 'G2' });
    expect(checkTextItem('')).toMatchObject({ ok: false, rule: 'G2' });
    expect(checkTextItem('   ')).toMatchObject({ ok: false, rule: 'G2' });
    expect(checkTextItem('ก')).toMatchObject({ ok: true });
    expect(checkTextItem(' ' + 'ก'.repeat(500) + ' ').ok).toBe(true);
  });
  it('text with the problem length (p02 mock prefix not counted)', () => {
    expect(checkTextItem('[[neg:80]] ' + 'ก'.repeat(500), p02.textLength).ok).toBe(true);
    expect(checkTextItem('[[neg:80]] ' + 'ก'.repeat(501), p02.textLength).ok).toBe(false);
  });
  it('one bad item rejects the whole batch', () => {
    const files = [img('a.jpg', 10), img('b.gif', 10), img('c.jpg', 10)];
    expect(validateBatch({ problem: p07, urgent: false, files, pendingNormal: 0 })).toMatchObject({ ok: false, rule: 'G2' });
    const texts = ['ส่งช้า', '', 'ดีมาก'];
    expect(validateBatch({ problem: p02, urgent: false, texts, pendingNormal: 0 })).toMatchObject({ ok: false, rule: 'G2' });
  });
});

describe('G3 urgent batch ≤ 5', () => {
  it('5 → accept · 6 → reject', () => {
    expect(checkBatchSize(5, true).ok).toBe(true);
    expect(checkBatchSize(6, true)).toMatchObject({ ok: false, rule: 'G3' });
    expect(checkBatchSize(6, false).ok).toBe(true);
  });
  it('BUG_MODE: urgent batch of 6 accepted, 7 still rejected', () => {
    expect(checkBatchSize(6, true, true).ok).toBe(true);
    expect(checkBatchSize(7, true, true).ok).toBe(false);
  });
});

/** simulate the Dispatcher picks (G4): returns the group of each pick in seq order */
function simulate(normal: number, urgent: number, bug = false): ('U' | 'N')[] {
  const q = { urgentQueued: urgent, normalQueued: normal, urgentRun: 0 };
  const out: ('U' | 'N')[] = [];
  for (;;) {
    const g = nextPickGroup(q, bug);
    if (!g) return out;
    if (g === 'urgent') q.urgentQueued--;
    else q.normalQueued--;
    q.urgentRun = nextUrgentRun(q.urgentRun, g);
    out.push(g === 'urgent' ? 'U' : 'N');
  }
}
const longestUrgentRunWhileNormalWaits = (seq: string[]) => {
  let best = 0;
  let run = 0;
  const totalN = seq.filter((s) => s === 'N').length;
  let seenN = 0;
  for (const s of seq) {
    if (s === 'N') {
      seenN++;
      run = 0;
    } else if (seenN < totalN) best = Math.max(best, ++run);
  }
  return best;
};

describe('G4 urgent first, 4 : 1', () => {
  it('3 in a row → next may be urgent · 4 in a row → next must be normal', () => {
    expect(nextPickGroup({ urgentQueued: 5, normalQueued: 1, urgentRun: 3 })).toBe('urgent');
    expect(nextPickGroup({ urgentQueued: 5, normalQueued: 1, urgentRun: 4 })).toBe('normal');
  });
  it('no normal waiting → any number of urgent in a row', () => {
    expect(nextPickGroup({ urgentQueued: 5, normalQueued: 0, urgentRun: 40 })).toBe('urgent');
    expect(simulate(0, 10)).toEqual(Array(10).fill('U'));
  });
  it('urgent before normal; empty → null', () => {
    expect(nextPickGroup({ urgentQueued: 1, normalQueued: 1, urgentRun: 0 })).toBe('urgent');
    expect(nextPickGroup({ urgentQueued: 0, normalQueued: 0, urgentRun: 0 })).toBeNull();
  });
  it('V9: 10 normal + 5 + 5 urgent → never > 4 urgent in a row, every urgent before the 3rd normal', () => {
    const seq = simulate(10, 10);
    expect(seq.join('')).toBe('UUUUNUUUUNUUNNNNNNNN');
    expect(longestUrgentRunWhileNormalWaits(seq)).toBe(4);
    expect(seq.lastIndexOf('U')).toBeLessThan(seq.indexOf('N', seq.indexOf('N', seq.indexOf('N') + 1) + 1));
  });
  it('BUG_MODE: 5 urgent in a row', () => {
    const seq = simulate(10, 10, true);
    expect(seq.join('')).toBe('UUUUUNUUUUUNNNNNNNNN');
    expect(longestUrgentRunWhileNormalWaits(seq)).toBe(5);
  });
});

describe('G5 retries', () => {
  it('non-200 or more than 60 s = fail', () => {
    expect(isAttemptSuccess(200, 60_000)).toBe(true);
    expect(isAttemptSuccess(200, 60_001)).toBe(false);
    expect(isAttemptSuccess(500, 10)).toBe(false);
    expect(isAttemptSuccess(0, 10)).toBe(false);
  });
  it('fail 1 · 2 → retry · fail 3 → ERROR (no 4th send)', () => {
    expect([1, 2, 3].map(afterFailedAttempt)).toEqual(['retry', 'retry', 'error']);
  });
});

describe('G6 queue cap 200 → 429 + Retry-After', () => {
  it('P + n = 199 · 200 → accept · 201 → 429, Retry-After 60', () => {
    expect(checkQueueCap(190, 9, false).ok).toBe(true);
    expect(checkQueueCap(170, 30, false).ok).toBe(true);
    expect(checkQueueCap(200, 1, false)).toEqual(expect.objectContaining({ ok: false, rule: 'G6', http: 429, retryAfter: 60 }));
  });
  it('Retry-After = max(60, ⌈(P + n − 200) ÷ 8⌉ × 60)', () => {
    expect(retryAfterSeconds(200, 1)).toBe(60);
    expect(retryAfterSeconds(200, 8)).toBe(60);
    expect(retryAfterSeconds(200, 9)).toBe(120);
    expect(retryAfterSeconds(230, 30)).toBe(480);
  });
  it('urgent batches are not counted nor rejected', () => {
    expect(checkQueueCap(200, 5, true).ok).toBe(true);
    expect(validateBatch({ problem: p02, urgent: true, texts: ['ส่งช้า'], pendingNormal: 500 }).ok).toBe(true);
  });
  it('validateBatch returns the 429 for a normal batch', () => {
    expect(validateBatch({ problem: p02, urgent: false, texts: ['ส่งช้า'], pendingNormal: 200 })).toMatchObject({
      ok: false,
      http: 429,
      retryAfter: 60,
    });
  });
  it('BUG_MODE: 201 accepted, 202 rejected', () => {
    expect(checkQueueCap(200, 1, false, true).ok).toBe(true);
    expect(checkQueueCap(200, 2, false, true)).toMatchObject({ ok: false, http: 429, retryAfter: 60 });
  });
});

describe('G7 INVALID > ALERT > WARN > OK', () => {
  it('worst wins; nothing hit → OK', () => {
    expect(worstStatus()).toBe('OK');
    expect(worstStatus('WARN', 'OK')).toBe('WARN');
    expect(worstStatus('WARN', 'ALERT', 'OK')).toBe('ALERT');
    expect(worstStatus('ALERT', 'INVALID', 'WARN')).toBe('INVALID');
  });
  it('null answer → ERROR', () => {
    expect(statusFor(p07, null, { name: 'a.jpg', text: null })).toBe('ERROR');
  });
});

describe('G8 override', () => {
  const base = { role: 'reviewer' as const, status: 'OK' };
  it('reason 9 → reject · 10 · 11 → accept (code points after trim)', () => {
    expect(checkOverride({ ...base, reason: '123456789' })).toMatchObject({ ok: false, http: 400 });
    expect(checkOverride({ ...base, reason: '1234567890' }).ok).toBe(true);
    expect(checkOverride({ ...base, reason: '12345678901' }).ok).toBe(true);
    expect(checkOverride({ ...base, reason: '   123456789   ' }).ok).toBe(false);
    expect(checkOverride({ ...base, reason: 'ที่นี่ที่' }).ok).toBe(false); // 9 code points (marks count 1 each)
    expect(checkOverride({ ...base, reason: 'ที่นี่ที่นี' }).ok).toBe(true); // 10
    expect(checkOverride({ ...base, reason: '😀'.repeat(9) }).ok).toBe(false); // 9 code points, 18 UTF-16 units
    expect(checkOverride({ ...base, reason: '😀'.repeat(10) }).ok).toBe(true);
    expect(checkOverride({ ...base, reason: 'ผ่าน' }).ok).toBe(false);
  });
  it('reviewer only', () => {
    expect(checkOverride({ role: 'submitter', status: 'OK', reason: '1234567890' })).toMatchObject({ ok: false, http: 403 });
    expect(checkOverride({ role: 'admin', status: 'OK', reason: '1234567890' })).toMatchObject({ ok: false, http: 403 });
  });
  it('target status must be OK / WARN / ALERT / INVALID; item must be final', () => {
    expect(checkOverride({ ...base, status: 'QUEUED', reason: '1234567890' }).ok).toBe(false);
    expect(checkOverride({ ...base, reason: '1234567890', currentStatus: 'PROCESSING' }).ok).toBe(false);
    expect(checkOverride({ ...base, reason: '1234567890', currentStatus: 'ERROR' }).ok).toBe(true);
  });
});

describe('G9 ok_rate half-up to 1 decimal, NA when 0', () => {
  it('examples', () => {
    expect(okRateText(0, 0, 0)).toBe('NA');
    expect(okRateText(9, 1, 0)).toBe('90.0');
    expect(okRateText(2, 1, 0)).toBe('66.7');
    expect(okRateText(1, 15, 0)).toBe('6.3'); // 6.25 → half-up
    expect(okRateText(1, 79, 0)).toBe('1.3'); // 1.25 → half-up (float would give 1.2 or 1.3 by luck)
    expect(okRateText(1, 0, 7)).toBe('12.5');
    expect(okRateText(5, 0, 0)).toBe('100.0');
    expect(okRateText(0, 3, 0)).toBe('0.0');
  });
  it('INVALID and ERROR not in the rate; total = final statuses', () => {
    const r = buildReportRow('2026-12-11', 'U1', ['OK', 'OK', 'WARN', 'INVALID', 'ERROR', 'QUEUED', 'PROCESSING'], 900);
    expect(r).toMatchObject({ total: 5, ok: 2, warn: 1, alert: 0, invalid: 1, error: 1, okRate: '66.7', red: true });
    expect(buildReportRow('2026-12-11', 'U2', ['INVALID', 'ERROR'], 900)).toMatchObject({ okRate: 'NA', red: false, total: 2 });
  });
});

describe('G10 red below the problem threshold (integers)', () => {
  it.each(Object.values(PROBLEMS))('$id: threshold − 0.1 → red · = → none · + 0.1 → none', (p) => {
    const t = p.redBelowTenths;
    expect(isRed(t - 1, t)).toBe(true);
    expect(isRed(t, t)).toBe(false);
    expect(isRed(t + 1, t)).toBe(false);
    expect(isRed(null, t)).toBe(false);
    // counts that hit exactly those three rates (V13 data)
    for (const [target, red] of [[t - 1, true], [t, false], [t + 1, false]] as const) {
      const c = countsForRate(target)!;
      expect(okRateTenths(c.ok, c.others, 0)).toBe(target);
      expect(buildReportRow('d', 'U1', [...Array(c.ok).fill('OK'), ...Array(c.others).fill('WARN')], t).red).toBe(red);
    }
  });
  it('rate counts are small', () => {
    expect(countsForRate(900)).toEqual({ ok: 9, others: 1 });
    expect(countsForRate(899)!.ok + countsForRate(899)!.others).toBeLessThanOrEqual(100);
  });
});

describe('G11 CSV', () => {
  it('header and row order', () => {
    expect(CSV_COLUMNS.join(',')).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
    const rows = [
      buildReportRow('2026-12-11', 'U1', ['OK', 'OK', 'WARN', 'INVALID', 'ERROR'], 900),
      buildReportRow('2026-12-11', 'U2', [], 900),
    ];
    expect(reportCsv(rows)).toBe(
      'date,unit,total,ok,warn,alert,invalid,error,ok_rate\n2026-12-11,U1,5,2,1,0,1,1,66.7\n2026-12-11,U2,0,0,0,0,0,0,NA\n',
    );
  });
});

describe('G12 permissions', () => {
  it('submitter: submit + own results · reviewer: results, override, report · admin: telemetry only', () => {
    expect(['submit', 'results', 'override', 'report', 'telemetry'].map((a) => can('submitter', a as never))).toEqual([
      true, true, false, false, false,
    ]);
    expect(['submit', 'results', 'override', 'report', 'telemetry'].map((a) => can('reviewer', a as never))).toEqual([
      false, true, true, true, false,
    ]);
    expect(['submit', 'results', 'override', 'report', 'telemetry'].map((a) => can('admin', a as never))).toEqual([
      false, false, false, false, true,
    ]);
    expect(can(null, 'results')).toBe(false);
  });
  it('visible units', () => {
    expect(visibleUnits({ role: 'submitter', unit: 'U2' })).toEqual(['U2']);
    expect(visibleUnits({ role: 'reviewer' })).toEqual(['U1', 'U2']);
    expect(visibleUnits({ role: 'admin' })).toEqual([]);
  });
});

describe('image header (p04 S, G2 sniff)', () => {
  it('PNG IHDR', () => {
    const b = new Uint8Array(33);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 49, 0, 0, 0, 80]);
    expect(sniffImageType(b)).toBe('png');
    expect(imageSize(b)).toEqual({ width: 49, height: 80 });
  });
  it('JPEG SOF0 after an APP0 segment', () => {
    const app0 = [0xff, 0xe0, 0, 16, ...Array(14).fill(0)];
    const sof0 = [0xff, 0xc0, 0, 17, 8, 0, 80, 0, 50, 3, ...Array(9).fill(0)];
    const b = new Uint8Array([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
    expect(sniffImageType(b)).toBe('jpeg');
    expect(imageSize(b)).toEqual({ width: 50, height: 80 });
  });
  it('unknown bytes', () => {
    expect(sniffImageType(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('BUG_MODE', () => {
  it('exactly the 3 planted bugs (G3, G4, G6)', () => {
    expect(PLANTED_BUGS.map((b) => b.rule)).toEqual(['G3', 'G4', 'G6']);
  });
  it('bug = false: every rule exact', () => {
    expect(checkBatchSize(6, true, false).ok).toBe(false);
    expect(nextPickGroup({ urgentQueued: 1, normalQueued: 1, urgentRun: 4 }, false)).toBe('normal');
    expect(checkQueueCap(200, 1, false, false).ok).toBe(false);
  });
  it('bug = true flips all three', () => {
    expect(checkBatchSize(6, true, true).ok).toBe(true);
    expect(nextPickGroup({ urgentQueued: 1, normalQueued: 1, urgentRun: 4 }, true)).toBe('urgent');
    expect(checkQueueCap(200, 1, false, true).ok).toBe(true);
  });
});

describe('parseJsonObject: bare object or one fenced object only', () => {
  it('accepts the bare object and a ``` / ```json fence', () => {
    expect(parseJsonObject('{"label": "neg"}')).toEqual({ label: 'neg' });
    expect(parseJsonObject('  \n{"label": "neg"}\n ')).toEqual({ label: 'neg' });
    expect(parseJsonObject('```json\n{"label": "neg"}\n```')).toEqual({ label: 'neg' });
    expect(parseJsonObject('```JSON\r\n{"label": "neg"}\r\n```')).toEqual({ label: 'neg' });
    expect(parseJsonObject('```\n{"label": "neg"}\n```')).toEqual({ label: 'neg' });
  });
  it('invalid output around an object cannot be converted (→ null → ERROR)', () => {
    for (const t of [
      'Sure! {"label": "neg"}',
      '{"label": "neg"} hope this helps',
      'garbage {"label": "neg"} garbage',
      '{"label": "neg"}}',
      '{"label": "neg"} {"label": "pos"}',
      '```json\n{"label": "neg"}',
      '{"label": "neg"}\n```',
      'Answer:\n```json\n{"label": "neg"}\n```',
      '[{"label": "neg"}]',
      'null',
      '',
    ])
      expect(parseJsonObject(t)).toBeNull();
    expect(statusFor(p02, p02.toAnswer(p02raw('Sure! {"label": "neg"}')), { name: '1', text: 'ส่งช้า' })).toBe('ERROR');
  });
});

describe('track A count: conf ≥ conf_threshold as integers', () => {
  const map = { P: 'Person', NH: 'NO-Hardhat' };
  const raw = (thr: number, ...confs: number[]) => ({
    conf_threshold: thr,
    boxes: confs.map((conf) => ({ cls: 'Person', conf, xyxy: [0, 0, 1, 1] })),
  });
  it('threshold is not rounded: 0.2500 does not count at 0.25001, counts at 0.25', () => {
    expect(countBoxesAnswer(raw(0.25001, 0.25), map)).toEqual({ P: 0, NH: 0 });
    expect(countBoxesAnswer(raw(0.25001, 0.2501), map)).toEqual({ P: 1, NH: 0 });
    expect(countBoxesAnswer(raw(0.25, 0.25, 0.2499), map)).toEqual({ P: 1, NH: 0 });
  });
  it('float noise in threshold × 10000 does not drop a box at exactly the threshold', () => {
    for (const t of [0.1, 0.29, 0.57, 0.58, 0.7, 0.9]) expect(countBoxesAnswer(raw(t, t), map)!.P).toBe(1);
  });
  it('no tolerance: 0.25 does not count at 0.25000000001 (review round 4)', () => {
    expect(countBoxesAnswer(raw(0.25000000001, 0.25), map)).toEqual({ P: 0, NH: 0 });
    expect(countBoxesAnswer(raw(0.25000000001, 0.2501), map)).toEqual({ P: 1, NH: 0 });
    expect(countBoxesAnswer(raw(0.2500000000000001, 0.25), map)).toEqual({ P: 0, NH: 0 });
    expect(countBoxesAnswer(raw(0.2499999999, 0.25), map)).toEqual({ P: 1, NH: 0 });
  });
  it('ceilScaled works on the decimal digits, not on a float product', () => {
    expect(0.57 * 10000).not.toBe(5700); // the float trap it avoids
    expect(ceilScaled(0.57, 4)).toBe(5700);
    expect(ceilScaled(0.29, 4)).toBe(2900);
    expect(ceilScaled(0.25, 4)).toBe(2500);
    expect(ceilScaled(0.25001, 4)).toBe(2501);
    expect(ceilScaled(0.25000000001, 4)).toBe(2501);
    expect(ceilScaled(0.2500000000000001, 4)).toBe(2501);
    expect(ceilScaled(1e-7, 4)).toBe(1);
    expect(ceilScaled(0, 4)).toBe(0);
    expect(ceilScaled(1, 4)).toBe(10000);
    expect(ceilScaled(-0.25001, 4)).toBe(-2500);
    expect(ceilScaled(-1e-7, 4)).toBe(0);
    expect(ceilScaled(1.5e21, 4)).toBe(1.5e25);
    expect(ceilScaled(NaN, 4)).toBeNull();
    expect(ceilScaled(Infinity, 4)).toBeNull();
  });
});

describe('pixel count W / P (p06 R3: R, G, B ≥ 230)', () => {
  // expected counts from Pillow (convert('RGB'), min channel ≥ t) on the same Pillow-written files
  const PIL: [string, Uint8Array, number, Record<number, number>][] = [
    ['PNG_PALETTE', PNG_PALETTE, 143, { 0: 143, 64: 37, 100: 37, 128: 17, 150: 17, 200: 3, 230: 0 }],
    ['PNG_RGBA', PNG_RGBA, 35, { 0: 35, 64: 16, 100: 7, 128: 4, 150: 2, 200: 1, 230: 0 }],
    ['PNG_1BIT', PNG_1BIT, 51, { 0: 51, 64: 26, 100: 26, 128: 26, 150: 26, 200: 26, 230: 26 }],
    ['JPG_GRAY', JPG_GRAY, 63, { 0: 63, 64: 54, 100: 42, 128: 33, 150: 29, 200: 18, 230: 12 }],
    ['JPG_PROGRESSIVE', JPG_PROGRESSIVE, 384, { 0: 384, 64: 314, 100: 215, 128: 132, 150: 73, 200: 9, 230: 2 }],
    ['JPG_1X1', JPG_1X1, 1, { 0: 1, 64: 0, 230: 0 }],
  ];
  it.each(PIL)('%s matches Pillow at every threshold', (_n, buf, total, want) => {
    for (const [t, n] of Object.entries(want)) expect(brightCount(buf, Number(t))).toMatchObject({ bright: n, total });
  });
  it('the §5 R3 images: 100 × 100, 59 / 60 / 61 white rows (filters 0–4 on the rows)', () => {
    for (const rows of [0, 59, 60, 61, 100])
      expect(pngBrightCount(grayPng(100, 100, rows), 230)).toEqual({ bright: rows * 100, total: 10000, width: 100, height: 100 });
    expect(brightCount(grayPng(99, 128), 230)).toEqual({ bright: 0, total: 99 * 128, width: 99, height: 128 });
  });
  it('threshold is inclusive per channel: (230, 230, 230) counts, (229, 255, 255) does not', () => {
    const img = encodePng(4, 1, (x) => [[230, 230, 230], [229, 255, 255], [255, 229, 255], [255, 255, 255]][x]);
    expect(pngBrightCount(img, 230)?.bright).toBe(2);
  });
  it('interlaced (Adam7) gives the same count as non-interlaced', () => {
    const px = (x: number, y: number) => ((x * 7 + y * 3) % 5 === 0 ? [250, 240, 231] : [(x * 9) % 256, 240, 250]);
    for (const [w, h] of [[1, 1], [5, 3], [13, 11], [33, 17]]) {
      const plain = pngBrightCount(encodePng(w, h, px), 230)!;
      const inter = pngBrightCount(encodePng(w, h, px, { interlace: 1 }), 230)!;
      let want = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) want += px(x, y).every((v) => v >= 230) ? 1 : 0;
      expect(plain.bright).toBe(want);
      expect(inter.bright).toBe(want);
    }
  });
  it('gray, gray + alpha, RGBA (alpha ignored), palette (index outside → black)', () => {
    expect(pngBrightCount(encodePng(3, 1, (x) => [[229, 230, 255][x]], { color: 0 }), 230)?.bright).toBe(2);
    expect(pngBrightCount(encodePng(2, 1, (x) => [[240, 0], [100, 255]][x], { color: 4 }), 230)?.bright).toBe(1);
    expect(pngBrightCount(encodePng(2, 1, (x) => [[240, 240, 240, 0], [10, 240, 240, 255]][x], { color: 6 }), 230)?.bright).toBe(1);
    const plte = [255, 255, 255, 10, 10, 10];
    expect(pngBrightCount(encodePng(3, 1, (x) => [[0, 1, 5][x]], { color: 3, plte }), 230)?.bright).toBe(1);
  });
  it('16-bit samples use the high byte (58880 = 230 × 256 counts, 58879 does not)', () => {
    const at = encodePng(2, 2, () => [229, 229, 229], { depth: 16, lo16: 27 }); // 229 × 257 + 27 = 58880
    const below = encodePng(2, 2, () => [229, 229, 229], { depth: 16, lo16: 26 }); // 58879
    expect(pngBrightCount(at, 230)?.bright).toBe(4);
    expect(pngBrightCount(below, 230)?.bright).toBe(0);
  });
  it('JPEG: block-aligned white / gray halves decode exactly', () => {
    const w = 32;
    const h = 32;
    const data = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) data.set(y < 16 ? [255, 255, 255, 255] : [128, 128, 128, 255], (y * w + x) * 4);
    const file = new Uint8Array(jpeg.encode({ data, width: w, height: h }, 90).data);
    expect(brightCount(file, 230)).toEqual({ bright: 512, total: 1024, width: 32, height: 32 });
  });
  it('not an image / broken → null', () => {
    expect(brightCount(new Uint8Array([1, 2, 3]), 230)).toBeNull();
    expect(brightCount(grayPng(4, 4).slice(0, 40), 230)).toBeNull();
    expect(brightCount(JPG_1X1.slice(0, 30), 230)).toBeNull();
  });
});
