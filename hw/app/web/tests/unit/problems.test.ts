// Every adapter's boundaryCases, checked end to end through the mock: mockRaw → toAnswer → statusFor.
// The expected tables below are typed again from ref/problems/*.md §5 / §9 (not copied from the adapters), and each
// table row must be present in the adapter's boundaryCases.

import { describe, expect, it } from 'vitest';
import { getProblem, normalizeProblemId, PROBLEMS } from '../../problems';
import type { BoundaryCase, Problem, Status, TrackARaw, TrackBRaw } from '../../problems/types';
import { p02, parseMockText } from '../../problems/p02';
import { mockDescription, p04, parseMockName as parseP04 } from '../../problems/p04';
import { p06, parseMockName as parseP06, summaryOf } from '../../problems/p06';
import { p07, parseMockName as parseP07 } from '../../problems/p07';
import { p09, parseMockName as parseP09 } from '../../problems/p09';
import { batchCounts, batchTopRows, statusFor, type BatchEntry } from '../../lib/rules';
import { brightCount } from '../../lib/pixels';
import { grayPng } from './images';

/** default test image per problem: p04 §5 60 × 80 · p06 §4 gray 128 × 128 */
function defaultImage(p: Problem): BoundaryCase['image'] {
  if (p.id === '04') return { width: 60, height: 80 };
  if (p.id === '06') return { width: 128, height: 128 };
  return undefined;
}

/** what the dispatcher gives rules(): the size, and for brightMin problems W / P counted from a real PNG */
function itemInfo(p: Problem, image: BoundaryCase['image']) {
  if (!image) return {};
  const info: { width: number; height: number; brightPixels?: number; pixels?: number } = {
    width: image.width,
    height: image.height,
  };
  if (p.brightMin !== undefined) {
    const c = brightCount(grayPng(image.width, image.height, image.whiteRows ?? 0), p.brightMin)!;
    info.brightPixels = c.bright;
    info.pixels = c.total;
  }
  return info;
}

function run(p: Problem, c: Pick<BoundaryCase, 'input' | 'image'>, bug = false) {
  const isText = p.itemKind === 'text';
  const name = isText ? '1' : c.input;
  const text = isText ? c.input : null;
  const raw = JSON.parse(JSON.stringify(p.mockRaw(name, text))); // as stored (JSON round trip)
  const answer = p.toAnswer(raw);
  const info = itemInfo(p, c.image ?? defaultImage(p));
  return { raw, answer, status: statusFor(p, answer, { name, text, ...info }, bug) };
}

describe.each(Object.values(PROBLEMS))('adapter $id $name · boundaryCases', (p) => {
  it.each(p.boundaryCases.map((c) => [c.note ?? c.rule, c] as const))('%s', (_n, c) => {
    expect(run(p, c).status).toBe(c.expect);
    expect(run(p, c, true).status).toBe(c.expect); // BUG_MODE never touches R1–R4 / G7
  });
  it('has rows for R1 R2 R3 R4 G7 and the mock default', () => {
    const rules = new Set(p.boundaryCases.map((c) => c.rule));
    for (const r of ['R1', 'R2', 'R3', 'R4', 'G7', 'MOCK']) expect(rules.has(r)).toBe(true);
  });
});

type Row = [rule: string, input: string, expect: Status];
function expectRows(p: Problem, rows: Row[], match: (c: BoundaryCase, input: string) => boolean) {
  for (const [rule, input, status] of rows) {
    const found = p.boundaryCases.find((c) => c.rule === rule && match(c, input));
    expect(found, `${p.id} ${rule} ${input}`).toBeDefined();
    expect(found!.expect, `${p.id} ${rule} ${input}`).toBe(status);
  }
}

