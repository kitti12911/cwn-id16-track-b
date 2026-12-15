// B05 round 3 (review finding 1): resetAll() bumps the epoch and resets the database as ONE step, so an item picked
// right after a reset keeps its result. Fake pool: dispatcher_state FOR UPDATE is a FIFO lock released at COMMIT;
// the reset's COMMIT reply arrives late (the server has already committed and released the lock), which is when a
// new pick can run before resetAll() resumes.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Problem } from '../../problems';

const ai = vi.hoisted(() => ({ delayMs: 0 }));

vi.mock('./ai-client', () => ({
  callAi: async () => {
    await new Promise((r) => setTimeout(r, ai.delayMs));
    return { status: 200, elapsedMs: 5, requestId: 'r1', upstream: null, raw: { text: 'x' }, error: null };
  },
}));

const db = vi.hoisted(() => {
  interface Item {
    id: number;
    key: string;
    status: string;
    seq: number | null;
    attempts: number;
  }
  const state = {
    items: [] as Item[],
    log: [] as string[],
    lockOwner: null as object | null,
    waiters: [] as { owner: object; go: () => void }[],
    commitReplyMs: 0,
    onResetCommit: null as null | (() => void),
  };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  function release(owner: object) {
    if (state.lockOwner !== owner) return;
    const next = state.waiters.shift();
    state.lockOwner = next ? next.owner : null;
    next?.go();
  }
  function makeClient() {
    const self = { reset: false };
    const q = async (text: string, params: unknown[] = []) => {
      const t = text.replace(/\s+/g, ' ').trim();
      const item = () => state.items.find((i) => i.id === params[0] && i.key === params[1]);
      if (t === 'BEGIN' || t.startsWith('SAVEPOINT')) return { rows: [], rowCount: 0 };
      if (t.includes('FROM dispatcher_state WHERE id = 1 FOR UPDATE')) {
        if (state.lockOwner && state.lockOwner !== self)
          await new Promise<void>((go) => state.waiters.push({ owner: self, go }));
        else state.lockOwner = self;
        return { rows: [{ urgent_streak: 0, paused: false }], rowCount: 1 };
      }
      if (t === 'SELECT hw_reset()') {
        self.reset = true;
        state.items = [];
        state.log.push('hw_reset');
        return { rows: [], rowCount: 1 };
      }
      if (t === 'COMMIT' || t === 'ROLLBACK') {
        release(self);
        if (self.reset && t === 'COMMIT') {
          state.log.push('reset committed');
          state.onResetCommit?.(); // e.g. a submit lands right after the reset
          await sleep(state.commitReplyMs); // reply still on the wire: other clients run now
        }
        return { rows: [], rowCount: 0 };
      }
      if (t.includes('count(*) FILTER')) {
        const queued = state.items.filter((i) => i.status === 'QUEUED');
        return { rows: [{ uq: 0, nq: queued.length }], rowCount: 1 };
      }
      if (t.startsWith("SELECT id FROM items WHERE status = 'QUEUED'")) {
        const it = state.items.find((i) => i.status === 'QUEUED');
        return { rows: it ? [{ id: String(it.id) }] : [], rowCount: it ? 1 : 0 };
      }
      if (t.startsWith("UPDATE items SET status = 'PROCESSING'")) {
        const it = state.items.find((i) => String(i.id) === String(params[0]))!;
        it.status = 'PROCESSING';
        it.seq ??= 1;
        state.log.push(`pick ${it.id}`);
        const row = { id: String(it.id), key: it.key, urgent: false, seq: String(it.seq), attempts: it.attempts };
        return { rows: [row], rowCount: 1 };
      }
      if (t.startsWith('UPDATE dispatcher_state SET urgent_streak')) return { rows: [], rowCount: 1 };
      if (t.startsWith('SELECT kind, item_name')) {
        const it = item();
        const row = { kind: 'text', item_name: '1', text: 'hello', file_name: null, file_mime: null, file_bytes: null };
        return { rows: it ? [row] : [], rowCount: it ? 1 : 0 };
      }
      if (t.startsWith('UPDATE items SET attempts')) {
        const it = item();
        if (!it || it.status !== 'PROCESSING') return { rows: [], rowCount: 0 };
        it.attempts = params[2] as number;
        return { rows: [], rowCount: 1 };
      }
      if (t.startsWith('SELECT 1 FROM items WHERE')) {
        const it = item();
        return { rows: [], rowCount: it && it.status === 'PROCESSING' ? 1 : 0 };
      }
      if (t.startsWith('UPDATE items SET status =')) {
        const it = item();
        if (!it || it.status !== 'PROCESSING') return { rows: [], rowCount: 0 };
        it.status = params[2] as string; // first column of finish() is status
        state.log.push(`finish ${it.id} ${it.status}`);
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`fake db: unexpected query ${t}`);
    };
    return { query: q, release: () => release(self) };
  }
  const pool = { connect: async () => makeClient(), query: (t: string, p?: unknown[]) => makeClient().query(t, p) };
  return { state, pool };
});

vi.mock('../db', () => ({
  getPool: () => db.pool,
  query: (t: string, p?: unknown[]) => db.pool.query(t, p),
  withTransaction: async <T>(fn: (c: unknown) => Promise<T>): Promise<T> => {
    const c = await db.pool.connect();
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  },
}));

const { pickNext, processItem, resetAll } = await import('./index');

const problem = {
  track: 'B',
  toAnswer: () => ({ label: 'x' }),
  rules: () => 'OK',
} as unknown as Problem;

afterEach(() => {
  db.state.items = [];
  db.state.log = [];
  db.state.onResetCommit = null;
  db.state.commitReplyMs = 0;
  ai.delayMs = 0;
});

describe('resetAll() is one atomic step with the epoch change', () => {
  it('an item picked right after a reset (before resetAll resumes) is finished, not dropped as PROCESSING', async () => {
    db.state.commitReplyMs = 30;
    ai.delayMs = 60; // resetAll() resumes while the AI call is in flight
    db.state.onResetCommit = () =>
      db.state.items.push({ id: 1, key: 'after-reset', status: 'QUEUED', seq: null, attempts: 0 });

    const reset = resetAll();
    await new Promise((r) => setTimeout(r, 5)); // reset holds dispatcher_state
    const picked = await pickNext(false); // waits for the reset's lock, then picks the new item
    expect(picked).not.toBeNull();
    const work = processItem(picked!, problem);
    await reset;
    await work;

    expect(db.state.log).toEqual(['hw_reset', 'reset committed', 'pick 1', 'finish 1 OK']);
    expect(db.state.items[0].status).toBe('OK');
  });

  it('an item picked before a reset has its result dropped (the reset removed it)', async () => {
    db.state.items.push({ id: 7, key: 'before-reset', status: 'QUEUED', seq: null, attempts: 0 });
    ai.delayMs = 30;
    const picked = await pickNext(false);
    const work = processItem(picked!, problem);
    await resetAll();
    db.state.items.push({ id: 7, key: 'new-row-same-id', status: 'PROCESSING', seq: null, attempts: 0 });
    await work;
    expect(db.state.log).toEqual(['pick 7', 'hw_reset', 'reset committed']);
    expect(db.state.items[0].status).toBe('PROCESSING'); // the new row is not touched by the old result
  });
});
