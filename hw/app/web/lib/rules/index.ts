// Common rules G1–G12 (ref/brief.md "กติกากลาง", SPEC section 5). Pure functions only: no DB, no env.
// Callers pass `bug` (= env.BUG_MODE) where a planted bug applies (bugs.ts). Numbers are compared as integers.

import type { Problem, Status } from '../../problems/types';
import { queueCapAccept, urgentBatchMax, urgentRunMax } from './bugs';
import { isValidImage } from './image';

export * from './bugs';
export * from './logprobs';
export { crc32, isValidJpeg, isValidPng, pngBrightCount, type BrightCount } from './image';

// ---------------------------------------------------------------------------------------------------------------
// Statuses

export type ItemStatus = 'QUEUED' | 'PROCESSING' | Status | 'ERROR';
export const FINAL_STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'] as const;
export type FinalStatus = (typeof FINAL_STATUSES)[number];
/** statuses a reviewer may set (G8) */
export const OVERRIDE_STATUSES: readonly Status[] = ['OK', 'WARN', 'ALERT', 'INVALID'];

export function isFinalStatus(s: string): s is FinalStatus {
  return (FINAL_STATUSES as readonly string[]).includes(s);
}

// ---------------------------------------------------------------------------------------------------------------
// Limits (brief "กติกากลาง")

export const BATCH_MIN = 1; // G1
export const BATCH_MAX = 30; // G1
export const URGENT_BATCH_MAX = 5; // G3 (exact; BUG_MODE → bugs.ts)
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // G2 · 5 × 1024 × 1024 accepted, +1 byte rejected
export const TEXT_MIN = 1; // G2
export const TEXT_MAX = 500; // G2
export const URGENT_RUN_MAX = 4; // G4
export const MAX_ATTEMPTS = 3; // G5
export const ATTEMPT_TIMEOUT_MS = 60_000; // G5 · more than 60 s = fail
export const QUEUE_CAP = 200; // G6
export const OVERRIDE_REASON_MIN = 10; // G8
export const CSV_COLUMNS = ['date', 'unit', 'total', 'ok', 'warn', 'alert', 'invalid', 'error', 'ok_rate'] as const; // G11
export const UNITS = ['U1', 'U2'] as const;
export type Unit = (typeof UNITS)[number];

// ---------------------------------------------------------------------------------------------------------------
// Counting characters: Unicode code points after trimming both ends (Thai vowels / tone marks count 1 each)

export function charLength(s: string): number {
  return [...s.trim()].length;
}

/** Textarea → one text per line. A single trailing newline is not an item; blank lines in between are (G2 rejects). */
export function splitTextLines(s: string): string[] {
  if (s === '') return [];
  const lines = s.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// ---------------------------------------------------------------------------------------------------------------
// Rejections

export type Rejection = { ok: false; rule: 'G1' | 'G2' | 'G3' | 'G6'; http: 400 | 429; message: string; retryAfter?: number };
export type Check = { ok: true } | Rejection;
const OK: Check = { ok: true };

function reject(rule: Rejection['rule'], message: string): Rejection {
  return { ok: false, rule, http: 400, message };
}

// G1 + G3 · batch size
export function checkBatchSize(n: number, urgent: boolean, bug = false): Check {
  if (!Number.isInteger(n) || n < BATCH_MIN) return reject('G1', `ชุดต้องมี ${BATCH_MIN}–${BATCH_MAX} รายการ (ได้ ${n})`);
  if (n > BATCH_MAX) return reject('G1', `ชุดต้องมี ${BATCH_MIN}–${BATCH_MAX} รายการ (ได้ ${n})`);
  const urgentMax = urgentBatchMax(bug);
  if (urgent && n > urgentMax) return reject('G3', `ชุดด่วนมีได้ไม่เกิน ${URGENT_BATCH_MAX} รายการ (ได้ ${n})`);
  return OK;
}

// G2 · image item
export type ImageType = 'jpeg' | 'png';
const IMAGE_EXT: Record<string, ImageType> = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png' };

export function imageTypeFromName(name: string): ImageType | null {
  const m = /\.([A-Za-z0-9]+)$/.exec(name);
  return m ? (IMAGE_EXT[m[1].toLowerCase()] ?? null) : null;
}

/** JPEG / PNG from the first bytes, else null. */
export function sniffImageType(buf: Uint8Array): ImageType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length >= 8 && png.every((b, i) => buf[i] === b)) return 'png';
  return null;
}