describe('07 SiteGate (ref/problems/07_sitegate.md)', () => {
  // §5 edge table + G7 examples + §9 TC-MOCK-1
  const TABLE: Row[] = [
    ['R1', 'p5_nh0_nm0_nv0', 'OK'], ['R1', 'p5_nh1_nm0_nv0', 'ALERT'], ['R1', 'p5_nh2_nm0_nv0', 'ALERT'],
    ['R2', 'p5_nh0_nm0_nv0', 'OK'], ['R2', 'p5_nh0_nm1_nv0', 'WARN'], ['R2', 'p5_nh0_nm2_nv0', 'ALERT'],
    ['R2', 'p5_nh0_nm1_nv0', 'WARN'], ['R2', 'p5_nh0_nm2_nv0', 'ALERT'], ['R2', 'p5_nh0_nm3_nv0', 'ALERT'],
    ['R3', 'p4_nh0_nm0_nv1', 'WARN'], ['R3', 'p4_nh0_nm0_nv2', 'WARN'], ['R3', 'p4_nh0_nm0_nv3', 'ALERT'],
    ['R4', 'p0_nh0_nm0_nv0', 'INVALID'], ['R4', 'p1_nh0_nm0_nv0', 'OK'], ['R4', 'p2_nh0_nm0_nv0', 'OK'],
    ['R4', 'p15_nh0_nm0_nv0', 'OK'], ['R4', 'p16_nh0_nm0_nv0', 'INVALID'], ['R4', 'p17_nh0_nm0_nv0', 'INVALID'],
    ['G7', 'p16_nh1_nm0_nv0', 'INVALID'], ['G7', 'p5_nh0_nm1_nv3', 'ALERT'],
  ];
  it('boundaryCases contain every table row', () => {
    expectRows(p07, TABLE, (c, input) => c.input === `${input}.jpg`);
    expect(p07.boundaryCases.find((c) => c.rule === 'MOCK')).toMatchObject({ input: 'gate.jpg', expect: 'OK' });
    expect(p07.boundaryCases.length).toBe(TABLE.length + 1);
  });
  it('§9 test cases', () => {
    const st = (n: string) => run(p07, { input: n }).status;
    expect([0, 1, 2].map((nh) => st(`p5_nh${nh}_nm0_nv0.jpg`))).toEqual(['OK', 'ALERT', 'ALERT']);
    expect([0, 1, 2, 3].map((nm) => st(`p5_nh0_nm${nm}_nv0.jpg`))).toEqual(['OK', 'WARN', 'ALERT', 'ALERT']);
    expect([1, 2, 3].map((nv) => st(`p4_nh0_nm0_nv${nv}.jpg`))).toEqual(['WARN', 'WARN', 'ALERT']);
    expect([0, 1, 2, 15, 16, 17].map((p) => st(`p${p}_nh0_nm0_nv0.jpg`))).toEqual([
      'INVALID', 'OK', 'OK', 'OK', 'INVALID', 'INVALID',
    ]);
    expect(st('p16_nh1_nm0_nv0.jpg')).toBe('INVALID');
    expect(st('gate.jpg')).toBe('OK');
  });
  it('mock name format: suffix allowed, anything else = p3_nh0_nm0_nv0', () => {
    expect(parseP07('p6_nh0_nm1_nv3.jpg')).toEqual({ P: 6, NH: 0, NM: 1, NV: 3 });
    expect(parseP07('p6_nh0_nm1_nv3_a.jpg')).toEqual({ P: 6, NH: 0, NM: 1, NV: 3 });
    expect(parseP07('p6_nh0_nm1_nv3_fail2.png')).toEqual({ P: 6, NH: 0, NM: 1, NV: 3 });
    expect(parseP07('gate.jpg')).toEqual({ P: 3, NH: 0, NM: 0, NV: 0 });
    expect(parseP07('p6_nh0_nm1.jpg')).toEqual({ P: 3, NH: 0, NM: 0, NV: 0 });
  });
  it('mock raw = track A schema; answer counts only boxes with conf ≥ conf_threshold of the 4 classes', () => {
    const raw = p07.mockRaw('p6_nh0_nm1_nv3.jpg', null) as TrackARaw;
    expect(raw.conf_threshold).toBe(0.25);
    expect(raw.imgsz).toBe(640);
    for (const b of raw.boxes) {
      expect(b.conf).toBeGreaterThanOrEqual(0.1);
      expect(Math.round(b.conf * 10000)).toBe(b.conf * 10000);
      expect(b.xyxy).toHaveLength(4);
      expect(p07.classes).toContain(b.cls);
    }
    expect(p07.toAnswer(raw)).toEqual({ P: 6, NH: 0, NM: 1, NV: 3 });
  });
  it('toAnswer: threshold compared as integers; bad raw → null', () => {
    const raw = { boxes: [{ cls: 'NO-Hardhat', conf: 0.3, xyxy: [0, 0, 1, 1] }], conf_threshold: 0.3, imgsz: 640 };
    expect(p07.toAnswer(raw)).toEqual({ P: 0, NH: 1, NM: 0, NV: 0 });
    expect(p07.toAnswer({ ...raw, conf_threshold: 0.3001 })).toEqual({ P: 0, NH: 0, NM: 0, NV: 0 });
    expect(p07.toAnswer({ boxes: 'x', conf_threshold: 0.25 })).toBeNull();
    expect(p07.toAnswer({ boxes: [] })).toBeNull();
    expect(p07.toAnswer(null)).toBeNull();
    expect(statusFor(p07, p07.toAnswer(null), { name: 'x.jpg', text: null })).toBe('ERROR');
  });
  it('red threshold 90.0', () => expect(p07.redBelowTenths).toBe(900));
  it('meta', () => expect(p07).toMatchObject({ id: '07', track: 'A', itemKind: 'image' }));
});

