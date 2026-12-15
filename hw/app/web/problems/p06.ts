// โจทย์ 6 · StormEye — track B, image (ref/problems/06_stormeye.md §4–§5).

import { baseName, parseJsonObject, worstStatus } from '../lib/rules';
import { buildMockTokens, confPctForField, mockLogprobFor } from '../lib/rules/logprobs';
import type { BoundaryCase, ItemInfo, Problem, Status, TrackBRaw } from './types';

const MAIN_FIELD = 'label';
export const LABELS = ['damaged', 'undamaged'] as const;
export const BRIGHT_MIN = 230; // §4: a cloud pixel has R ≥ 230 and G ≥ 230 and B ≥ 230

// §4 mock: p<p_pct>, suffix allowed (p72_a.png); anything else = p10.
// label = damaged when p_pct ≥ 50 else undamaged · summary_th = 'สรุปจำลอง p<p_pct>' · S and W come from the real image.
const MOCK_RE = /^p(\d+)(?:_.*)?$/;
const MOCK_DEFAULT = 10;

// §4 schema: summary_len = code points of summary_th after trimming both ends, range 0–2,000 (longer → 2,000).
// The trim set is written out (= String.prototype.trim: ECMAScript WhiteSpace + LineTerminator) because Python's
// str.strip() differs (it trims U+001C–U+001F and U+0085, keeps U+FEFF). Same set in ai/problems/p06.py (parity test).
export const SUMMARY_LEN_MAX = 2000;
const TRIM_RE = /^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$/g;

export function trimSummary(s: string): string {
  return s.replace(TRIM_RE, '');
}

export function summaryLen(s: string): number {
  return Math.min(SUMMARY_LEN_MAX, [...trimSummary(s)].length);
}

export function parseMockName(name: string): { pPct: number } {
  const m = MOCK_RE.exec(baseName(name));
  return { pPct: m ? Math.min(100, Number(m[1])) : MOCK_DEFAULT };
}

function mockRaw(itemName: string): TrackBRaw {
  const { pPct } = parseMockName(itemName);
  const label = pPct >= 50 ? 'damaged' : 'undamaged';
  const confPct = label === 'damaged' ? pPct : 100 - pPct; // inverse of the §4 p_pct rule
  const content = `{"label": ${JSON.stringify(label)}, "summary_th": ${JSON.stringify(`สรุปจำลอง p${pPct}`)}}`;
  const logprobs = buildMockTokens(content, MAIN_FIELD, mockLogprobFor(confPct));
  return { text: content, logprobs, completion_tokens: logprobs.length };
}

/**
 * §4: JSON not readable or label not exactly 'damaged' / 'undamaged' → null (ERROR, G5 path).
 * p_pct = conf_pct (damaged) · 100 − conf_pct (undamaged) · summary_len = summaryLen(summary_th), 0–2,000
 * (0 when summary_th is missing or not a string).
 */
function toAnswer(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { text?: unknown; logprobs?: unknown };
  const obj = parseJsonObject(r.text);
  if (!obj) return null;
  const label = obj[MAIN_FIELD];
  if (label !== 'damaged' && label !== 'undamaged') return null;
  const conf = confPctForField(r, MAIN_FIELD);
  if (conf === null) return null;
  return {
    label,
    p_pct: label === 'damaged' ? conf : 100 - conf,
    summary_len: typeof obj.summary_th === 'string' ? summaryLen(obj.summary_th) : 0,
  };
}

/** summary_th of the stored raw (batch-summary), trimmed; null when it cannot be read */
export function summaryOf(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = parseJsonObject((raw as { text?: unknown }).text);
  return obj && typeof obj.summary_th === 'string' ? trimSummary(obj.summary_th) : null;
}

// §5 R1–R4 + G7 · S = short side, W / P = cloud / all pixels of the uploaded image (the web reads them from the file)
function rules(answer: Record<string, unknown> | null, item: ItemInfo): Status {
  if (!answer) return 'INVALID'; // callers map a null answer to ERROR before calling (statusFor)
  const p = typeof answer.p_pct === 'number' ? Math.trunc(answer.p_pct) : 0;
  const hits: Status[] = [];
  if (p < 40) hits.push('OK'); // R1
  if (p >= 40 && p <= 69) hits.push('WARN'); // R1
  if (p >= 70) hits.push('ALERT'); // R1
  if (p >= 35 && p <= 65) hits.push('WARN'); // R2 (at least WARN)
  // R3: W × 100 > 60 × P (integers). Pixels that could not be counted cannot be judged → INVALID.
  const W = item.brightPixels;
  const P = item.pixels;
  if (W === undefined || P === undefined || W * 100 > 60 * P) hits.push('INVALID');
  // R4: S < 100. An image whose size could not be read cannot be judged → INVALID.
  const S = item.width && item.height ? Math.min(item.width, item.height) : null;
  if (S === null || S < 100) hits.push('INVALID');
  return worstStatus(...hits);
}

const GRAY = { width: 128, height: 128 }; // §4: test images of the other rules are gray (128, 128, 128) 128 × 128
const row = (
  rule: string,
  input: string,
  expect: Status,
  note: string,
  image: { width: number; height: number; whiteRows?: number } = GRAY,
): BoundaryCase => ({ rule, input, expect, note, image: { ...image } });