/** Pixel size read from the real file (PNG IHDR or JPEG SOFn), null when unreadable. Used for p04 R4 (S). */
export function imageSize(buf: Uint8Array): { width: number; height: number } | null {
  const type = sniffImageType(buf);
  const u16 = (i: number) => (buf[i] << 8) | buf[i + 1];
  const u32 = (i: number) => ((buf[i] << 24) >>> 0) + (buf[i + 1] << 16) + (buf[i + 2] << 8) + buf[i + 3];
  if (type === 'png') {
    if (buf.length < 24 || String.fromCharCode(buf[12], buf[13], buf[14], buf[15]) !== 'IHDR') return null;
    return { width: u32(16), height: u32(20) };
  }
  if (type === 'jpeg') {
    let i = 2;
    while (i + 4 <= buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = u16(i + 2);
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        if (i + 9 > buf.length) return null;
        return { width: u16(i + 7), height: u16(i + 5) };
      }
      if (marker === 0xd9 || marker === 0xda) return null;
      i += 2 + len;
    }
  }
  return null;
}

/**
 * G2 content: one whole, well-formed JPEG / PNG (lib/rules/image.ts). PNG: chunk CRCs, IHDR fields, PLTE, consecutive
 * IDAT, zlib stream that inflates to exactly the rows the IHDR promises (Adler-32 checked); JPEG: DQT, DHT, SOFn,
 * SOS fields, entropy-coded data, EOI. Bytes after IEND / EOI are allowed (zero padding up to the 5 MB edge).
 */
export function isCompleteImage(buf: Uint8Array): boolean {
  return isValidImage(buf);
}

/**
 * G2 for one image: JPG or PNG, 1 byte … 5 × 1024 × 1024 bytes.
 * When the bytes are given (the submit API always passes them) the content must be a complete JPEG / PNG
 * (isCompleteImage: a signature alone or a cut-off file is rejected), whatever the name says;
 * the extension, if any, must also be .jpg .jpeg .png (any case).
 * Without bytes only the name is checked.
 */
export function checkImageItem(file: { name: string; size: number; bytes?: Uint8Array }): Check {
  const byName = imageTypeFromName(file.name);
  const hasExt = /\.[A-Za-z0-9]+$/.test(file.name);
  const nameOk = hasExt ? byName !== null : file.bytes !== undefined;
  if (!nameOk) return reject('G2', `${file.name}: รับเฉพาะไฟล์ JPG หรือ PNG`);
  if (!(file.size > 0)) return reject('G2', `${file.name}: ไฟล์ว่าง`);
  if (file.size > MAX_IMAGE_BYTES) return reject('G2', `${file.name}: ขนาดเกิน 5 MB (${file.size} ไบต์)`);
  // content last: the full PNG decode check only runs on files within the size limit
  if (file.bytes !== undefined && !isCompleteImage(file.bytes)) return reject('G2', `${file.name}: รับเฉพาะไฟล์ JPG หรือ PNG`);
  return OK;
}

/** G2 for one text: 1–500 characters (problem.textLength when given, e.g. p02 ignores the mock prefix). */
export function checkTextItem(text: string, textLength: (t: string) => number = charLength, index?: number): Check {
  const n = textLength(text);
  const where = index === undefined ? '' : `ข้อความที่ ${index}: `;
  if (n < TEXT_MIN) return reject('G2', `${where}บรรทัดว่าง (0 ตัวอักษร)`);
  if (n > TEXT_MAX) return reject('G2', `${where}ยาว ${n} ตัวอักษร เกิน ${TEXT_MAX}`);
  return OK;
}

// G6 · normal queue cap → 429 + Retry-After
export function retryAfterSeconds(pending: number, n: number): number {
  return Math.max(60, Math.ceil((pending + n - QUEUE_CAP) / 8) * 60);
}

/** P = normal items QUEUED + PROCESSING in the whole system. Urgent batches are never counted nor rejected here. */
export function checkQueueCap(pending: number, n: number, urgent: boolean, bug = false): Check {
  if (urgent) return OK;
  if (pending + n <= queueCapAccept(bug)) return OK;
  const retryAfter = retryAfterSeconds(pending, n);
  return {
    ok: false,
    rule: 'G6',
    http: 429,
    retryAfter,
    message: `คิวงานปกติเต็ม (${pending} + ${n} > ${QUEUE_CAP}) ลองใหม่ใน ${retryAfter} วินาที`,
  };
}