describe('02 VoiceOfCustomer (ref/problems/02_voice_of_customer.md)', () => {
  const TABLE: Row[] = [
    ['R1', '[[neg:79]] ส่งช้า', 'WARN'], ['R1', '[[neg:80]] ส่งช้า', 'ALERT'], ['R1', '[[neg:81]] ส่งช้า', 'ALERT'],
    ['R3', '[[pos:49]] ใช้ได้', 'WARN'], ['R3', '[[pos:50]] ใช้ได้', 'OK'], ['R3', '[[pos:51]] ใช้ได้', 'OK'],
    ['R3', '[[neu:49]] ใช้ได้', 'WARN'], ['R3', '[[neu:50]] ใช้ได้', 'OK'], ['R3', '[[neu:51]] ใช้ได้', 'OK'],
    ['R4', 'ดี', 'INVALID'], ['R4', 'ดีๆ', 'OK'], ['R4', 'ดีนะ', 'OK'],
    ['R2', '[[q:10]] มีสีดำไหม', 'WARN'], ['R2', '[[q:99]] มีสีดำไหม', 'WARN'],
    ['G7', '[[neg:95]] แย', 'INVALID'], ['G7', '[[xx:90]] ส่งช้า', 'INVALID'],
    ['R4', '[[xx:90]] ส่งช้า', 'INVALID'], // §9 TC-R4-4
  ];
  it('boundaryCases contain every table row', () => {
    expectRows(p02, TABLE, (c, input) => c.input === input);
    expect(p02.boundaryCases.find((c) => c.rule === 'MOCK')).toMatchObject({ input: 'สินค้าถึงแล้ว', expect: 'OK' });
    expect(p02.boundaryCases.length).toBe(TABLE.length + 1);
  });
  it('L of the R4 texts = 2 · 3 · 4 (code points: Thai vowels / marks count)', () => {
    expect(['ดี', 'ดีๆ', 'ดีนะ'].map((t) => p02.textLength!(t))).toEqual([2, 3, 4]);
    expect(p02.textLength!('[[neg:95]] แย')).toBe(2);
  });
  it('mock prefix and the one space after it are not counted; no prefix = neu 90', () => {
    expect(parseMockText('[[neg:85]] ส่งของช้ามาก')).toEqual({ label: 'neg', confPct: 85, body: 'ส่งของช้ามาก' });
    expect(parseMockText('สินค้าถึงแล้ว')).toMatchObject({ label: 'neu', confPct: 90 });
    expect(p02.textLength!('[[neg:85]] ' + 'ก'.repeat(500))).toBe(500);
    expect(p02.textLength!('[[neg:85]] ' + 'ก'.repeat(501))).toBe(501);
    expect(p02.textLength!('[[neg:85]] ')).toBe(0);
  });
  it('mock raw: JSON {"label"} text, logprobs give back exactly conf_pct for 0…100', () => {
    for (let c = 0; c <= 100; c++) {
      const raw = JSON.parse(JSON.stringify(p02.mockRaw('1', `[[neg:${c}]] ส่งช้า`))) as TrackBRaw;
      expect(raw.logprobs.map((t) => t.token).join('')).toBe(raw.text);
      expect(raw.completion_tokens).toBe(raw.logprobs.length);
      expect(p02.toAnswer(raw)).toEqual({ label: 'neg', conf_pct: c });
    }
    expect(JSON.parse((p02.mockRaw('1', 'ดี') as TrackBRaw).text)).toEqual({ label: 'neu' });
  });
  it('toAnswer: label lower-cased and trimmed, other labels kept, bad JSON → null (ERROR)', () => {
    const lp = [{ token: '{"label": "', logprob: 0 }, { token: ' NEG ', logprob: Math.log(0.935) }, { token: '"}', logprob: 0 }];
    expect(p02.toAnswer({ text: '{"label": " NEG "}', logprobs: lp })).toEqual({ label: 'neg', conf_pct: 93 });
    const xx = [{ token: '{"label": "', logprob: -1 }, { token: 'spam', logprob: 0 }, { token: '"}', logprob: -1 }];
    expect(p02.toAnswer({ text: '{"label": "spam"}', logprobs: xx })).toEqual({ label: 'spam', conf_pct: 100 });
    expect(p02.toAnswer({ text: 'negative', logprobs: lp })).toBeNull();
    expect(p02.toAnswer({ text: '{"label": 3}', logprobs: lp })).toBeNull();
    expect(p02.toAnswer({ text: '{"label": "neg"}' })).toBeNull();
    expect(statusFor(p02, p02.toAnswer({ text: '{' }), { name: '1', text: 'ส่งช้า' })).toBe('ERROR');
  });
  it('empty label is R4 INVALID, not ERROR (mock and model output)', () => {
    expect(run(p02, { input: '[[:90]] ส่งช้า' }).answer).toEqual({ label: '', conf_pct: 90 });
    expect(run(p02, { input: '[[:90]] ส่งช้า' }).status).toBe('INVALID');
    expect(run(p02, { input: '[[:10]] ดีมาก' }).status).toBe('INVALID');
    const lp = [{ token: '{"label": "', logprob: 0 }, { token: '"}', logprob: Math.log(0.9) }];
    const a = p02.toAnswer({ text: '{"label": ""}', logprobs: lp });
    expect(a).toEqual({ label: '', conf_pct: 90 });
    expect(statusFor(p02, a, { name: '1', text: 'ส่งช้ามาก' })).toBe('INVALID');
    const ws = [{ token: '{"label": "', logprob: 0 }, { token: '  ', logprob: Math.log(0.6) }, { token: '"}', logprob: 0 }];
    expect(statusFor(p02, p02.toAnswer({ text: '{"label": "  "}', logprobs: ws }), { name: '1', text: 'ส่งช้ามาก' })).toBe('INVALID');
  });
  it('fenced JSON converts; prose around the object → ERROR', () => {
    const text = '```json\n{"label": "neg"}\n```';
    const lp = [{ token: '```json\n{"label": "', logprob: 0 }, { token: 'neg', logprob: Math.log(0.855) }, { token: '"}\n```', logprob: 0 }];
    expect(p02.toAnswer({ text, logprobs: lp })).toEqual({ label: 'neg', conf_pct: 85 });
    const bad = 'Here: {"label": "neg"}';
    expect(statusFor(p02, p02.toAnswer({ text: bad, logprobs: [{ token: bad, logprob: 0 }] }), { name: '1', text: 'ส่งช้า' })).toBe('ERROR');
    expect(statusFor(p04, p04.toAnswer({ text: 'x {"category": "Bags"} y', logprobs: [{ token: 'x', logprob: 0 }] }), { name: 'a.png', text: null, width: 60, height: 80 })).toBe('ERROR');
  });
  it('§9 test cases', () => {
    const st = (t: string) => run(p02, { input: t }).status;
    expect(['79', '80', '81'].map((c) => st(`[[neg:${c}]] ส่งช้ามาก`))).toEqual(['WARN', 'ALERT', 'ALERT']);
    expect(st('[[q:10]] มีสีดำไหม')).toBe('WARN');
    expect(st('[[q:99]] มีสีดำไหม')).toBe('WARN');
    expect(['pos', 'neu'].flatMap((l) => [49, 50, 51].map((c) => st(`[[${l}:${c}]] ใช้ได้ดี`)))).toEqual([
      'WARN', 'OK', 'OK', 'WARN', 'OK', 'OK',
    ]);
    expect(['ดี', 'ดีๆ', 'ดีนะ'].map(st)).toEqual(['INVALID', 'OK', 'OK']);
    expect(st('[[xx:90]] ส่งช้า')).toBe('INVALID');
    expect(st('[[neg:95]] แย')).toBe('INVALID');
    expect(st('สินค้าถึงแล้ว')).toBe('OK');
  });
  it('red threshold 60.0 · max_tokens 16 · main field label', () => {
    expect(p02).toMatchObject({ id: '02', track: 'B', itemKind: 'text', redBelowTenths: 600, maxTokens: 16, mainField: 'label' });
  });
});