// §5 edge table (every row: below · at · above), G7 examples (TC-PRI-1/2), §9 TC-MOCK-1. PNG everywhere (§5: R3 must
// be PNG; the same for the others keeps the gray exact). R3 / R4 / G7 rows carry a suffix so the names differ.
const BOUNDARY: BoundaryCase[] = [
  row('R2', 'p34.png', 'OK', 'TC-R2-1 · R2 p_pct = 35 · below'),
  row('R2', 'p35.png', 'WARN', 'TC-R2-2 · R2 p_pct = 35 · at'),
  row('R2', 'p36.png', 'WARN', 'TC-R2-3 · R2 p_pct = 35 · above'),
  row('R1', 'p39.png', 'WARN', 'TC-R1-1 · R1 p_pct = 40 · below (from R2)'),
  row('R1', 'p40.png', 'WARN', 'TC-R1-2 · R1 p_pct = 40 · at'),
  row('R1', 'p41.png', 'WARN', 'TC-R1-3 · R1 p_pct = 40 · above'),
  row('R1', 'p69.png', 'WARN', 'TC-R1-4 · R1 p_pct = 70 · below'),
  row('R1', 'p70.png', 'ALERT', 'TC-R1-5 · R1 p_pct = 70 · at'),
  row('R1', 'p71.png', 'ALERT', 'TC-R1-6 · R1 p_pct = 70 · above'),
  row('R3', 'p10_white59.png', 'OK', 'TC-R3-1 · R3 cloud 60% · below (100 × 100, 59 white rows)', { width: 100, height: 100, whiteRows: 59 }),
  row('R3', 'p10_white60.png', 'OK', 'TC-R3-2 · R3 cloud 60% · at (60 white rows)', { width: 100, height: 100, whiteRows: 60 }),
  row('R3', 'p10_white61.png', 'INVALID', 'TC-R3-3 · R3 cloud 60% · above (61 white rows)', { width: 100, height: 100, whiteRows: 61 }),
  row('R4', 'p10_99x128.png', 'INVALID', 'TC-R4-1 · R4 S = 100 · below (99 × 128)', { width: 99, height: 128 }),
  row('R4', 'p10_100x128.png', 'OK', 'TC-R4-2 · R4 S = 100 · at (100 × 128)', { width: 100, height: 128 }),
  row('R4', 'p10_101x128.png', 'OK', 'TC-R4-3 · R4 S = 100 · above (101 × 128)', { width: 101, height: 128 }),
  row('G7', 'p90_white61.png', 'INVALID', 'TC-PRI-1 · G7 p90 with 61 white rows', { width: 100, height: 100, whiteRows: 61 }),
  row('G7', 'p90_99x128.png', 'INVALID', 'TC-PRI-2 · G7 p90 at 99 × 128', { width: 99, height: 128 }),
  // TEST-DATA §2 extra rows (no TC id; TEST-DATA lists them as part of this boundaryCases): R2 upper end, R1 lowest
  row('R2', 'p65.png', 'WARN', 'TEST-DATA extra · R2 p_pct = 65 · at (upper end)'),
  row('R2', 'p66.png', 'WARN', 'TEST-DATA extra · R2 p_pct = 65 · above (WARN from R1 40–69)'),
  row('R1', 'p0.png', 'OK', 'TEST-DATA extra · R1 lowest p_pct = 0 (undamaged, conf 100)'),
  row('MOCK', 'house.png', 'OK', 'TC-MOCK-1 · default p10 (gray 128 × 128)'),
];

// prompt shared with ai/problems/p06.py (SYSTEM_PROMPT / USER_TEXT, parity test in ai/tests/test_answers.py)
const SYSTEM_PROMPT = [
  'You assess one satellite image of buildings taken after a hurricane.',
  'Answer with exactly one JSON object and nothing else, fields in this order:',
  '{"label": "...", "summary_th": "..."}',
  'label: damaged (buildings are damaged or flooded) or undamaged (buildings are not damaged).',
  'summary_th: one short sentence in Thai that describes what the image shows.',
].join('\n');
const USER_TEXT = 'Assess this satellite image and answer with the JSON object.';

export const p06: Problem = {
  id: '06',
  name: 'StormEye',
  track: 'B',
  itemKind: 'image',
  redBelowTenths: 500, // G10: ok_rate < 50.0
  mainField: MAIN_FIELD,
  maxTokens: 128,
  systemPrompt: SYSTEM_PROMPT,
  userPrompt: USER_TEXT,
  modelName: 'trained',
  brightMin: BRIGHT_MIN,
  batchTop: {
    n: 3,
    scoreLabel: 'p_pct',
    textLabel: 'summary_th',
    score: (answer) => (answer && typeof answer.p_pct === 'number' ? Math.trunc(answer.p_pct) : null),
    text: summaryOf,
  },
  mockRaw: (itemName) => mockRaw(itemName),
  toAnswer,
  rules: (answer, item) => rules(answer, item),
  boundaryCases: BOUNDARY,
};

export default p06;
