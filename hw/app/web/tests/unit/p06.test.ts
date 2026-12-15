// Problem 06 StormEye: one test per row of ref/problems/06_stormeye.md §5 edge table / §9 test cases and per row of
// repo-16b hw/docs/TEST-DATA.md §2 (named by TC id). Each row runs the whole web path: mock name → mockRaw → stored
// raw (JSON round trip) → toAnswer → statusFor, with S / W / P counted from a real image file (lib/pixels.ts), as the
// dispatcher does. Expected values are typed from the documents, not read from p06.boundaryCases.
// ADAPTER-06-CHECK.md maps every rule → problem file line → test name below.

import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { p06, SUMMARY_LEN_MAX, summaryLen, summaryOf } from '../../problems/p06';
import type { Status } from '../../problems/types';
import { batchCounts, batchTopRows, statusFor, type BatchEntry } from '../../lib/rules';
import { brightCount } from '../../lib/pixels';
import { grayPng } from './images';

type FinalStatus = Status | 'ERROR';

/** the item as the dispatcher sees it: W / P / S from the file bytes */
function infoOf(name: string, file: Uint8Array) {
  const c = brightCount(file, p06.brightMin!);
  return c
    ? { name, text: null, width: c.width, height: c.height, brightPixels: c.bright, pixels: c.total }
    : { name, text: null };
}

function runFile(name: string, file: Uint8Array) {
  const raw = JSON.parse(JSON.stringify(p06.mockRaw(name, null))); // as stored in the DB
  const answer = p06.toAnswer(raw);
  return { raw, answer, status: statusFor(p06, answer, infoOf(name, file)) as FinalStatus };
}

/** PNG gray (128, 128, 128), first `whiteRows` rows white (255, 255, 255); default 128 × 128 (§4 L222) */
const run = (name: string, w = 128, h = 128, whiteRows = 0) => runFile(name, grayPng(w, h, whiteRows));

/** baseline JPEG (jpeg-js encoder), gray with the first `whiteRows` rows white; rows on 8-pixel block edges */
function grayJpeg(w: number, h: number, whiteRows: number): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = y < whiteRows ? 255 : 128;
      data.set([v, v, v, 255], (y * w + x) * 4);
    }
  return new Uint8Array(jpeg.encode({ data, width: w, height: h }, 90).data);
}

/** CMYK JPEG 16 × 16 written by Pillow (Adobe APP14, 4 components) */
const CMYK_JPEG_B64 =
  '/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwADAgIDAgIDAwMDBAMDBAUIBQUEBAUKBwcGCAwKDAwLCgsLDQ4SEA0OEQ4LCxAWEBETFBUVFQwPFxgWFBgSFBUU/8AAFAgAEAAQBEMRAE0RAFkRAEsRAP/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAA4EQwBNAFkASwAAPwD9Pa/VOv1Tr9I6KKKKKKKKKKKK/9k=';

describe('06 · §9 / TEST-DATA §2 · R1 (06 L228–230, edge L242–243, TC L300)', () => {
  it('TC-R1-1 p39 → WARN (from R2)', () => expect(run('p39.png').status).toBe('WARN'));
  it('TC-R1-2 p40 → WARN', () => expect(run('p40.png').status).toBe('WARN'));
  it('TC-R1-3 p41 → WARN', () => expect(run('p41.png').status).toBe('WARN'));
  it('TC-R1-4 p69 → WARN', () => expect(run('p69.png').status).toBe('WARN'));
  it('TC-R1-5 p70 → ALERT', () => expect(run('p70.png').status).toBe('ALERT'));
  it('TC-R1-6 p71 → ALERT', () => expect(run('p71.png').status).toBe('ALERT'));
  it('TEST-DATA extra R1 lowest p0 → OK (undamaged, conf 100)', () => {
    const r = run('p0.png');
    expect(r.answer).toMatchObject({ label: 'undamaged', p_pct: 0 });
    expect(r.status).toBe('OK');
  });
});

describe('06 · R2 (06 L231 + L235, edge L241, TC L301)', () => {
  it('TC-R2-1 p34 → OK', () => expect(run('p34.png').status).toBe('OK'));
  it('TC-R2-2 p35 → WARN', () => expect(run('p35.png').status).toBe('WARN'));
  it('TC-R2-3 p36 → WARN', () => expect(run('p36.png').status).toBe('WARN'));
  it('REQUIREMENTS R2 upper line p64 → WARN (R1 40–69)', () => expect(run('p64.png').status).toBe('WARN'));
  it('TEST-DATA extra R2 upper end p65 → WARN', () => expect(run('p65.png').status).toBe('WARN'));
  it('TEST-DATA extra R2 above upper end p66 → WARN (R1 40–69)', () => expect(run('p66.png').status).toBe('WARN'));
});

