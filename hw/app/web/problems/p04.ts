// โจทย์ 4 · ShopSnap — track B, image (ref/problems/04_shopsnap.md §4–§5).

import { baseName, charLength, parseJsonObject, worstStatus } from '../lib/rules';
import { buildMockTokens, confPctForField, mockLogprobFor } from '../lib/rules/logprobs';
import type { BoundaryCase, ItemInfo, Problem, Status, TrackBRaw } from './types';

const MAIN_FIELD = 'category';

// §4 mock: k<หมวด>_f<conf_pct>_d<L>, suffix allowed (kA_f90_d100_a.jpg); anything else = kA_f90_d100.
// gender = Unisex · colour = Black. S is not in the name: it is read from the real image.
const CATEGORY: Record<string, string> = { A: 'Apparel', C: 'Accessories', F: 'Footwear', P: 'Personal Care' };
const MOCK_RE = /^k([ACFP])_f(\d+)_d(\d+)(?:_.*)?$/;
const MOCK_DEFAULT = { category: 'Apparel', confPct: 90, descLen: 100 };

export function parseMockName(name: string): { category: string; confPct: number; descLen: number } {
  const m = MOCK_RE.exec(baseName(name));
  if (!m) return { ...MOCK_DEFAULT };
  return { category: CATEGORY[m[1]], confPct: Math.min(100, Number(m[2])), descLen: Number(m[3]) };
}

const FILLER = 'A plain studio photo of the product on a white background with soft even light. ';

/** an English description of exactly `n` code points after trim (no leading / trailing space) */
export function mockDescription(n: number): string {
  let s = '';
  while (s.length < n) s += FILLER;
  s = s.slice(0, n);
  if (s.endsWith(' ')) s = s.slice(0, -1) + '.';
  return s;
}

