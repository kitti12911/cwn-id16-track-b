// Telemetry (SPEC section 5, brief `upstream-row`): one row per upstream (the X-Upstream value), stored in the
// `telemetry` table (cleared by hw_reset()).
//   count  = 200 answers from this upstream since reset
//   state  = down when its last request failed, or it had no answer in the last 30 s while another upstream did; else up
// After an NGINX passive failover X-Upstream is a list ("a:8201, b:8101"): every address but the last failed for this
// request, the last one gave the response.

import type { PoolClient } from 'pg';
import { query } from '../db';

export const DOWN_AFTER_MS = 30_000;

/** "a:1, b:2" or "a:1 : b:2" (nginx joins groups with " : ") → ['a:1', 'b:2'] */
export function splitUpstreams(xUpstream: string | null | undefined): string[] {
  if (!xUpstream) return [];
  return xUpstream
    .split(/\s*,\s*|\s+:\s+/)
    .map((s) => s.trim())
    .filter((s) => s !== '' && s !== '-');
}

/**
 * Record one attempt. ok = the attempt succeeded (G5: HTTP 200 within 60 s); count goes up on every HTTP 200.
 * Pass the dispatcher's transaction client so the write commits (or is dropped) together with the item result.
 * Rows are written in upstream order, so two transactions with "a, b" and "b, a" cannot deadlock.
 */
export async function recordAttempt(
  xUpstream: string | null,
  httpStatus: number,
  ok: boolean,
  client?: PoolClient,
): Promise<void> {
  const addrs = splitUpstreams(xUpstream);
  if (addrs.length === 0) return; // no response from NGINX: nothing to attribute
  const run = (text: string, params: unknown[]) => (client ? client.query(text, params) : query(text, params));
  const last = addrs[addrs.length - 1];
  const got200 = httpStatus === 200;
  for (const addr of [...new Set(addrs)].sort()) {
    if (addr !== last) {
      await run(
        `INSERT INTO telemetry (upstream, count, last_ok, last_status, last_at)
         VALUES ($1, 0, false, 502, clock_timestamp())
         ON CONFLICT (upstream) DO UPDATE SET last_ok = false, last_status = 502, last_at = clock_timestamp()`,
        [addr],
      );
      continue;
    }
    await run(
      `INSERT INTO telemetry (upstream, count, last_ok, last_status, last_at, last_ok_at)
       VALUES ($1, $2, $3, $4, clock_timestamp(), CASE WHEN $3 THEN clock_timestamp() END)
       ON CONFLICT (upstream) DO UPDATE SET
         count = telemetry.count + EXCLUDED.count,
         last_ok = EXCLUDED.last_ok,
         last_status = EXCLUDED.last_status,
         last_at = EXCLUDED.last_at,
         last_ok_at = COALESCE(EXCLUDED.last_ok_at, telemetry.last_ok_at)`,
      [addr, got200 ? 1 : 0, ok, httpStatus],
    );
  }
}

export interface UpstreamRow {
  upstream: string;
  count: number;
  state: 'up' | 'down';
  lastOk: boolean | null;
  lastStatus: number | null;
  lastAt: string | null; // UTC ISO
  lastOkAt: string | null;
}

interface RawRow {
  upstream: string;
  count: number;
  last_ok: boolean | null;
  last_status: number | null;
  last_at: Date | null;
  last_ok_at: Date | null;
  ok_age_ms: number | null;
}

/** up / down for every row (pure, exported for tests). okAgeMs = ms since the last 200 (null = never). */
export function upstreamStates(rows: { lastOk: boolean | null; okAgeMs: number | null }[]): ('up' | 'down')[] {
  const fresh = (r: { okAgeMs: number | null }) => r.okAgeMs !== null && r.okAgeMs <= DOWN_AFTER_MS;
  return rows.map((r, i) => {
    if (r.lastOk === false) return 'down';
    if (!fresh(r) && rows.some((o, j) => j !== i && fresh(o))) return 'down';
    return 'up';
  });
}

/** rows for /telemetry, sorted by upstream address; ages measured with the database clock */
export async function getUpstreams(): Promise<UpstreamRow[]> {
  const { rows } = await query<RawRow>(
    `SELECT upstream, count, last_ok, last_status, last_at, last_ok_at,
            (EXTRACT(EPOCH FROM (clock_timestamp() - last_ok_at)) * 1000)::float8 AS ok_age_ms
       FROM telemetry ORDER BY upstream`,
  );
  const states = upstreamStates(rows.map((r) => ({ lastOk: r.last_ok, okAgeMs: r.ok_age_ms })));
  return rows.map((r, i) => ({
    upstream: r.upstream,
    count: r.count,
    state: states[i],
    lastOk: r.last_ok,
    lastStatus: r.last_status,
    lastAt: r.last_at ? r.last_at.toISOString() : null,
    lastOkAt: r.last_ok_at ? r.last_ok_at.toISOString() : null,
  }));
}

/** telemetry-pending = normal items QUEUED + PROCESSING (also P of G6) */
export async function pendingNormal(): Promise<number> {
  const { rows } = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM items WHERE NOT urgent AND status IN ('QUEUED', 'PROCESSING')`,
  );
  return rows[0]?.n ?? 0;
}

export async function getTelemetry(): Promise<{ pending: number; upstreams: UpstreamRow[] }> {
  const [pending, upstreams] = await Promise.all([pendingNormal(), getUpstreams()]);
  return { pending, upstreams };
}

/** clear all rows (hw_reset() already does this; kept for callers that reset telemetry alone) */
export async function resetTelemetry(): Promise<void> {
  await query('DELETE FROM telemetry');
}
