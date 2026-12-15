// Outbox Dispatcher (SPEC section 5, brief G4 · G5). Runs inside the web process, started by lib/startup.ts.
//
// DISPATCH_CONCURRENCY loops. Each loop: pick → send (up to 3 attempts, same loop) → store the final status.
// A pick is ONE short transaction:
//   1. SELECT … FROM dispatcher_state WHERE id = 1 FOR UPDATE   → picks are serialized; paused = no pick
//   2. count QUEUED urgent / normal, G4 group = nextPickGroup({urgentQueued, normalQueued, urgentRun}, BUG_MODE)
//      (urgent first; at most 4 urgent in a row while a normal item is QUEUED; BUG_MODE=1 allows 5)
//   3. oldest QUEUED item of that group (received_at, id) FOR UPDATE SKIP LOCKED
//   4. status = PROCESSING, seq = nextval('item_seq') only when seq IS NULL (first pick), save urgent_streak
// urgent_streak = urgent picks in a row (rules.nextUrgentRun): every urgent pick adds 1, only a normal pick sets it to 0.
// It is kept even when no normal is QUEUED, so 4 urgent picks and then a newly queued normal → the next pick is normal.
//
// V9 walk-through (paused; 10 normal + 5 urgent + 5 urgent submitted; resume): picks are U1-U4 (streak 4) → N1 →
// U5,U6',U7',U8' (5 + first 3 of the 2nd batch) → N2 → U9',U10' → N3 … N10. seq order = pick order (nextval inside
// the locked transaction), no run of more than 4 urgent while normals wait, and every urgent seq < seq of normal #3.
//
// G5: an attempt fails on non-200 or > 60 s (ai-client aborts at 60 s). attempts is written before each send (0–3).
// 3 fails → ERROR. On success: raw, request_id, upstream, answer = problem.toAnswer(raw),
// status = problem.rules(...) (null answer → ERROR). original_status = machine status.

import type { PoolClient } from 'pg';
import { getPool, query, withTransaction } from '../db';
import { getEnv } from '../env';
import { getProblem, type Problem } from '../../problems';
import {
  afterFailedAttempt,
  imageSize,
  isAttemptSuccess,
  MAX_ATTEMPTS,
  nextPickGroup,
  nextUrgentRun,
  statusFor,
} from '../rules';
import { brightCount } from '../pixels';
import { callAi, type AiItem } from './ai-client';
import { recordAttempt } from './telemetry';

export { getTelemetry, getUpstreams, pendingNormal, recordAttempt, resetTelemetry } from './telemetry';
export type { UpstreamRow } from './telemetry';

const IDLE_MS = 200; // poll interval when nothing to pick
const RETRY_GAP_MS = 100; // pause between G5 attempts
const DB_ERROR_MS = 1000;

interface DispatcherState {
  started: boolean;
  /** bumped by a reset: results of items picked in an older epoch are dropped (Picked.epoch is read under the pick lock) */
  epoch: number;
  paused: boolean; // cached copy of dispatcher_state.paused (the DB row is the truth)
  inFlight: number;
  picks: number;
  wakers: Set<() => void>;
}

const g = globalThis as unknown as { __hwDispatcher?: DispatcherState };
function st(): DispatcherState {
  if (!g.__hwDispatcher)
    g.__hwDispatcher = { started: false, epoch: 0, paused: false, inFlight: 0, picks: 0, wakers: new Set() };
  return g.__hwDispatcher;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const s = st();
    const done = () => {
      clearTimeout(t);
      s.wakers.delete(done);
      resolve();
    };
    const t = setTimeout(done, ms);
    s.wakers.add(done);
  });
}

/** wake idle loops now (call after a submit or a resume; optional, loops poll every 200 ms anyway) */
export function kick(): void {
  for (const w of [...st().wakers]) w();
}

// ---------------------------------------------------------------------------------------------------------------
// Pick (G4)

export interface Picked {
  id: number;
  /** received_at as text: with id it identifies the row even if ids restart after a reset */
  key: string;
  urgent: boolean;
  seq: number;
  attempts: number;
  group: 'urgent' | 'normal';
  /** dispatcher epoch at pick time, read while dispatcher_state is locked (resetAll bumps it under the same lock) */
  epoch: number;
}