describe('04 ShopSnap (ref/problems/04_shopsnap.md)', () => {
  const W60 = { width: 60, height: 80 };
  // [rule, name without extension, expect, width]
  const TABLE: [string, string, Status, number][] = [
    ['R1', 'kA_f79_d100', 'WARN', 60], ['R1', 'kA_f80_d100', 'OK', 60], ['R1', 'kA_f81_d100', 'OK', 60],
    ['R1', 'kA_f49_d100', 'ALERT', 60], ['R1', 'kA_f50_d100', 'WARN', 60], ['R1', 'kA_f51_d100', 'WARN', 60],
    ['R2', 'kA_f90_d19', 'WARN', 60], ['R2', 'kA_f90_d20', 'OK', 60], ['R2', 'kA_f90_d21', 'OK', 60],
    ['R2', 'kA_f90_d199', 'OK', 60], ['R2', 'kA_f90_d200', 'OK', 60], ['R2', 'kA_f90_d201', 'WARN', 60],
    ['R3', 'kP_f90_d100', 'WARN', 60], ['R3', 'kC_f90_d100', 'OK', 60], ['R3', 'kF_f90_d100', 'OK', 60],
    ['R4', 'kA_f90_d100', 'INVALID', 49], ['R4', 'kA_f90_d100', 'OK', 50], ['R4', 'kA_f90_d100', 'OK', 51],
    ['G7', 'kP_f40_d100', 'ALERT', 60], ['G7', 'kA_f40_d100', 'INVALID', 49],
  ];
  it('boundaryCases contain every table row (with the image size)', () => {
    for (const [rule, base, status, w] of TABLE) {
      const found = p04.boundaryCases.find(
        (c) => c.rule === rule && c.image?.width === w && (c.input.startsWith(`${base}.`) || c.input.startsWith(`${base}_`)),
      );
      expect(found, `${rule} ${base} ${w}`).toBeDefined();
      expect(found!.expect).toBe(status);
      expect(found!.image!.height).toBe(80);
      expect(parseP04(found!.input)).toEqual(parseP04(base));
    }
    expect(p04.boundaryCases.find((c) => c.rule === 'MOCK')).toMatchObject({ expect: 'OK', image: W60 });
    expect(p04.boundaryCases.length).toBe(TABLE.length + 1);
  });
  it('mock name format: categories, suffix allowed, anything else = kA_f90_d100', () => {
    expect(parseP04('kA_f90_d100.jpg')).toEqual({ category: 'Apparel', confPct: 90, descLen: 100 });
    expect(parseP04('kC_f12_d3_a.jpg')).toEqual({ category: 'Accessories', confPct: 12, descLen: 3 });
    expect(parseP04('kF_f50_d20.png').category).toBe('Footwear');
    expect(parseP04('kP_f50_d20.png').category).toBe('Personal Care');
    expect(parseP04('shirt.jpg')).toEqual({ category: 'Apparel', confPct: 90, descLen: 100 });
    expect(parseP04('kX_f90_d100.jpg')).toEqual({ category: 'Apparel', confPct: 90, descLen: 100 });
  });
  it('mock raw: fields in order, gender Unisex, colour Black, desc_len = d, conf_pct back exactly', () => {
    for (const [cat, letter] of [['Apparel', 'A'], ['Accessories', 'C'], ['Footwear', 'F'], ['Personal Care', 'P']])
      for (const c of [0, 49, 50, 79, 80, 99, 100])
        for (const d of [0, 1, 19, 20, 200, 201]) {
          const raw = JSON.parse(JSON.stringify(p04.mockRaw(`k${letter}_f${c}_d${d}.jpg`, null))) as TrackBRaw;
          expect(Object.keys(JSON.parse(raw.text))).toEqual(['category', 'gender', 'colour', 'description']);
          expect(raw.logprobs.map((t) => t.token).join('')).toBe(raw.text);
          expect(p04.toAnswer(raw)).toEqual({ category: cat, gender: 'Unisex', colour: 'Black', conf_pct: c, desc_len: d });
        }
    expect(mockDescription(201)).toHaveLength(201);
    expect(mockDescription(201).trim()).toHaveLength(201);
  });
  it('R4 uses the short side of the real image; unknown size → INVALID', () => {
    const a = p04.toAnswer(p04.mockRaw('kA_f90_d100.jpg', null))!;
    expect(p04.rules(a, { name: 'x', text: null, width: 80, height: 49 }, false)).toBe('INVALID');
    expect(p04.rules(a, { name: 'x', text: null, width: 80, height: 50 }, false)).toBe('OK');
    expect(p04.rules(a, { name: 'x', text: null }, false)).toBe('INVALID');
  });
  it('§9 test cases', () => {
    const st = (n: string, width = 60) => run(p04, { input: n, image: { width, height: 80 } }).status;
    expect([49, 50, 51, 79, 80, 81].map((c) => st(`kA_f${c}_d100.jpg`))).toEqual(['ALERT', 'WARN', 'WARN', 'WARN', 'OK', 'OK']);
    expect([19, 20, 21, 199, 200, 201].map((d) => st(`kA_f90_d${d}.jpg`))).toEqual(['WARN', 'OK', 'OK', 'OK', 'OK', 'WARN']);
    expect(['P', 'A', 'C', 'F'].map((k) => st(`k${k}_f90_d100.jpg`))).toEqual(['WARN', 'OK', 'OK', 'OK']);
    expect([49, 50, 51].map((w) => st('kA_f90_d100.jpg', w))).toEqual(['INVALID', 'OK', 'OK']);
    expect(st('kP_f40_d100.jpg')).toBe('ALERT');
    expect(st('kA_f40_d100.jpg', 49)).toBe('INVALID');
    expect(st('shirt.jpg')).toBe('OK');
  });
  it('toAnswer: bad JSON → null (ERROR)', () => {
    expect(p04.toAnswer({ text: 'Apparel', logprobs: [] })).toBeNull();
    expect(statusFor(p04, null, { name: 'x.jpg', text: null, ...W60 })).toBe('ERROR');
  });
  it('red threshold 75.0 · max_tokens 160 · main field category', () => {
    expect(p04).toMatchObject({ id: '04', track: 'B', itemKind: 'image', redBelowTenths: 750, maxTokens: 160, mainField: 'category' });
  });
});