/** G1 → G3 → G2 → G6 for a whole batch; the first failing rule rejects the whole batch (no row saved). */
export function validateBatch(input: {
  problem: Pick<Problem, 'itemKind' | 'textLength'>;
  urgent: boolean;
  files?: { name: string; size: number; bytes?: Uint8Array }[];
  texts?: string[];
  pendingNormal: number;
  bug?: boolean;
}): Check {
  const bug = input.bug ?? false;
  const n = input.problem.itemKind === 'image' ? (input.files ?? []).length : (input.texts ?? []).length;
  const size = checkBatchSize(n, input.urgent, bug);
  if (!size.ok) return size;
  if (input.problem.itemKind === 'image') {
    for (const f of input.files ?? []) {
      const c = checkImageItem(f);
      if (!c.ok) return c;
    }
  } else {
    const len = input.problem.textLength ?? charLength;
    const texts = input.texts ?? [];
    for (let i = 0; i < texts.length; i++) {
      const c = checkTextItem(texts[i], len, i + 1);
      if (!c.ok) return c;
    }
  }
  return checkQueueCap(input.pendingNormal, n, input.urgent, bug);
}

// ---------------------------------------------------------------------------------------------------------------
// Track A answer: count boxes per class with conf ≥ conf_threshold, compared as integers in 1/10000.
// Box conf has 4 decimals (brief) so it is rounded; the threshold is not: a box counts when
// conf4 ≥ ceil(threshold × 10000) computed on the decimal digits of the threshold (no float multiply), e.g.
// 0.57 → 5700, 0.25001 → 2501, 0.25000000001 → 2501, so 0.2500 is counted only from a threshold of exactly 0.25.

/**
 * ceil(x × 10^digits) exactly, from the shortest decimal form of x (String(x), the same digits Python's repr gives),
 * so 0.57 × 10000 is 5700 and not 5699.999…; null for a non-finite x.
 */
export function ceilScaled(x: number, digits: number): number | null {
  if (!Number.isFinite(x)) return null;
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(x));
  if (!m) return null;
  const neg = m[1] === '-';
  const frac = m[3] ?? '';
  const all = m[2] + frac;
  const exp = Number(m[4] ?? 0) - frac.length + digits; // value = all × 10^exp
  if (exp >= 0) return (neg ? -1 : 1) * Number(all + '0'.repeat(exp));
  const cut = all.length + exp;
  const whole = cut > 0 ? Number(all.slice(0, cut)) : 0;
  const rest = cut > 0 ? all.slice(cut) : all;
  const up = /[1-9]/.test(rest) ? 1 : 0;
  return neg ? -whole || 0 : whole + up;
}


export function countBoxesAnswer(raw: unknown, countMap: Record<string, string>): Record<string, number> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { boxes?: unknown; conf_threshold?: unknown };
  if (!Array.isArray(r.boxes) || typeof r.conf_threshold !== 'number' || !Number.isFinite(r.conf_threshold))
    return null;
  const thr = ceilScaled(r.conf_threshold, 4)!;
  const out: Record<string, number> = {};
  for (const key of Object.keys(countMap)) out[key] = 0;
  for (const b of r.boxes) {
    if (!b || typeof b !== 'object') return null;
    const { cls, conf } = b as { cls?: unknown; conf?: unknown };
    if (typeof cls !== 'string' || typeof conf !== 'number' || !Number.isFinite(conf)) return null;
    if (Math.round(conf * 10000) < thr) continue;
    for (const [key, name] of Object.entries(countMap)) if (name === cls) out[key]++;
  }
  return out;
}

/**
 * Track B: the model's JSON object, or null when it cannot be converted (→ answer null → ERROR, G5 path).
 * Accepts only the bare object (surrounding whitespace allowed) or that object inside one ``` / ```json fence.
 * Any other text around the object (prose, a second object, a broken fence) = cannot be converted.
 */
