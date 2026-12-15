// Data access shared by the API routes and the pages (server components may import from '@/app/api/_lib/data').
// Every function takes the Session and applies G12 itself, so a page and its API can never disagree.

import type { PoolClient } from 'pg';
import { query, withTransaction } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { bangkokToday, isDateString } from '@/lib/time';
import type { Session } from '@/lib/auth';
import { getProblem } from '@/problems';
import {
  batchCounts,
  batchTopRows,
  buildReportRow,
  can,
  checkOverride,
  checkQueueCap,
  reportCsv,
  sniffImageType,
  splitTextLines,
  UNITS,
  validateBatch,
  visibleUnits,
  type BatchTopRow,
  type ReportRow,
} from '@/lib/rules';

// ---------------------------------------------------------------------------------------------------------------
// Submit (G1 · G2 · G3 · G6): the whole batch in one transaction as QUEUED, or no row at all

export interface SubmitFile {
  name: string;
  bytes: Uint8Array;
}

export type SubmitResult =
  | { ok: true; batchId: number; count: number; urgent: boolean; items: { id: number; item: string }[] }
  | { ok: false; http: 400 | 401 | 403 | 429; rule?: string; error: string; retryAfter?: number };

// One lock for every submit: P (normal QUEUED + PROCESSING) is read and the rows inserted under it, so two batches
// sent at the same time can never both pass G6. The dispatcher only lowers P, so it does not need this lock.
const SUBMIT_LOCK = 3430_006;

