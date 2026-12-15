// โจทย์ 7 · SiteGate — track A, image (ref/problems/07_sitegate.md §4–§5).

import { baseName, countBoxesAnswer, worstStatus } from '../lib/rules';
import type { BoundaryCase, DetectBox, Problem, Status, TrackARaw } from './types';

const COUNT_MAP: Record<string, string> = {
  P: 'Person',
  NH: 'NO-Hardhat',
  NM: 'NO-Mask',
  NV: 'NO-Safety Vest',
};

// the 10 classes of construction-site-safety v28 data.yaml (the problem uses the 4 above, by name)
const CLASSES = [
  'Hardhat',
  'Mask',
  'NO-Hardhat',
  'NO-Mask',
  'NO-Safety Vest',
  'Person',
  'Safety Cone',
  'Safety Vest',
  'machinery',
  'vehicle',
];

// §4 mock: p<P>_nh<NH>_nm<NM>_nv<NV>, suffix allowed (p6_nh0_nm1_nv3_a.jpg); anything else = p3_nh0_nm0_nv0
const MOCK_RE = /^p(\d+)_nh(\d+)_nm(\d+)_nv(\d+)(?:_.*)?$/;
const MOCK_DEFAULT = { P: 3, NH: 0, NM: 0, NV: 0 };

export function parseMockName(name: string): { P: number; NH: number; NM: number; NV: number } {
  const m = MOCK_RE.exec(baseName(name));
  if (!m) return { ...MOCK_DEFAULT };
  return { P: Number(m[1]), NH: Number(m[2]), NM: Number(m[3]), NV: Number(m[4]) };
}

const CONF_THRESHOLD = 0.25;
const IMGSZ = 640;

function box(cls: string, conf: number, k: number): DetectBox {
  const col = k % 10;
  const row = Math.floor(k / 10) % 10;
  const x1 = col * 64 + 2;
  const y1 = row * 64 + 2;
  return { cls, conf, xyxy: [x1, y1, x1 + 58, y1 + 58] };
}

function mockRaw(itemName: string): TrackARaw {
  const c = parseMockName(itemName);
  const boxes: DetectBox[] = [];
  let k = 0;
  for (const [key, cls] of Object.entries(COUNT_MAP)) {
    const n = c[key as keyof typeof c];
    for (let i = 0; i < n; i++) boxes.push(box(cls, 0.9, k++));
  }
  // boxes that must not be counted: other class, and counted classes below conf_threshold
  boxes.push(box('Safety Cone', 0.9, k++));
  boxes.push(box('Person', 0.15, k++));
  boxes.push(box('NO-Hardhat', 0.2499, k++));
  return { boxes, conf_threshold: CONF_THRESHOLD, imgsz: IMGSZ };
}

function int(answer: Record<string, unknown>, key: string): number {
  const v = answer[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0;
}

// §5 R1–R4 + G7
function rules(answer: Record<string, unknown> | null): Status {
  if (!answer) return 'INVALID'; // callers map a null answer to ERROR before calling (statusFor)
  const P = int(answer, 'P');
  const NH = int(answer, 'NH');
  const NM = int(answer, 'NM');
  const NV = int(answer, 'NV');
  const hits: Status[] = [];
  if (NH >= 1) hits.push('ALERT'); // R1
  if (NM === 1) hits.push('WARN'); // R2
  if (NM >= 2) hits.push('ALERT'); // R2
  if (NV >= 1 && NV * 100 <= 50 * P) hits.push('WARN'); // R3
  if (NV >= 1 && NV * 100 > 50 * P) hits.push('ALERT'); // R3
  if (P === 0 || P >= 16) hits.push('INVALID'); // R4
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
  row('R1', 'p5_nh0_nm0_nv0', 'OK', 'R1 NH = 1 · below'),
  row('R1', 'p5_nh1_nm0_nv0', 'ALERT', 'R1 NH = 1 · at'),
  row('R1', 'p5_nh2_nm0_nv0', 'ALERT', 'R1 NH = 1 · above'),
  row('R2', 'p5_nh0_nm0_nv0', 'OK', 'R2 NM = 1 · below'),
  row('R2', 'p5_nh0_nm1_nv0', 'WARN', 'R2 NM = 1 · at'),
  row('R2', 'p5_nh0_nm2_nv0', 'ALERT', 'R2 NM = 1 · above'),
  row('R2', 'p5_nh0_nm1_nv0', 'WARN', 'R2 NM = 2 · below'),
  row('R2', 'p5_nh0_nm2_nv0', 'ALERT', 'R2 NM = 2 · at'),
  row('R2', 'p5_nh0_nm3_nv0', 'ALERT', 'R2 NM = 2 · above'),
  row('R3', 'p4_nh0_nm0_nv1', 'WARN', 'R3 NV ÷ P = 50% · below (25%)'),
  row('R3', 'p4_nh0_nm0_nv2', 'WARN', 'R3 NV ÷ P = 50% · at (50%)'),
  row('R3', 'p4_nh0_nm0_nv3', 'ALERT', 'R3 NV ÷ P = 50% · above (75%)'),
  row('R4', 'p0_nh0_nm0_nv0', 'INVALID', 'R4 P = 1 · below'),
  row('R4', 'p1_nh0_nm0_nv0', 'OK', 'R4 P = 1 · at'),
  row('R4', 'p2_nh0_nm0_nv0', 'OK', 'R4 P = 1 · above'),
  row('R4', 'p15_nh0_nm0_nv0', 'OK', 'R4 P = 16 · below'),
  row('R4', 'p16_nh0_nm0_nv0', 'INVALID', 'R4 P = 16 · at'),
  row('R4', 'p17_nh0_nm0_nv0', 'INVALID', 'R4 P = 16 · above'),
  row('G7', 'p16_nh1_nm0_nv0', 'INVALID', 'G7 example · TC-PRI-1'),
  row('G7', 'p5_nh0_nm1_nv3', 'ALERT', 'G7 example'),
  { rule: 'MOCK', input: 'gate.jpg', expect: 'OK', note: 'TC-MOCK-1 · default p3_nh0_nm0_nv0' },
];

export const p07: Problem = {
  id: '07',
  name: 'SiteGate',
  track: 'A',
  itemKind: 'image',
  redBelowTenths: 900, // G10: ok_rate < 90.0
  classes: CLASSES,
  countMap: COUNT_MAP,
  mockRaw: (itemName) => mockRaw(itemName),
  toAnswer: (raw) => countBoxesAnswer(raw, COUNT_MAP),
  rules: (answer) => rules(answer),
  boundaryCases: BOUNDARY,
};

export default p07;
