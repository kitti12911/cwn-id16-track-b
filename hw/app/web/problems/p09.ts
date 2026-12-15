// โจทย์ 9 · BloodCount — track A, image (ref/problems/09_bloodcount.md §4–§5).

import { baseName, countBoxesAnswer, worstStatus } from '../lib/rules';
import type { BoundaryCase, DetectBox, Problem, Status, TrackARaw } from './types';

// §2: answer key -> class name in the raw labels (match by NAME, not by class number)
const COUNT_MAP: Record<string, string> = {
  rbc: 'RBC',
  wbc: 'WBC',
  plt: 'Platelets',
};

// the 3 classes of bccd-ouzjz v2 data.yaml (§2 table: 0 Platelets · 1 RBC · 2 WBC)
const CLASSES = ['Platelets', 'RBC', 'WBC'];

// §4 mock: r<rbc>_w<wbc>_p<plt>, suffix allowed (r11_w1_p2_a.jpg); anything else = r12_w1_p1
const MOCK_RE = /^r(\d+)_w(\d+)_p(\d+)(?:_.*)?$/;
const MOCK_DEFAULT = { rbc: 12, wbc: 1, plt: 1 };

export function parseMockName(name: string): { rbc: number; wbc: number; plt: number } {
  const m = MOCK_RE.exec(baseName(name));
  if (!m) return { ...MOCK_DEFAULT };
  return { rbc: Number(m[1]), wbc: Number(m[2]), plt: Number(m[3]) };
}

const CONF_THRESHOLD = 0.25;
const IMGSZ = 640;

function box(cls: string, conf: number, k: number): DetectBox {
  const col = k % 10;
  const row = Math.floor(k / 10) % 7;
  const x1 = col * 64 + 2;
  const y1 = row * 64 + 2;
  return { cls, conf, xyxy: [x1, y1, x1 + 58, y1 + 58] }; // inside a 640 × 480 image
}

function mockRaw(itemName: string): TrackARaw {
  const c = parseMockName(itemName);
  const boxes: DetectBox[] = [];
  let k = 0;
  for (const [key, cls] of Object.entries(COUNT_MAP)) {
    const n = c[key as keyof typeof c];
    for (let i = 0; i < n; i++) boxes.push(box(cls, 0.9, k++));
  }
  // boxes that must not be counted: below conf_threshold (raw keeps every box ≥ 0.10)
  boxes.push(box('RBC', 0.15, k++));
  boxes.push(box('WBC', 0.2499, k++));
  boxes.push(box('Platelets', 0.1, k++));
  return { boxes, conf_threshold: CONF_THRESHOLD, imgsz: IMGSZ };
}

function int(answer: Record<string, unknown>, key: string): number {
  const v = answer[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0;
}

// §5 R1–R4 + G7 (T = rbc + wbc + plt)
function rules(answer: Record<string, unknown> | null): Status {
  if (!answer) return 'INVALID'; // callers map a null answer to ERROR before calling (statusFor)
  const rbc = int(answer, 'rbc');
  const wbc = int(answer, 'wbc');
  const plt = int(answer, 'plt');
  const T = rbc + wbc + plt;
  const hits: Status[] = [];
  if (wbc === 2) hits.push('WARN'); // R1
  if (wbc >= 3) hits.push('ALERT'); // R1
  if (plt >= 4) hits.push('WARN'); // R2 (at least WARN: G7 keeps a higher status)
  if (rbc >= 5 && rbc <= 7) hits.push('WARN'); // R3
  if (rbc < 5) hits.push('ALERT'); // R3
  if (T === 0 || T > 40) hits.push('INVALID'); // R4
  return worstStatus(...hits);
}

const row = (rule: string, input: string, expect: Status, note: string): BoundaryCase => ({
  rule,
  input: `${input}.jpg`,
  expect,
  note,
});

// §5 edge table (every row: below · at · above), G7 examples, §9 TC-MOCK-1
const BOUNDARY: BoundaryCase[] = [
  row('R1', 'r11_w1_p1', 'OK', 'R1 wbc = 2 · below'),
  row('R1', 'r11_w2_p1', 'WARN', 'R1 wbc = 2 · at'),
  row('R1', 'r11_w3_p1', 'ALERT', 'R1 wbc = 2 · above'),
  row('R1', 'r11_w2_p1', 'WARN', 'R1 wbc = 3 · below'),
  row('R1', 'r11_w3_p1', 'ALERT', 'R1 wbc = 3 · at'),
  row('R1', 'r11_w4_p1', 'ALERT', 'R1 wbc = 3 · above'),
  row('R2', 'r11_w1_p3', 'OK', 'R2 plt = 4 · below'),
  row('R2', 'r11_w1_p4', 'WARN', 'R2 plt = 4 · at'),
  row('R2', 'r11_w1_p5', 'WARN', 'R2 plt = 4 · above'),
  row('R3', 'r7_w1_p1', 'WARN', 'R3 rbc = 8 · below'),
  row('R3', 'r8_w1_p1', 'OK', 'R3 rbc = 8 · at'),
  row('R3', 'r9_w1_p1', 'OK', 'R3 rbc = 8 · above'),
  row('R3', 'r4_w1_p1', 'ALERT', 'R3 rbc = 5 · below'),
  row('R3', 'r5_w1_p1', 'WARN', 'R3 rbc = 5 · at'),
  row('R3', 'r6_w1_p1', 'WARN', 'R3 rbc = 5 · above'),
  row('R4', 'r37_w1_p1', 'OK', 'R4 T = 40 · below (T 39)'),
  row('R4', 'r38_w1_p1', 'OK', 'R4 T = 40 · at (T 40)'),
  row('R4', 'r39_w1_p1', 'INVALID', 'R4 T = 40 · above (T 41)'),
  row('R4', 'r0_w0_p0', 'INVALID', 'R4 T = 1 · below (T 0)'),
  row('R4', 'r0_w1_p0', 'ALERT', 'R4 T = 1 · at (T 1, R3)'),
  row('R4', 'r0_w1_p1', 'ALERT', 'R4 T = 1 · above (T 2, R3)'),
  row('G7', 'r39_w3_p0', 'INVALID', 'G7 example T 42 · TC-PRI-1'),
  row('G7', 'r6_w3_p1', 'ALERT', 'G7 example'),
  { rule: 'MOCK', input: 'slide.jpg', expect: 'OK', note: 'TC-MOCK-1 · default r12_w1_p1' },
];

export const p09: Problem = {
  id: '09',
  name: 'BloodCount',
  track: 'A',
  itemKind: 'image',
  redBelowTenths: 700, // G10: ok_rate < 70.0
  classes: CLASSES,
  countMap: COUNT_MAP,
  mockRaw: (itemName) => mockRaw(itemName),
  toAnswer: (raw) => countBoxesAnswer(raw, COUNT_MAP),
  rules: (answer) => rules(answer),
  boundaryCases: BOUNDARY,
};

export default p09;
