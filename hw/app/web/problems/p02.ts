// โจทย์ 2 · VoiceOfCustomer — track B, text (ref/problems/02_voice_of_customer.md §4–§5).

import { charLength, parseJsonObject, worstStatus } from '../lib/rules';
import { buildMockTokens, confPctForField, mockLogprobFor } from '../lib/rules/logprobs';
import type { BoundaryCase, Problem, Status, TrackBRaw } from './types';

const LABELS = ['pos', 'neu', 'neg', 'q'];
const MAIN_FIELD = 'label';

// §4 mock: "[[<label>:<conf_pct>]] text"; no prefix = neu 90. The prefix and the one space after it do not count
// in L nor in the 500-character cap.
const PREFIX_RE = /^\[\[([^\[\]:]*):(\d+)\]\](?: |$)/;
const MOCK_DEFAULT = { label: 'neu', confPct: 90 };

export function parseMockText(text: string): { label: string; confPct: number; body: string } {
  const t = text.trim();
  const m = PREFIX_RE.exec(t);
  if (!m) return { ...MOCK_DEFAULT, body: t };
  return { label: m[1], confPct: Math.min(100, Number(m[2])), body: t.slice(m[0].length) };
}

/** L = characters of the text after trim, without the mock prefix */
function textLength(text: string): number {
  return charLength(parseMockText(text).body);
}

function mockRaw(text: string | null): TrackBRaw {
  const { label, confPct } = parseMockText(text ?? '');
  const content = `{"${MAIN_FIELD}": ${JSON.stringify(label)}}`;
  const logprobs = buildMockTokens(content, MAIN_FIELD, mockLogprobFor(confPct));
  return { text: content, logprobs, completion_tokens: logprobs.length };
}

function toAnswer(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { text?: unknown; logprobs?: unknown };
  const obj = parseJsonObject(r.text);
  if (!obj || typeof obj[MAIN_FIELD] !== 'string') return null;
  const conf = confPctForField(r, MAIN_FIELD);
  if (conf === null) return null;
  return { label: (obj[MAIN_FIELD] as string).trim().toLowerCase(), conf_pct: conf };
}

// §5 R1–R4 + G7
function rules(answer: Record<string, unknown> | null, item: { text: string | null }): Status {
  if (!answer) return 'INVALID'; // callers map a null answer to ERROR before calling (statusFor)
  const label = typeof answer.label === 'string' ? answer.label : '';
  const conf = typeof answer.conf_pct === 'number' ? Math.trunc(answer.conf_pct) : 0;
  const L = textLength(item.text ?? '');
  const hits: Status[] = [];
  if (label === 'neg' && conf >= 80) hits.push('ALERT'); // R1
  if (label === 'neg' && conf < 80) hits.push('WARN'); // R1
  if (label === 'q') hits.push('WARN'); // R2
  if ((label === 'pos' || label === 'neu') && conf < 50) hits.push('WARN'); // R3
  if ((label === 'pos' || label === 'neu') && conf >= 50) hits.push('OK'); // R3
  if (L < 3 || !LABELS.includes(label)) hits.push('INVALID'); // R4
  return worstStatus(...hits);
}

const row = (rule: string, input: string, expect: Status, note: string): BoundaryCase => ({ rule, input, expect, note });

// §5 edge table (every row: below · at · above), R2 examples, G7 examples, §9 TC-MOCK-1
const BOUNDARY: BoundaryCase[] = [
  row('R1', '[[neg:79]] ส่งช้า', 'WARN', 'R1 conf_pct = 80 · below'),
  row('R1', '[[neg:80]] ส่งช้า', 'ALERT', 'R1 conf_pct = 80 · at'),
  row('R1', '[[neg:81]] ส่งช้า', 'ALERT', 'R1 conf_pct = 80 · above'),
  row('R2', '[[q:10]] มีสีดำไหม', 'WARN', 'R2 no edge · TC-R2-1'),
  row('R2', '[[q:99]] มีสีดำไหม', 'WARN', 'R2 no edge · TC-R2-2'),
  row('R3', '[[pos:49]] ใช้ได้', 'WARN', 'R3 conf_pct = 50 (pos) · below'),
  row('R3', '[[pos:50]] ใช้ได้', 'OK', 'R3 conf_pct = 50 (pos) · at'),
  row('R3', '[[pos:51]] ใช้ได้', 'OK', 'R3 conf_pct = 50 (pos) · above'),
  row('R3', '[[neu:49]] ใช้ได้', 'WARN', 'R3 conf_pct = 50 (neu) · below'),
  row('R3', '[[neu:50]] ใช้ได้', 'OK', 'R3 conf_pct = 50 (neu) · at'),
  row('R3', '[[neu:51]] ใช้ได้', 'OK', 'R3 conf_pct = 50 (neu) · above'),
  row('R4', 'ดี', 'INVALID', 'R4 L = 3 · below (L 2)'),
  row('R4', 'ดีๆ', 'OK', 'R4 L = 3 · at (L 3)'),
  row('R4', 'ดีนะ', 'OK', 'R4 L = 3 · above (L 4)'),
  row('R4', '[[xx:90]] ส่งช้า', 'INVALID', 'R4 label not one of 4 · TC-R4-4'),
  row('G7', '[[neg:95]] แย', 'INVALID', 'G7 example (L 2) · TC-PRI-1'),
  row('G7', '[[xx:90]] ส่งช้า', 'INVALID', 'G7 example'),
  row('MOCK', 'สินค้าถึงแล้ว', 'OK', 'TC-MOCK-1 · default neu 90'),
];

const SYSTEM_PROMPT = [
  'You classify one Thai customer message from social media.',
  'Answer with exactly one JSON object and nothing else: {"label": "<pos|neu|neg|q>"}',
  'pos = positive · neu = neutral · neg = negative / complaint · q = a question.',
].join('\n');

export const p02: Problem = {
  id: '02',
  name: 'VoiceOfCustomer',
  track: 'B',
  itemKind: 'text',
  redBelowTenths: 600, // G10: ok_rate < 60.0
  mainField: MAIN_FIELD,
  maxTokens: 16,
  systemPrompt: SYSTEM_PROMPT,
  modelName: 'trained',
  textLength,
  mockRaw: (_name, text) => mockRaw(text),
  toAnswer,
  rules: (answer, item) => rules(answer, item),
  boundaryCases: BOUNDARY,
};

export default p02;