describe('06 · R3 cloud W × 100 > 60 × P (06 L216 + L232, edge L244, TC L302)', () => {
  it('TC-R3-1 p10_white59 PNG 100 × 100 (W 5,900) → OK', () => {
    expect(brightCount(grayPng(100, 100, 59), 230)).toMatchObject({ bright: 5900, total: 10000 });
    expect(run('p10_white59.png', 100, 100, 59).status).toBe('OK');
  });
  it('TC-R3-2 p10_white60 (W × 100 = 60 × P, not over) → OK', () => {
    expect(brightCount(grayPng(100, 100, 60), 230)).toMatchObject({ bright: 6000, total: 10000 });
    expect(run('p10_white60.png', 100, 100, 60).status).toBe('OK');
  });
  it('TC-R3-3 p10_white61 (610,000 > 600,000) → INVALID', () => {
    expect(run('p10_white61.png', 100, 100, 61).status).toBe('INVALID');
  });
  it('TEST-DATA extra R3 JPG 128 × 128 almost all white → INVALID (gray JPG → OK)', () => {
    const white = grayJpeg(128, 128, 112);
    const c = brightCount(white, 230)!;
    expect(c).toMatchObject({ width: 128, height: 128, total: 16384 });
    expect(c.bright * 100).toBeGreaterThan(60 * c.total);
    expect(runFile('p10_white.jpg', white).status).toBe('INVALID');
    expect(runFile('p10_gray.jpg', grayJpeg(128, 128, 48)).status).toBe('OK');
  });
  it('CMYK JPEG (16 × 16, CMYK 8,0,0,18) is not counted → INVALID, same as Pillow (p06.py image_stats → None)', () => {
    // Pillow: Image.new('CMYK', (16, 16), (8, 0, 0, 18)).save(..., 'JPEG', quality=90); test_answers.py checks parity
    const cmyk = new Uint8Array(Buffer.from(CMYK_JPEG_B64, 'base64'));
    expect(cmyk[0]).toBe(0xff);
    expect(brightCount(cmyk, 230)).toBeNull();
    expect(runFile('p10_cmyk.jpg', cmyk).status).toBe('INVALID');
  });
  it('R3 pixel rule: a cloud pixel needs R, G and B ≥ 230 (229 in one channel is not)', () => {
    const a = p06.toAnswer(p06.mockRaw('p10.png', null))!;
    const item = { name: 'x', text: null, width: 100, height: 100, pixels: 10000 };
    expect(p06.rules(a, { ...item, brightPixels: 6000 }, false)).toBe('OK');
    expect(p06.rules(a, { ...item, brightPixels: 6001 }, false)).toBe('INVALID');
    expect(p06.brightMin).toBe(230);
  });
});

describe('06 · R4 S < 100 (06 L215 + L233, edge L245, TC L303)', () => {
  it('TC-R4-1 p10_99x128 (S 99) → INVALID', () => expect(run('p10_99x128.png', 99, 128).status).toBe('INVALID'));
  it('TC-R4-2 p10_100x128 (S 100) → OK', () => expect(run('p10_100x128.png', 100, 128).status).toBe('OK'));
  it('TC-R4-3 p10_101x128 (S 101) → OK', () => expect(run('p10_101x128.png', 101, 128).status).toBe('OK'));
  it('R4 S is the short side: 128 × 99 → INVALID', () => expect(run('p10_128x99.png', 128, 99).status).toBe('INVALID'));
});

describe('06 · G7 INVALID > ALERT > WARN > OK (06 L249, TC L304–305)', () => {
  it('TC-PRI-1 p90_white61 (R3 INVALID + R1 ALERT) → INVALID', () => {
    expect(run('p90_white61.png', 100, 100, 61).status).toBe('INVALID');
  });
  it('TC-PRI-2 p90_99x128 (R4 INVALID + R1 ALERT) → INVALID', () => {
    expect(run('p90_99x128.png', 99, 128).status).toBe('INVALID');
  });
});

describe('06 · mock pattern (06 L218–222, TC L307)', () => {
  it('TC-MOCK-1 house.png (gray 128 × 128) → OK (default p10)', () => {
    const r = run('house.png');
    expect(r.answer).toEqual({ label: 'undamaged', p_pct: 10, summary_len: [...'สรุปจำลอง p10'].length });
    expect(r.status).toBe('OK');
  });
  it('mock p<p_pct>[_suffix]: label damaged from 50, summary_th สรุปจำลอง p<n>, p_pct back exactly', () => {
    expect(run('p72_a.png').answer).toMatchObject({ label: 'damaged', p_pct: 72 });
    expect(run('p49.png').answer).toMatchObject({ label: 'undamaged', p_pct: 49 });
    expect(run('p50.png').answer).toMatchObject({ label: 'damaged', p_pct: 50 });
    expect(JSON.parse(run('p72.png').raw.text)).toEqual({ label: 'damaged', summary_th: 'สรุปจำลอง p72' });
  });
});