describe('09 BloodCount (ref/problems/09_bloodcount.md)', () => {
  // §5 edge table (7 rows × below / at / above) + G7 examples, typed again from the problem file
  const TABLE: Row[] = [
    ['R1', 'r11_w1_p1', 'OK'], ['R1', 'r11_w2_p1', 'WARN'], ['R1', 'r11_w3_p1', 'ALERT'],
    ['R1', 'r11_w2_p1', 'WARN'], ['R1', 'r11_w3_p1', 'ALERT'], ['R1', 'r11_w4_p1', 'ALERT'],
    ['R2', 'r11_w1_p3', 'OK'], ['R2', 'r11_w1_p4', 'WARN'], ['R2', 'r11_w1_p5', 'WARN'],
    ['R3', 'r7_w1_p1', 'WARN'], ['R3', 'r8_w1_p1', 'OK'], ['R3', 'r9_w1_p1', 'OK'],
    ['R3', 'r4_w1_p1', 'ALERT'], ['R3', 'r5_w1_p1', 'WARN'], ['R3', 'r6_w1_p1', 'WARN'],
    ['R4', 'r37_w1_p1', 'OK'], ['R4', 'r38_w1_p1', 'OK'], ['R4', 'r39_w1_p1', 'INVALID'],
    ['R4', 'r0_w0_p0', 'INVALID'], ['R4', 'r0_w1_p0', 'ALERT'], ['R4', 'r0_w1_p1', 'ALERT'],
    ['G7', 'r39_w3_p0', 'INVALID'], ['G7', 'r6_w3_p1', 'ALERT'],
  ];
  it('boundaryCases = every table row + TC-MOCK-1', () => {
    expectRows(p09, TABLE, (c, input) => c.input === `${input}.jpg`);
    expect(p09.boundaryCases.find((c) => c.rule === 'MOCK')).toMatchObject({ input: 'slide.jpg', expect: 'OK' });
    expect(p09.boundaryCases.length).toBe(TABLE.length + 1);
  });
  it('§9 test cases (TC-R1 … TC-MOCK-1)', () => {
    const st = (n: string) => run(p09, { input: n }).status;
    expect([1, 2, 3, 4].map((w) => st(`r11_w${w}_p1.jpg`))).toEqual(['OK', 'WARN', 'ALERT', 'ALERT']);
    expect([3, 4, 5].map((p) => st(`r11_w1_p${p}.jpg`))).toEqual(['OK', 'WARN', 'WARN']);
    expect([4, 5, 6, 7, 8, 9].map((r) => st(`r${r}_w1_p1.jpg`))).toEqual(['ALERT', 'WARN', 'WARN', 'WARN', 'OK', 'OK']);
    // TC-R4-1…5: T = 0 · 1 · 39 · 40 · 41 (edge table names)
    expect(['r0_w0_p0', 'r0_w1_p0', 'r37_w1_p1', 'r38_w1_p1', 'r39_w1_p1'].map((n) => st(`${n}.jpg`))).toEqual([
      'INVALID', 'ALERT', 'OK', 'OK', 'INVALID',
    ]);
    expect(st('r39_w3_p0.jpg')).toBe('INVALID'); // TC-PRI-1
    expect(st('slide.jpg')).toBe('OK'); // TC-MOCK-1
    // R2 is "at least WARN": a higher status stays
    expect(st('r11_w3_p5.jpg')).toBe('ALERT');
  });
  it('mock name format: suffix allowed, anything else = r12_w1_p1', () => {
    expect(parseP09('r11_w1_p2.jpg')).toEqual({ rbc: 11, wbc: 1, plt: 2 });
    expect(parseP09('r11_w1_p2_a.jpg')).toEqual({ rbc: 11, wbc: 1, plt: 2 });
    expect(parseP09('slide.jpg')).toEqual({ rbc: 12, wbc: 1, plt: 1 });
    expect(parseP09('r1_w2.jpg')).toEqual({ rbc: 12, wbc: 1, plt: 1 });
  });
  it('mock raw: counted boxes at 0.9, boxes below conf_threshold ignored, 3 classes by name', () => {
    const raw = p09.mockRaw('r4_w3_p2.jpg', null) as TrackARaw;
    expect(raw.conf_threshold).toBe(0.25);
    for (const b of raw.boxes) {
      expect(p09.classes).toContain(b.cls);
      expect(b.conf).toBeGreaterThanOrEqual(0.1);
      expect(b.xyxy[2]).toBeLessThanOrEqual(640);
      expect(b.xyxy[3]).toBeLessThanOrEqual(480);
    }
    expect(p09.toAnswer(raw)).toEqual({ rbc: 4, wbc: 3, plt: 2 });
    expect(p09.toAnswer({ ...raw, conf_threshold: 0.1 })).toEqual({ rbc: 5, wbc: 4, plt: 3 });
    expect(p09.toAnswer({ boxes: [{ cls: 'rbc', conf: 0.9 }], conf_threshold: 0.25 })).toEqual({ rbc: 0, wbc: 0, plt: 0 });
    expect(p09.toAnswer({ boxes: 'x', conf_threshold: 0.25 })).toBeNull();
    expect(statusFor(p09, p09.toAnswer(null), { name: 'x.jpg', text: null })).toBe('ERROR');
  });
  it('red threshold 70.0 · meta', () => {
    expect(p09).toMatchObject({ id: '09', track: 'A', itemKind: 'image', redBelowTenths: 700 });
    expect(p09.countMap).toEqual({ rbc: 'RBC', wbc: 'WBC', plt: 'Platelets' });
  });
});