function mockRaw(itemName: string): TrackBRaw {
  const { category, confPct, descLen } = parseMockName(itemName);
  const content =
    `{"category": ${JSON.stringify(category)}, "gender": "Unisex", "colour": "Black", ` +
    `"description": ${JSON.stringify(mockDescription(descLen))}}`;
  const logprobs = buildMockTokens(content, MAIN_FIELD, mockLogprobFor(confPct));
  return { text: content, logprobs, completion_tokens: logprobs.length };
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function toAnswer(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { text?: unknown; logprobs?: unknown };
  const obj = parseJsonObject(r.text);
  if (!obj || typeof obj[MAIN_FIELD] !== 'string') return null;
  const conf = confPctForField(r, MAIN_FIELD);
  if (conf === null) return null;
  return {
    category: str(obj.category),
    gender: str(obj.gender),
    colour: str(obj.colour),
    conf_pct: conf,
    desc_len: typeof obj.description === 'string' ? charLength(obj.description) : 0,
  };
}

// §5 R1–R4 + G7 · S = short side of the uploaded image in pixels (the web reads it from the real file)
function rules(answer: Record<string, unknown> | null, item: ItemInfo): Status {
  if (!answer) return 'INVALID'; // callers map a null answer to ERROR before calling (statusFor)
  const conf = typeof answer.conf_pct === 'number' ? Math.trunc(answer.conf_pct) : 0;
  const L = typeof answer.desc_len === 'number' ? Math.trunc(answer.desc_len) : 0;
  const hits: Status[] = [];
  if (conf >= 80) hits.push('OK'); // R1
  if (conf >= 50 && conf <= 79) hits.push('WARN'); // R1
  if (conf < 50) hits.push('ALERT'); // R1
  if (L < 20 || L > 200) hits.push('WARN'); // R2
  if (answer.category === 'Personal Care') hits.push('WARN'); // R3
  // R4: S < 50. An image whose size could not be read cannot be judged → INVALID.
  const S = item.width && item.height ? Math.min(item.width, item.height) : null;
  if (S === null || S < 50) hits.push('INVALID');
  return worstStatus(...hits);
}

const IMG = { width: 60, height: 80 }; // §5: test images are 60 × 80 except the R4 rows
const row = (
  rule: string,
  input: string,
  expect: Status,
  note: string,
  image: { width: number; height: number } = IMG,
): BoundaryCase => ({ rule, input, expect, note, image: { ...image } });

// §5 edge table (every row: below · at · above), R3 examples, G7 examples, §9 TC-MOCK-1.
// R4 / G7 rows carry a size suffix (allowed by the mock format) so the three images have different names.
const BOUNDARY: BoundaryCase[] = [
  row('R1', 'kA_f79_d100.png', 'WARN', 'R1 conf_pct = 80 · below'),
  row('R1', 'kA_f80_d100.png', 'OK', 'R1 conf_pct = 80 · at'),
  row('R1', 'kA_f81_d100.png', 'OK', 'R1 conf_pct = 80 · above'),
  row('R1', 'kA_f49_d100.png', 'ALERT', 'R1 conf_pct = 50 · below'),
  row('R1', 'kA_f50_d100.png', 'WARN', 'R1 conf_pct = 50 · at'),
  row('R1', 'kA_f51_d100.png', 'WARN', 'R1 conf_pct = 50 · above'),
  row('R2', 'kA_f90_d19.png', 'WARN', 'R2 L = 20 · below'),
  row('R2', 'kA_f90_d20.png', 'OK', 'R2 L = 20 · at'),
  row('R2', 'kA_f90_d21.png', 'OK', 'R2 L = 20 · above'),
  row('R2', 'kA_f90_d199.png', 'OK', 'R2 L = 200 · below'),
  row('R2', 'kA_f90_d200.png', 'OK', 'R2 L = 200 · at'),
  row('R2', 'kA_f90_d201.png', 'WARN', 'R2 L = 200 · above'),
  row('R3', 'kP_f90_d100.png', 'WARN', 'R3 no edge · Personal Care'),
  row('R3', 'kC_f90_d100.png', 'OK', 'R3 no edge · Accessories'),
  row('R3', 'kF_f90_d100.png', 'OK', 'R3 no edge · Footwear'),
  row('R4', 'kA_f90_d100_49x80.png', 'INVALID', 'R4 S = 50 · below (49 × 80)', { width: 49, height: 80 }),
  row('R4', 'kA_f90_d100_50x80.png', 'OK', 'R4 S = 50 · at (50 × 80)', { width: 50, height: 80 }),
  row('R4', 'kA_f90_d100_51x80.png', 'OK', 'R4 S = 50 · above (51 × 80)', { width: 51, height: 80 }),
  row('G7', 'kP_f40_d100.png', 'ALERT', 'G7 example R1 + R3 · TC-PRI-1'),
  row('G7', 'kA_f40_d100_49x80.png', 'INVALID', 'G7 example at 49 × 80 · TC-PRI-2', { width: 49, height: 80 }),
  row('MOCK', 'shirt.png', 'OK', 'TC-MOCK-1 · default kA_f90_d100 (60 × 80)'),
];

const SYSTEM_PROMPT = [
  'You describe one product photo from a fashion shop.',
  'Answer with exactly one JSON object and nothing else, fields in this order:',
  '{"category": "...", "gender": "...", "colour": "...", "description": "..."}',
  'category: one of Apparel, Accessories, Footwear, Personal Care, Free Items, Sporting Goods, Home.',
  'gender: one of Men, Women, Boys, Girls, Unisex.',
  'colour: the main colour name (e.g. Black, White, Navy Blue, Blue, Red, Pink, Grey, Brown, Green).',
  'description: one English sentence describing the product.',
  // The real run replaces these lists with the values from labels.json (built from the own training rows).
].join('\n');

export const p04: Problem = {
  id: '04',
  name: 'ShopSnap',
  track: 'B',
  itemKind: 'image',
  redBelowTenths: 750, // G10: ok_rate < 75.0
  mainField: MAIN_FIELD,
  maxTokens: 160,
  systemPrompt: SYSTEM_PROMPT,
  userPrompt: 'Describe this product as the JSON object.',
  modelName: 'trained',
  mockRaw: (itemName) => mockRaw(itemName),
  toAnswer,
  rules: (answer, item) => rules(answer, item),
  boundaryCases: BOUNDARY,
};

export default p04;