export function parseJsonObject(text: unknown): Record<string, unknown> | null {
  if (typeof text !== 'string') return null;
  const tryParse = (s: string): Record<string, unknown> | null => {
    try {
      const v: unknown = JSON.parse(s);
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const t = text.trim();
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i.exec(t);
  return tryParse(fence ? fence[1].trim() : t);
}

/** file name without folder and extension (mock name patterns are matched on this) */
export function baseName(name: string): string {
  const file = name.split(/[\\/]/).pop() ?? name;
  return file.replace(/\.[A-Za-z0-9]+$/, '');
}

// ---------------------------------------------------------------------------------------------------------------
// G4 · urgent first, at most 4 urgent in a row while a normal item is QUEUED, FIFO by received_at within a group

export type PickGroup = 'urgent' | 'normal';

export function nextPickGroup(
  s: { urgentQueued: number; normalQueued: number; urgentRun: number },
  bug = false,
): PickGroup | null {
  if (s.urgentQueued > 0 && (s.normalQueued === 0 || s.urgentRun < urgentRunMax(bug))) return 'urgent';
  if (s.normalQueued > 0) return 'normal';
  return null;
}

/** urgent picks in a row after this pick (kept in dispatcher_state) */
export function nextUrgentRun(urgentRun: number, picked: PickGroup): number {
  return picked === 'urgent' ? urgentRun + 1 : 0;
}

// ---------------------------------------------------------------------------------------------------------------
// G5 · at most 3 sends per item, non-200 or > 60 s = fail, 3 fails → ERROR

export function isAttemptSuccess(httpStatus: number, elapsedMs: number): boolean {
  return httpStatus === 200 && elapsedMs <= ATTEMPT_TIMEOUT_MS;
}

/** after a failed attempt (attempts = sends so far, 1–3): send again or give up with ERROR */
export function afterFailedAttempt(attempts: number): 'retry' | 'error' {
  return attempts < MAX_ATTEMPTS ? 'retry' : 'error';
}

// ---------------------------------------------------------------------------------------------------------------
// G7 · INVALID > ALERT > WARN > OK

export const STATUS_RANK: Record<Status, number> = { OK: 0, WARN: 1, ALERT: 2, INVALID: 3 };

export function worstStatus(...statuses: Status[]): Status {
  return statuses.reduce<Status>((a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a), 'OK');
}

/** final status of a processed item: answer null → ERROR (G5 path), else the problem's R1–R4 + G7 */
export function statusFor(
  problem: Pick<Problem, 'rules'>,
  answer: Record<string, unknown> | null,
  item: Parameters<Problem['rules']>[1],
  bug = false,
): FinalStatus {
  if (answer === null) return 'ERROR';
  return problem.rules(answer, item, bug);
}

// ---------------------------------------------------------------------------------------------------------------
// G8 · override: reviewer only, reason ≥ 10 characters after trim, keep original status / who / when

export type Role = 'submitter' | 'reviewer' | 'admin';

export function checkOverride(input: { role: Role; reason: string; status: string; currentStatus?: string }):
  | { ok: true }
  | { ok: false; http: 400 | 403 | 409; message: string } {
  if (input.role !== 'reviewer') return { ok: false, http: 403, message: 'แก้ผลได้เฉพาะผู้ตรวจทาน' };
  if (!(OVERRIDE_STATUSES as readonly string[]).includes(input.status))
    return { ok: false, http: 400, message: `สถานะ ${input.status} ใช้ไม่ได้` };
  if (input.currentStatus !== undefined && !isFinalStatus(input.currentStatus))
    return { ok: false, http: 409, message: 'รายการยังไม่ได้สถานะสุดท้าย' };
  const n = charLength(input.reason ?? '');
  if (n < OVERRIDE_REASON_MIN)
    return { ok: false, http: 400, message: `เหตุผลต้องยาวอย่างน้อย ${OVERRIDE_REASON_MIN} ตัวอักษร (ได้ ${n})` };
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------
// G9 · ok_rate = OK ÷ (OK + WARN + ALERT) × 100, half-up to 1 decimal, NA when the divisor is 0

/** ok_rate in tenths of a percent (900 = 90.0), exact integer half-up; null = NA */
export function okRateTenths(ok: number, warn: number, alert: number): number | null {
  const den = ok + warn + alert;
  if (den <= 0) return null;
  return Math.floor((2000 * ok + den) / (2 * den));
}

export function formatTenths(tenths: number | null): string {
  if (tenths === null) return 'NA';
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

export function okRateText(ok: number, warn: number, alert: number): string {
  return formatTenths(okRateTenths(ok, warn, alert));
}

// G10 · red when ok_rate < threshold, compared as integers (ok_rate × 10 < redBelowTenths); NA is never red
export function isRed(tenths: number | null, redBelowTenths: number): boolean {
  return tenths !== null && tenths < redBelowTenths;
}

/** smallest (ok, others) with ok ÷ (ok + others) rounding half-up to exactly `tenths` — builds V13-style data */
export function countsForRate(tenths: number, maxDen = 1000): { ok: number; others: number } | null {
  for (let den = 1; den <= maxDen; den++)
    for (let ok = 0; ok <= den; ok++) if (okRateTenths(ok, den - ok, 0) === tenths) return { ok, others: den - ok };
  return null;
}

export interface ReportRow {
  date: string; // YYYY-MM-DD, Asia/Bangkok day of submit
  unit: string;
  total: number; // items with a final status
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
  okRateTenths: number | null;
  okRate: string; // '90.0' | 'NA'
  red: boolean;
}

/** one report row from the statuses after override (G9); QUEUED / PROCESSING are not counted */
export function buildReportRow(date: string, unit: string, statuses: string[], redBelowTenths: number): ReportRow {
  const c = { ok: 0, warn: 0, alert: 0, invalid: 0, error: 0 };
  for (const s of statuses) {
    if (s === 'OK') c.ok++;
    else if (s === 'WARN') c.warn++;
    else if (s === 'ALERT') c.alert++;
    else if (s === 'INVALID') c.invalid++;
    else if (s === 'ERROR') c.error++;
  }
  const t = okRateTenths(c.ok, c.warn, c.alert);
  return {
    date,
    unit,
    total: c.ok + c.warn + c.alert + c.invalid + c.error,
    ...c,
    okRateTenths: t,
    okRate: formatTenths(t),
    red: isRed(t, redBelowTenths),
  };
}

// G11 · CSV date,unit,total,ok,warn,alert,invalid,error,ok_rate
function csvField(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function reportCsv(rows: ReportRow[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of rows)
    lines.push(
      [r.date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.okRate].map(csvField).join(','),
    );
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------------------------
// G12 · permissions

export type Action = 'submit' | 'results' | 'override' | 'report' | 'telemetry';

const ALLOWED: Record<Role, readonly Action[]> = {
  submitter: ['submit', 'results'],
  reviewer: ['results', 'override', 'report'],
  admin: ['telemetry'],
};

export function can(role: Role | null | undefined, action: Action): boolean {
  return !!role && ALLOWED[role].includes(action);
}

/** units whose items this user may see: submitter → own unit, reviewer → all, admin → none */
export function visibleUnits(user: { role: Role; unit?: string | null }): string[] {
  if (user.role === 'reviewer') return [...UNITS];
  if (user.role === 'submitter' && user.unit) return [user.unit];
  return [];
}

// ---------------------------------------------------------------------------------------------------------------
// Batch detail page (p06 §4 batch-summary): count per status + the top items by the adapter's score

export interface BatchEntry {
  id: number;
  item: string;
  status: string; // status after override
  seq: number | null;
  answer: unknown;
  raw: unknown;
}

export interface BatchTopRow {
  rank: number;
  id: number;
  item: string;
  seq: number | null;
  score: number;
  text: string;
}

export const BATCH_COUNT_KEYS = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR', 'PENDING'] as const;

/** items per status (after override); QUEUED + PROCESSING are counted as PENDING */
export function batchCounts(items: Pick<BatchEntry, 'status'>[]): Record<(typeof BATCH_COUNT_KEYS)[number], number> {
  const out = { OK: 0, WARN: 0, ALERT: 0, INVALID: 0, ERROR: 0, PENDING: 0 };
  for (const it of items) {
    if (it.status in out && it.status !== 'PENDING') out[it.status as keyof typeof out]++;
    else out.PENDING++;
  }
  return out;
}

/**
 * The top `n` items by score, highest first; equal scores by data-seq ascending (the order the dispatcher picked
 * them), then by id. Items without a score (no answer: ERROR or not processed yet) are not ranked.
 */
export function batchTopRows(
  items: BatchEntry[],
  top: { n: number; score(answer: Record<string, unknown> | null): number | null; text(raw: unknown): string | null },
): BatchTopRow[] {
  const scored = items
    .map((it) => {
      const a = it.answer && typeof it.answer === 'object' ? (it.answer as Record<string, unknown>) : null;
      return { it, score: a ? top.score(a) : null };
    })
    .filter((x): x is { it: BatchEntry; score: number } => x.score !== null);
  const seqKey = (s: number | null) => (s === null ? Number.MAX_SAFE_INTEGER : s);
  scored.sort((a, b) => b.score - a.score || seqKey(a.it.seq) - seqKey(b.it.seq) || a.it.id - b.it.id);
  return scored.slice(0, top.n).map((x, i) => ({
    rank: i + 1,
    id: x.it.id,
    item: x.it.item,
    seq: x.it.seq,
    score: x.score,
    text: top.text(x.it.raw) ?? '',
  }));
}