export async function submitBatch(
  session: Session,
  input: { urgent: boolean; files?: SubmitFile[]; texts?: string[]; text?: string },
): Promise<SubmitResult> {
  if (!can(session.role, 'submit')) return { ok: false, http: 403, error: 'ไม่มีสิทธิ์ส่งงาน' };
  const unit = session.unit;
  if (!unit || !(UNITS as readonly string[]).includes(unit))
    return { ok: false, http: 403, error: 'บัญชีนี้ไม่มีหน่วยงาน' };

  const env = getEnv();
  const problem = getProblem(env.PROBLEM);
  const bug = env.BUG_MODE;
  const urgent = input.urgent;
  const files = problem.itemKind === 'image' ? (input.files ?? []) : [];
  const texts =
    problem.itemKind === 'text' ? [...(input.texts ?? []), ...(input.text !== undefined ? splitTextLines(input.text) : [])] : [];
  const n = problem.itemKind === 'image' ? files.length : texts.length;

  // G1 → G3 → G2 first (no lock needed; the image check can be slow). G6 cannot fail here with P = 0 and n ≤ 30.
  const pre = validateBatch({
    problem,
    urgent,
    files: files.map((f) => ({ name: f.name, size: f.bytes.length, bytes: f.bytes })),
    texts,
    pendingNormal: 0,
    bug,
  });
  if (!pre.ok) return { ok: false, http: pre.http, rule: pre.rule, error: pre.message, retryAfter: pre.retryAfter };

  type Out = SubmitResult;
  const NO_ROWS = new Error('rejected');
  const box: { rejection: Out | null } = { rejection: null };
  try {
    return await withTransaction<Out>(async (c: PoolClient) => {
      await c.query('SELECT pg_advisory_xact_lock($1)', [SUBMIT_LOCK]);
      if (!urgent) {
        const { rows } = await c.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM items WHERE NOT urgent AND status IN ('QUEUED', 'PROCESSING')`,
        );
        const cap = checkQueueCap(rows[0]?.n ?? 0, n, urgent, bug);
        if (!cap.ok) {
          box.rejection = { ok: false, http: cap.http, rule: cap.rule, error: cap.message, retryAfter: cap.retryAfter };
          throw NO_ROWS; // ROLLBACK: nothing of this batch is saved
        }
      }
      const b = await c.query<{ id: string }>(
        'INSERT INTO batches (user_id, unit, urgent, size) VALUES ($1, $2, $3, $4) RETURNING id',
        [session.uid, unit, urgent, n],
      );
      const batchId = Number(b.rows[0].id);
      const items: { id: number; item: string }[] = [];
      for (let i = 0; i < n; i++) {
        let r;
        if (problem.itemKind === 'image') {
          const f = files[i];
          const mime = sniffImageType(f.bytes) === 'png' ? 'image/png' : 'image/jpeg';
          r = await c.query<{ id: string }>(
            `INSERT INTO items (batch_id, user_id, unit, urgent, kind, item_name, file_name, file_mime, file_size, file_bytes)
             VALUES ($1, $2, $3, $4, 'image', $5, $5, $6, $7, $8) RETURNING id`,
            [batchId, session.uid, unit, urgent, f.name, mime, f.bytes.length, Buffer.from(f.bytes)],
          );
          items.push({ id: Number(r.rows[0].id), item: f.name });
        } else {
          const name = String(i + 1); // data-item = position of the text in the batch, from 1
          r = await c.query<{ id: string }>(
            `INSERT INTO items (batch_id, user_id, unit, urgent, kind, item_name, text)
             VALUES ($1, $2, $3, $4, 'text', $5, $6) RETURNING id`,
            [batchId, session.uid, unit, urgent, name, texts[i]],
          );
          items.push({ id: Number(r.rows[0].id), item: name });
        }
      }
      return { ok: true, batchId, count: n, urgent, items };
    });
  } catch (err) {
    if (err === NO_ROWS && box.rejection) return box.rejection;
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Results (G12: submitter → own unit, reviewer → all units, admin → nothing)

export interface ResultRow {
  id: number;
  batchId: number;
  item: string; // data-item
  unit: string;
  urgent: boolean;
  status: string; // status after override
  originalStatus: string | null; // machine status (null while QUEUED / PROCESSING)
  seq: number | null;
  attempts: number;
  upstream: string | null;
  requestId: string | null;
  username: string;
  kind: 'image' | 'text';
  text: string | null;
  answer: unknown;
  lastError: string | null;
  receivedAt: string;
  finishedAt: string | null;
  overriddenAt: string | null;
  override: { by: string; reason: string; from: string; to: string; at: string } | null;
  canOverride: boolean;
}

/** every visible item, newest first, no paging (brief: ≥ 300 rows on one page). Never selects file_bytes. */
export async function listResults(session: Session, opts: { unit?: string } = {}): Promise<ResultRow[]> {
  if (!can(session.role, 'results')) return [];
  let units = visibleUnits(session);
  if (opts.unit) units = units.filter((u) => u === opts.unit);
  if (units.length === 0) return [];
  const { rows } = await query(
    `SELECT i.id, i.batch_id, i.item_name, i.unit, i.urgent, i.status, i.original_status, i.seq, i.attempts,
            i.upstream, i.request_id, u.username, i.kind, i.text, i.answer, i.last_error,
            i.received_at, i.finished_at, i.overridden_at,
            o.by_username AS o_by, o.reason AS o_reason, o.from_status AS o_from, o.to_status AS o_to, o.created_at AS o_at
       FROM items i
       JOIN users u ON u.id = i.user_id
       LEFT JOIN LATERAL (SELECT * FROM overrides WHERE item_id = i.id ORDER BY id DESC LIMIT 1) o ON true
      WHERE i.unit = ANY($1::text[])
      ORDER BY i.received_at DESC, i.id DESC`,
    [units],
  );
  const mayOverride = can(session.role, 'override');
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  return rows.map((r) => ({
    id: Number(r.id),
    batchId: Number(r.batch_id),
    item: r.item_name,
    unit: r.unit,
    urgent: r.urgent,
    status: r.status,
    originalStatus: r.original_status,
    seq: r.seq === null ? null : Number(r.seq),
    attempts: r.attempts,
    upstream: r.upstream,
    requestId: r.request_id,
    username: r.username,
    kind: r.kind,
    text: r.text,
    answer: r.answer,
    lastError: r.last_error,
    receivedAt: r.received_at.toISOString(),
    finishedAt: iso(r.finished_at),
    overriddenAt: iso(r.overridden_at),
    override: r.o_by ? { by: r.o_by, reason: r.o_reason, from: r.o_from, to: r.o_to, at: r.o_at.toISOString() } : null,
    canOverride: mayOverride && r.status !== 'QUEUED' && r.status !== 'PROCESSING',
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// Batch detail (/batch/<id>): count per status after override + the adapter's top rows (p06: top 3 by p_pct, ties
// by data-seq). Same visibility as /results (G12): submitter own unit, reviewer all, admin nothing.

export interface BatchView {
  id: number;
  unit: string;
  urgent: boolean;
  size: number;
  receivedAt: string;
  counts: ReturnType<typeof batchCounts>;
  items: { id: number; item: string; status: string; seq: number | null; answer: unknown }[];
  top: { label: string; scoreLabel: string; textLabel: string; rows: BatchTopRow[] } | null;
}

export async function getBatch(session: Session, batchId: number): Promise<BatchView | null> {
  if (!can(session.role, 'results') || !Number.isSafeInteger(batchId) || batchId <= 0) return null;
  const units = visibleUnits(session);
  const b = await query<{ id: string; unit: string; urgent: boolean; size: number; received_at: Date }>(
    'SELECT id, unit, urgent, size, received_at FROM batches WHERE id = $1 AND unit = ANY($2::text[])',
    [batchId, units],
  );
  if (!b.rows[0]) return null;
  const { rows } = await query(
    `SELECT id, item_name, status, seq, answer, raw FROM items WHERE batch_id = $1 ORDER BY id`,
    [batchId],
  );
  const items = rows.map((r) => ({
    id: Number(r.id),
    item: r.item_name as string,
    status: r.status as string,
    seq: r.seq === null ? null : Number(r.seq),
    answer: r.answer as unknown,
    raw: r.raw as unknown,
  }));
  const problem = getProblem(getEnv().PROBLEM);
  const t = problem.batchTop;
  return {
    id: Number(b.rows[0].id),
    unit: b.rows[0].unit,
    urgent: b.rows[0].urgent,
    size: b.rows[0].size,
    receivedAt: b.rows[0].received_at.toISOString(),
    counts: batchCounts(items),
    items: items.map(({ raw: _raw, ...rest }) => rest),
    top: t
      ? { label: `top ${t.n}`, scoreLabel: t.scoreLabel, textLabel: t.textLabel, rows: batchTopRows(items, t) }
      : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Override (G8): reviewer only, reason ≥ 10 code points after trim, keep original status / who / when

export type OverrideResult =
  | { ok: true; id: number; status: string; originalStatus: string | null; previousStatus: string }
  | { ok: false; http: 400 | 403 | 404 | 409; error: string };

export async function overrideItem(
  session: Session,
  input: { itemId: unknown; status: unknown; reason: unknown },
): Promise<OverrideResult> {
  const status = typeof input.status === 'string' ? input.status.trim().toUpperCase() : '';
  const reason = typeof input.reason === 'string' ? input.reason : '';
  const pre = checkOverride({ role: session.role, reason, status });
  if (!pre.ok) return { ok: false, http: pre.http, error: pre.message };
  const id = Number(input.itemId);
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, http: 400, error: 'ไม่พบรายการ' };

  return withTransaction<OverrideResult>(async (c) => {
    const { rows } = await c.query<{ status: string; original_status: string | null }>(
      'SELECT status, original_status FROM items WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!rows[0]) return { ok: false, http: 404, error: 'ไม่พบรายการ' };
    const current = rows[0].status;
    const check = checkOverride({ role: session.role, reason, status, currentStatus: current });
    if (!check.ok) return { ok: false, http: check.http, error: check.message };
    await c.query(
      `INSERT INTO overrides (item_id, from_status, to_status, reason, by_user_id, by_username)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, current, status, reason.trim(), session.uid, session.username],
    );
    // original_status was set at finalize; COALESCE only guards a row finalized without it
    const u = await c.query<{ original_status: string | null }>(
      `UPDATE items SET status = $2, original_status = COALESCE(original_status, $3), overridden_at = clock_timestamp()
        WHERE id = $1 RETURNING original_status`,
      [id, status, current],
    );
    return { ok: true, id, status, originalStatus: u.rows[0].original_status, previousStatus: current };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Report (G9 · G10 · G11): per unit for an Asia/Bangkok day, statuses after override

export interface Report {
  date: string;
  problem: string;
  redBelowTenths: number;
  rows: (ReportRow & { alertFlag: 'red' | 'none' })[]; // alertFlag = data-alert (alert = the ALERT count)
}

export function reportDate(v: string | null | undefined): string | null {
  if (v === null || v === undefined || v === '') return bangkokToday();
  return isDateString(v) ? v : null;
}

export async function getReport(date: string): Promise<Report> {
  const problem = getProblem(getEnv().PROBLEM);
  const { rows } = await query<{ unit: string; status: string; n: number }>(
    `SELECT unit, status, count(*)::int AS n FROM items
      WHERE report_date = $1::date AND status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')
      GROUP BY unit, status`,
    [date],
  );
  const out = UNITS.map((unit) => {
    const statuses: string[] = [];
    for (const r of rows) if (r.unit === unit) for (let i = 0; i < r.n; i++) statuses.push(r.status);
    const row = buildReportRow(date, unit, statuses, problem.redBelowTenths);
    return { ...row, alertFlag: row.red ? ('red' as const) : ('none' as const) };
  });
  return { date, problem: problem.id, redBelowTenths: problem.redBelowTenths, rows: out };
}

export function reportToCsv(r: Report): string {
  return reportCsv(r.rows);
}