/** one pick transaction; null when paused or nothing is QUEUED */
export async function pickNext(bug = getEnv().BUG_MODE): Promise<Picked | null> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const state = await client.query<{ urgent_streak: number; paused: boolean }>(
      'SELECT urgent_streak, paused FROM dispatcher_state WHERE id = 1 FOR UPDATE',
    );
    const row = state.rows[0];
    st().paused = row?.paused ?? false;
    if (!row || row.paused) {
      await client.query('COMMIT');
      return null;
    }
    const counts = await client.query<{ uq: number; nq: number }>(
      `SELECT count(*) FILTER (WHERE urgent)::int AS uq, count(*) FILTER (WHERE NOT urgent)::int AS nq
         FROM items WHERE status = 'QUEUED'`,
    );
    const { uq, nq } = counts.rows[0];
    const group = nextPickGroup({ urgentQueued: uq, normalQueued: nq, urgentRun: row.urgent_streak }, bug);
    if (!group) {
      await client.query('COMMIT');
      return null;
    }
    const item = await client.query<{ id: string }>(
      `SELECT id FROM items WHERE status = 'QUEUED' AND urgent = $1
        ORDER BY received_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [group === 'urgent'],
    );
    if (item.rows.length === 0) {
      // the only candidates are locked by another transaction: try again on the next round, streak unchanged
      await client.query('COMMIT');
      return null;
    }
    const upd = await client.query<{ id: string; key: string; urgent: boolean; seq: string; attempts: number }>(
      `UPDATE items
          SET status = 'PROCESSING',
              seq = CASE WHEN seq IS NULL THEN nextval('item_seq') ELSE seq END,
              started_at = COALESCE(started_at, clock_timestamp())
        WHERE id = $1
        RETURNING id, received_at::text AS key, urgent, seq, attempts`,
      [item.rows[0].id],
    );
    const streak = nextUrgentRun(row.urgent_streak, group);
    await client.query('UPDATE dispatcher_state SET urgent_streak = $1, updated_at = now() WHERE id = 1', [streak]);
    const epoch = st().epoch; // still under the dispatcher_state lock: a reset cannot be half done here
    await client.query('COMMIT');
    const r = upd.rows[0];
    st().picks++;
    return { id: Number(r.id), key: r.key, urgent: r.urgent, seq: Number(r.seq), attempts: r.attempts, group, epoch };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Process (G5)

interface ItemRow {
  kind: 'image' | 'text';
  item_name: string;
  text: string | null;
  file_name: string | null;
  file_mime: string | null;
  file_bytes: Buffer | null;
}

const MATCH = 'id = $1 AND received_at::text = $2';

async function finish(p: Picked, fields: Record<string, unknown>, client?: PoolClient): Promise<void> {
  const cols = Object.keys(fields);
  const sets = cols.map((c, i) => `${c} = $${i + 3}`);
  const text = `UPDATE items SET ${sets.join(', ')}, finished_at = clock_timestamp() WHERE ${MATCH} AND status = 'PROCESSING'`;
  const params = [p.id, p.key, ...cols.map((c) => fields[c])];
  await (client ? client.query(text, params) : query(text, params));
}

/**
 * Run fn (telemetry + item result of one attempt) in ONE transaction that holds the item row lock, and only if no
 * reset happened. hw_reset() TRUNCATEs items, which waits for this row lock, so either
 *   - this commits first → the reset then clears the telemetry and the item it wrote, or
 *   - the reset commits first → the row is gone (MATCH also compares received_at) and nothing is written.
 * The epoch is checked while the lock is held: resetAll() bumps it after hw_reset() and before its COMMIT, so a reset
 * that has truncated drops the result too. Lock order item → telemetry; resetAll() waits on dispatcher_state then
 * items: no cycle.
 * Returns false when the result was dropped.
 */
async function storeAttempt(p: Picked, epoch: number, fn: (client: PoolClient) => Promise<void>): Promise<boolean> {
  return withTransaction(async (client) => {
    const own = await client.query(`SELECT 1 FROM items WHERE ${MATCH} AND status = 'PROCESSING' FOR UPDATE`, [
      p.id,
      p.key,
    ]);
    if (own.rowCount === 0 || st().epoch !== epoch) return false;
    await fn(client);
    return true;
  });
}

function json(v: unknown): string | null {
  return v === undefined || v === null ? null : JSON.stringify(v);
}

/** run attempts (attempts+1 … 3) for a picked item and store the final status */
export async function processItem(p: Picked, problem: Problem = getProblem(getEnv().PROBLEM)): Promise<void> {
  const epoch = p.epoch;
  const bug = getEnv().BUG_MODE;
  const { rows } = await query<ItemRow>(
    `SELECT kind, item_name, text, file_name, file_mime, file_bytes FROM items WHERE ${MATCH}`,
    [p.id, p.key],
  );
  const row = rows[0];
  if (!row) return; // removed by a reset
  const item: AiItem = {
    kind: row.kind,
    itemName: row.item_name,
    text: row.text,
    fileName: row.file_name,
    fileMime: row.file_mime,
    fileBytes: row.file_bytes ? new Uint8Array(row.file_bytes) : null,
  };
  const size = item.fileBytes ? imageSize(item.fileBytes) : null;
  // p06 R3: W / P counted from the decoded file (PNG own inflate, JPEG jpeg-js); not counted → rules see undefined
  const bright =
    item.fileBytes && problem.brightMin !== undefined ? brightCount(item.fileBytes, problem.brightMin) : null;
  const info = {
    text: row.text,
    name: row.item_name,
    ...(size ? { width: size.width, height: size.height } : {}),
    ...(bright ? { brightPixels: bright.bright, pixels: bright.total } : {}),
  };

  for (let attempt = p.attempts + 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (st().epoch !== epoch) return;
    const sent = await query(`UPDATE items SET attempts = $3 WHERE ${MATCH} AND status = 'PROCESSING'`, [
      p.id,
      p.key,
      attempt,
    ]);
    if (sent.rowCount === 0) return; // reset or changed by someone else
    const res = await callAi(problem, item);
    if (st().epoch !== epoch) return; // a reset happened while waiting: drop result and telemetry
    const ok = isAttemptSuccess(res.status, res.elapsedMs);
    // a telemetry error must not lose the item result: undo only the telemetry part (savepoint)
    const telemetry = async (client: PoolClient) => {
      await client.query('SAVEPOINT telemetry');
      try {
        await recordAttempt(res.upstream, res.status, ok, client);
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT telemetry');
        console.error('[dispatcher] telemetry', (err as Error).message);
      }
    };
    if (ok) {
      let answer: Record<string, unknown> | null = null;
      let error: string | null = res.error;
      if (res.raw !== null) {
        try {
          answer = problem.toAnswer(res.raw);
        } catch (err) {
          error = `toAnswer: ${(err as Error).message}`;
        }
        if (answer === null && !error) error = 'answer cannot be made from raw';
      }
      const status = statusFor(problem, answer, info, bug);
      await storeAttempt(p, epoch, async (client) => {
        await telemetry(client);
        await finish(
          p,
          {
            status,
            original_status: status,
            raw: json(res.raw),
            answer: json(answer),
            request_id: res.requestId,
            upstream: res.upstream,
            last_error: status === 'ERROR' ? error : null,
          },
          client,
        );
      });
      return;
    }
    const error = res.error ?? `HTTP ${res.status} after ${res.elapsedMs} ms`;
    if (afterFailedAttempt(attempt) === 'error') {
      await storeAttempt(p, epoch, async (client) => {
        await telemetry(client);
        await finish(
          p,
          {
            status: 'ERROR',
            original_status: 'ERROR',
            raw: json(res.raw),
            answer: null,
            request_id: res.requestId,
            upstream: res.upstream,
            last_error: error,
          },
          client,
        );
      });
      return;
    }
    const kept = await storeAttempt(p, epoch, async (client) => {
      await telemetry(client);
      await client.query(`UPDATE items SET request_id = $3, upstream = $4, last_error = $5 WHERE ${MATCH}`, [
        p.id,
        p.key,
        res.requestId,
        res.upstream,
        error,
      ]);
    });
    if (!kept) return;
    await sleep(RETRY_GAP_MS);
  }
  // attempts already 3 when picked (e.g. recovered after a restart): no 4th send
  await finish(p, { status: 'ERROR', original_status: 'ERROR', answer: null, last_error: 'no attempts left' });
}

// ---------------------------------------------------------------------------------------------------------------
// Loops

async function loop(n: number): Promise<void> {
  const s = st();
  for (;;) {
    let picked: Picked | null = null;
    try {
      picked = await pickNext();
    } catch (err) {
      console.error(`[dispatcher ${n}] pick failed:`, (err as Error).message);
      await sleep(DB_ERROR_MS);
      continue;
    }
    if (!picked) {
      await sleep(IDLE_MS);
      continue;
    }
    s.inFlight++;
    try {
      await processItem(picked);
    } catch (err) {
      console.error(`[dispatcher ${n}] item ${picked.id} failed:`, (err as Error).message);
      await finish(picked, { status: 'ERROR', original_status: 'ERROR', answer: null, last_error: String(err) }).catch(
        () => {},
      );
    } finally {
      s.inFlight--;
    }
  }
}

/** items left PROCESSING by a previous server process go back to QUEUED (seq and attempts kept) or ERROR if spent */
async function recover(): Promise<void> {
  await query(
    `UPDATE items SET status = CASE WHEN attempts >= $1 THEN 'ERROR' ELSE 'QUEUED' END,
                      original_status = CASE WHEN attempts >= $1 THEN 'ERROR' END,
                      finished_at = CASE WHEN attempts >= $1 THEN clock_timestamp() END
      WHERE status = 'PROCESSING'`,
    [MAX_ATTEMPTS],
  );
}

/** start DISPATCH_CONCURRENCY loops once per process; returns at once */
export function start(): void {
  const s = st();
  if (s.started) return;
  s.started = true;
  const n = getEnv().DISPATCH_CONCURRENCY;
  void (async () => {
    for (;;) {
      try {
        await recover();
        break;
      } catch (err) {
        console.error('[dispatcher] recover failed:', (err as Error).message);
        await sleep(DB_ERROR_MS);
      }
    }
    for (let i = 0; i < n; i++) void loop(i);
    console.log(`[dispatcher] ${n} loops running`);
  })();
}

// ---------------------------------------------------------------------------------------------------------------
// Test API controls (/api/test/dispatcher, /api/test/reset)

/** no new picks (items already in flight finish); persisted in dispatcher_state.paused */
export async function pause(): Promise<void> {
  await query('UPDATE dispatcher_state SET paused = true, updated_at = now() WHERE id = 1');
  st().paused = true;
}

export async function resume(): Promise<void> {
  await query('UPDATE dispatcher_state SET paused = false, updated_at = now() WHERE id = 1');
  st().paused = false;
  kick();
}

/** paused flag from the database (the truth: hw_reset() sets it false) */
export async function isPaused(): Promise<boolean> {
  const { rows } = await query<{ paused: boolean }>('SELECT paused FROM dispatcher_state WHERE id = 1');
  st().paused = rows[0]?.paused ?? false;
  return st().paused;
}

function bumpEpoch(): void {
  const s = st();
  s.epoch++;
  s.picks = 0;
}

/**
 * forget in-memory state: in-flight results and their telemetry from before the reset are dropped (storeAttempt checks
 * the epoch under the item row lock). Not atomic with a database reset: for /api/test/reset use resetAll().
 */
export function resetCounters(): void {
  bumpEpoch();
  kick();
}

/**
 * Whole test reset: hw_reset() (items, batches, overrides, telemetry, seq → 0, streak 0, running) + the epoch bump,
 * as ONE step. Locks dispatcher_state FIRST, the same order as a pick (state → items): a bare `SELECT hw_reset()`
 * truncates items and then updates dispatcher_state, which can deadlock with a pick in flight.
 * The epoch is bumped after hw_reset() and before COMMIT, while dispatcher_state is still locked. A pick reads the
 * epoch under that lock, so every pick is either before the reset (old epoch, its row truncated, result dropped) or
 * after it (new epoch, result kept): no item picked right after a reset can be dropped and left PROCESSING.
 * (If the COMMIT itself fails the reset is not applied and in-flight results are dropped: call resetAll() again.)
 */
export async function resetAll(): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM dispatcher_state WHERE id = 1 FOR UPDATE');
    await client.query('SELECT hw_reset()');
    bumpEpoch();
    st().paused = false;
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  kick();
}

export function dispatcherInfo(): { started: boolean; paused: boolean; inFlight: number; picks: number } {
  const s = st();
  return { started: s.started, paused: s.paused, inFlight: s.inFlight, picks: s.picks };
}

export default start;