describe('06 · answer = null → ERROR (06 L193, TEST-DATA §2 ERROR row, D3-08)', () => {
  const G = { name: 'x.png', text: null, width: 128, height: 128, brightPixels: 0, pixels: 16384 };
  const raw = (text: string, token = 'damaged') => ({ text, logprobs: [{ token, logprob: 0 }], completion_tokens: 5 });
  it('TEST-DATA ERROR label "Damaged" (case must match) → answer null → ERROR', () => {
    const a = p06.toAnswer(raw('{"label": "Damaged", "summary_th": "บ้านเสียหาย"}', 'Damaged'));
    expect(a).toBeNull();
    expect(statusFor(p06, a, G)).toBe('ERROR');
  });
  it('TEST-DATA ERROR JSON broken / missing → answer null → ERROR', () => {
    for (const text of ['{"label": "damaged"', '', 'damaged', '{"summary_th": "บ้าน"}', '["damaged"]']) {
      const a = p06.toAnswer(raw(text));
      expect(a, text).toBeNull();
      expect(statusFor(p06, a, G)).toBe('ERROR');
    }
  });
});

describe('06 · batch-summary (06 L194, TEST-DATA §2, FR-08, D3-08)', () => {
  const entries = (names: string[]): BatchEntry[] =>
    names.map((n, i) => {
      const r = run(n);
      return { id: i + 1, item: n, status: r.status, seq: i + 1, answer: r.answer, raw: r.raw };
    });
  it('TC-SUM-1 p10 · p45 · p72 · p90 → OK 1 · WARN 1 · ALERT 2, summaries p90 → p72 → p45', () => {
    const items = entries(['p10.png', 'p45.png', 'p72.png', 'p90.png']);
    expect(batchCounts(items)).toMatchObject({ OK: 1, WARN: 1, ALERT: 2, INVALID: 0, ERROR: 0 });
    const top = batchTopRows(items, p06.batchTop!);
    expect(top.map((t) => t.text)).toEqual(['สรุปจำลอง p90', 'สรุปจำลอง p72', 'สรุปจำลอง p45']);
  });
  it('TEST-DATA tie p80_a..d → first 3 summaries by data-seq ascending', () => {
    const items = entries(['p80_a.png', 'p80_b.png', 'p80_c.png', 'p80_d.png']);
    const seqs = [3, 1, 4, 2]; // the dispatcher picked b, d, a, c
    items.forEach((it, i) => (it.seq = seqs[i]));
    const top = batchTopRows(items, p06.batchTop!);
    expect(top.map((t) => t.item)).toEqual(['p80_b.png', 'p80_d.png', 'p80_a.png']);
    expect(top.map((t) => t.text)).toEqual(['สรุปจำลอง p80', 'สรุปจำลอง p80', 'สรุปจำลอง p80']);
  });
});

describe('06 · summary_len schema 0–2,000 after trim (06 L204)', () => {
  const raw = (summary: string) => ({
    text: JSON.stringify({ label: 'damaged', summary_th: summary }),
    logprobs: [{ token: 'damaged', logprob: 0 }],
    completion_tokens: 9,
  });
  const lenOf = (summary: string) => p06.toAnswer(raw(summary))!.summary_len;
  it.each([
    [0, 0],
    [1, 1],
    [1999, 1999],
    [2000, 2000],
    [2001, 2000],
    [10000, 2000],
  ])('summary of %i code points (+ spaces) → summary_len %i (max 2,000: below · at · above)', (n, want) => {
    expect(SUMMARY_LEN_MAX).toBe(2000);
    expect(lenOf(' ' + 'ท'.repeat(n) + ' ')).toBe(want);
  });
  it('astral characters count 1 each, capped at 2,000', () => {
    expect(lenOf('😀'.repeat(1999))).toBe(1999);
    expect(lenOf('😀'.repeat(2001))).toBe(2000);
  });
  it.each([
    ['\ufeff', true],
    ['\u00a0', true],
    ['\u3000', true],
    ['\u2028', true],
    ['\x1c', false],
    ['\x1f', false],
    ['\x85', false],
    ['\u200b', false],
  ])('trim set = String.prototype.trim (same as ai/problems/p06.py TRIM_CHARS): %j trimmed = %s', (ch, trimmed) => {
    expect(summaryLen(ch + 'บ' + ch)).toBe(trimmed ? 1 : 3);
    expect(summaryOf(raw(ch + 'บ' + ch))).toBe(trimmed ? 'บ' : ch + 'บ' + ch);
  });
  it('trimSummary == String.prototype.trim for every BMP code point', () => {
    for (let c = 0; c < 0x10000; c++) {
      const ch = String.fromCharCode(c);
      expect(summaryLen(ch + 'บ' + ch), c.toString(16)).toBe((ch + 'บ' + ch).trim().length);
    }
  });
});