describe('06 StormEye (ref/problems/06_stormeye.md)', () => {
  const G = { width: 128, height: 128 };
  // §5 edge table: [rule, mock p_pct, expect, image] typed again from the problem file
  const TABLE: [string, number, Status, { width: number; height: number; whiteRows?: number }][] = [
    ['R2', 34, 'OK', G], ['R2', 35, 'WARN', G], ['R2', 36, 'WARN', G],
    ['R1', 39, 'WARN', G], ['R1', 40, 'WARN', G], ['R1', 41, 'WARN', G],
    ['R1', 69, 'WARN', G], ['R1', 70, 'ALERT', G], ['R1', 71, 'ALERT', G],
    ['R3', 10, 'OK', { width: 100, height: 100, whiteRows: 59 }],
    ['R3', 10, 'OK', { width: 100, height: 100, whiteRows: 60 }],
    ['R3', 10, 'INVALID', { width: 100, height: 100, whiteRows: 61 }],
    ['R4', 10, 'INVALID', { width: 99, height: 128 }],
    ['R4', 10, 'OK', { width: 100, height: 128 }],
    ['R4', 10, 'OK', { width: 101, height: 128 }],
    ['G7', 90, 'INVALID', { width: 100, height: 100, whiteRows: 61 }],
    ['G7', 90, 'INVALID', { width: 99, height: 128 }],
  ];
  it('boundaryCases = every table row (with the image) + TC-MOCK-1, all PNG', () => {
    for (const [rule, pct, status, image] of TABLE) {
      const found = p06.boundaryCases.find(
        (c) =>
          c.rule === rule &&
          parseP06(c.input).pPct === pct &&
          c.image?.width === image.width &&
          c.image?.height === image.height &&
          (c.image?.whiteRows ?? 0) === (image.whiteRows ?? 0),
      );
      expect(found, `${rule} p${pct} ${JSON.stringify(image)}`).toBeDefined();
      expect(found!.expect).toBe(status);
      expect(found!.input).toMatch(/\.png$/);
    }
    expect(p06.boundaryCases.find((c) => c.rule === 'MOCK')).toMatchObject({ input: 'house.png', expect: 'OK', image: G });
    // TEST-DATA §2 extra rows (R2 upper end 65 / 66, R1 lowest 0)
    const extra: [string, string, Status][] = [['R2', 'p65.png', 'WARN'], ['R2', 'p66.png', 'WARN'], ['R1', 'p0.png', 'OK']];
    for (const [rule, input, status] of extra) {
      expect(p06.boundaryCases.find((c) => c.input === input), input).toMatchObject({ rule, expect: status, image: G });
    }
    expect(p06.boundaryCases.length).toBe(TABLE.length + extra.length + 1);
    expect(new Set(p06.boundaryCases.map((c) => c.input)).size).toBe(p06.boundaryCases.length);
  });
  it('mock: p<p_pct>, label damaged from 50, summary_th, p_pct back exactly', () => {
    expect(parseP06('p72.png')).toEqual({ pPct: 72 });
    expect(parseP06('p72_a.png')).toEqual({ pPct: 72 });
    expect(parseP06('house.png')).toEqual({ pPct: 10 });
    expect(parseP06('p.png')).toEqual({ pPct: 10 });
    for (let pct = 0; pct <= 100; pct++) {
      const raw = JSON.parse(JSON.stringify(p06.mockRaw(`p${pct}.png`, null))) as TrackBRaw;
      expect(Object.keys(JSON.parse(raw.text))).toEqual(['label', 'summary_th']);
      expect(raw.logprobs.map((t) => t.token).join('')).toBe(raw.text);
      const summary = `สรุปจำลอง p${pct}`;
      expect(p06.toAnswer(raw)).toEqual({ label: pct >= 50 ? 'damaged' : 'undamaged', p_pct: pct, summary_len: [...summary].length });
      expect(summaryOf(raw)).toBe(summary);
    }
  });
  it('toAnswer: p_pct = conf_pct (damaged) / 100 − conf_pct (undamaged); bad JSON or label → null', () => {
    const lp = (pct: number) => (pct >= 100 ? 0 : Math.log((pct + 0.5) / 100));
    const raw = (label: string, pct: number, summary = '  บ้านปกติ  ') => {
      const text = `{"label":${JSON.stringify(label)},"summary_th":${JSON.stringify(summary)}}`;
      return { text, logprobs: [{ token: label, logprob: lp(pct) }] }; // brief schema: only the main-field tokens
    };
    expect(p06.toAnswer(raw('damaged', 94))).toEqual({ label: 'damaged', p_pct: 94, summary_len: 8 });
    expect(p06.toAnswer(raw('undamaged', 92))).toEqual({ label: 'undamaged', p_pct: 8, summary_len: 8 });
    expect(p06.toAnswer(raw('undamaged', 100))).toMatchObject({ p_pct: 0 });
    expect(p06.toAnswer(raw('Damaged', 90))).toBeNull(); // §4: label must be one of the 2 values
    expect(p06.toAnswer(raw(' damaged', 90))).toBeNull();
    expect(p06.toAnswer(raw('flooded', 90))).toBeNull();
    expect(p06.toAnswer({ text: '{"label": "damaged"', logprobs: [{ token: 'damaged', logprob: 0 }] })).toBeNull();
    expect(p06.toAnswer({ text: '{"label": "damaged"}', logprobs: [{ token: 'damaged', logprob: 0 }] })).toEqual({
      label: 'damaged', p_pct: 100, summary_len: 0,
    });
    expect(statusFor(p06, null, { name: 'x.png', text: null, ...G })).toBe('ERROR');
  });
  it('§9 test cases', () => {
    const st = (n: string, image: { width: number; height: number; whiteRows?: number } = G) => run(p06, { input: n, image }).status;
    expect([39, 40, 41, 69, 70, 71].map((p) => st(`p${p}.png`))).toEqual(['WARN', 'WARN', 'WARN', 'WARN', 'ALERT', 'ALERT']);
    expect([34, 35, 36].map((p) => st(`p${p}.png`))).toEqual(['OK', 'WARN', 'WARN']);
    expect([59, 60, 61].map((r) => st('p10.png', { width: 100, height: 100, whiteRows: r }))).toEqual(['OK', 'OK', 'INVALID']);
    expect([99, 100, 101].map((w) => st('p10.png', { width: w, height: 128 }))).toEqual(['INVALID', 'OK', 'OK']);
    expect(st('p90.png', { width: 100, height: 100, whiteRows: 61 })).toBe('INVALID'); // TC-PRI-1
    expect(st('p90.png', { width: 99, height: 128 })).toBe('INVALID'); // TC-PRI-2
    expect(st('house.png')).toBe('OK'); // TC-MOCK-1
    // R2 only matters at 35–39; 65 / 66 are R1 WARN
    expect([65, 66].map((p) => st(`p${p}.png`))).toEqual(['WARN', 'WARN']);
  });
  it('R3 / R4 read W, P, S from the image; unknown → INVALID', () => {
    const a = p06.toAnswer(p06.mockRaw('p10.png', null))!;
    const item = { name: 'x', text: null, width: 100, height: 100 };
    expect(p06.rules(a, { ...item, brightPixels: 6000, pixels: 10000 }, false)).toBe('OK');
    expect(p06.rules(a, { ...item, brightPixels: 6001, pixels: 10000 }, false)).toBe('INVALID');
    expect(p06.rules(a, item, false)).toBe('INVALID');
    expect(p06.rules(a, { name: 'x', text: null, brightPixels: 0, pixels: 1 }, false)).toBe('INVALID');
  });
  it('TC-SUM-1: batch p10 · p45 · p72 · p90 → OK 1 · WARN 1 · ALERT 2, summaries p90 · p72 · p45', () => {
    const names = ['p10.png', 'p45.png', 'p72.png', 'p90.png'];
    const items: BatchEntry[] = names.map((n, i) => {
      const r = run(p06, { input: n });
      return { id: i + 1, item: n, status: r.status, seq: i + 1, answer: r.answer, raw: r.raw };
    });
    expect(batchCounts(items)).toEqual({ OK: 1, WARN: 1, ALERT: 2, INVALID: 0, ERROR: 0, PENDING: 0 });
    const top = batchTopRows(items, p06.batchTop!);
    expect(top.map((t) => t.text)).toEqual(['สรุปจำลอง p90', 'สรุปจำลอง p72', 'สรุปจำลอง p45']);
    expect(top.map((t) => t.score)).toEqual([90, 72, 45]);
  });
  it('batch top: ties by data-seq ascending, no answer not ranked, at most 3', () => {
    const e = (id: number, seq: number | null, pct: number | null, status = 'WARN'): BatchEntry => ({
      id,
      item: `i${id}`,
      status,
      seq,
      answer: pct === null ? null : { label: 'damaged', p_pct: pct, summary_len: 1 },
      raw: { text: JSON.stringify({ label: 'damaged', summary_th: `s${id}` }) },
    });
    const items = [e(1, 4, 80), e(2, 2, 80), e(3, 3, 80), e(4, 1, null, 'ERROR'), e(5, null, 99, 'PROCESSING'), e(6, 5, 80)];
    const top = batchTopRows(items, p06.batchTop!);
    expect(top.map((t) => t.id)).toEqual([5, 2, 3]);
    expect(batchCounts(items)).toMatchObject({ WARN: 4, ERROR: 1, PENDING: 1 });
  });
  it('red threshold 50.0 · max_tokens 128 · main field label · brightMin 230', () => {
    expect(p06).toMatchObject({ id: '06', track: 'B', itemKind: 'image', redBelowTenths: 500, maxTokens: 128, mainField: 'label', brightMin: 230 });
  });
});

describe('registry', () => {
  it('getProblem from id / PROBLEM', () => {
    expect(getProblem('9')).toBe(p09);
    expect(getProblem('p06')).toBe(p06);
    expect(getProblem('07')).toBe(p07);
    expect(getProblem('2')).toBe(p02);
    expect(getProblem('p04')).toBe(p04);
    expect(normalizeProblemId('7')).toBe('07');
    expect(() => getProblem('99')).toThrow();
    const old = process.env.PROBLEM;
    process.env.PROBLEM = '04';
    expect(getProblem()).toBe(p04);
    if (old === undefined) delete process.env.PROBLEM;
    else process.env.PROBLEM = old;
  });
});
