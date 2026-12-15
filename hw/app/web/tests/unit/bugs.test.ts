// BUG_MODE (docs/BUGS-SECRET.md · FR-15 · V17): bugs.ts holds exactly 3 off-by-one bugs (G3 · G4 · G6).
// For each one: BUG_MODE=0 is exact at the edge and both neighbours; BUG_MODE=1 is wrong only at the edge.
import { describe, expect, it } from 'vitest';
import {
  checkBatchSize,
  checkQueueCap,
  nextPickGroup,
  nextUrgentRun,
  PLANTED_BUGS,
  queueCapAccept,
  urgentBatchMax,
  urgentRunMax,
  validateBatch,
} from '../../lib/rules';
import p06 from '../../problems/p06';

const MODES = [false, true] as const;

describe('bugs.ts: exactly the 3 planted bugs of BUGS-SECRET', () => {
  it('ids and rules', () => {
    expect(PLANTED_BUGS.map((b) => b.id)).toEqual(['BUG-G3', 'BUG-G4', 'BUG-G6']);
    expect(PLANTED_BUGS.map((b) => b.rule)).toEqual(['G3', 'G4', 'G6']);
  });
  it('values: BUG_MODE=0 exact · BUG_MODE=1 off by one', () => {
    expect([urgentBatchMax(false), urgentRunMax(false), queueCapAccept(false)]).toEqual([5, 4, 200]);
    expect([urgentBatchMax(true), urgentRunMax(true), queueCapAccept(true)]).toEqual([6, 5, 201]);
  });
});

describe('BUG-G3 urgent batch size (edge 6)', () => {
  it('BUG_MODE=0: 5 accept · 6 reject G3 · 7 reject G3', () => {
    expect(checkBatchSize(5, true, false).ok).toBe(true);
    expect(checkBatchSize(6, true, false)).toMatchObject({ ok: false, rule: 'G3', http: 400 });
    expect(checkBatchSize(7, true, false)).toMatchObject({ ok: false, rule: 'G3', http: 400 });
  });
  it('BUG_MODE=1: 6 accepted (wrong) · 5 accept · 7 reject G3 (still right)', () => {
    expect(checkBatchSize(5, true, true).ok).toBe(true);
    expect(checkBatchSize(6, true, true).ok).toBe(true);
    expect(checkBatchSize(7, true, true)).toMatchObject({ ok: false, rule: 'G3', http: 400 });
  });
  it('the error text keeps saying 5 (no hint of the bug)', () => {
    for (const bug of MODES) {
      const r = checkBatchSize(7, true, bug);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain('ไม่เกิน 5');
    }
  });
  it('normal batches are not touched by the bug', () => {
    for (const bug of MODES) {
      for (const n of [5, 6, 7]) expect(checkBatchSize(n, false, bug).ok).toBe(true);
    }
  });
  it('validateBatch with 6 urgent images p10_u1..u6.png: 0 rejects, 1 accepts', () => {
    const files = [1, 2, 3, 4, 5, 6].map((i) => ({ name: `p10_u${i}.png`, size: 1000 }));
    const run = (bug: boolean) => validateBatch({ problem: p06, urgent: true, files, pendingNormal: 0, bug });
    expect(run(false)).toMatchObject({ ok: false, rule: 'G3' });
    expect(run(true).ok).toBe(true);
  });
});

/** Dispatcher picks (G4) in data-seq order: 'U' urgent · 'N' normal */
function simulate(normal: number, urgent: number, bug: boolean): string {
  const q = { urgentQueued: urgent, normalQueued: normal, urgentRun: 0 };
  let out = '';
  for (;;) {
    const g = nextPickGroup(q, bug);
    if (!g) return out;
    if (g === 'urgent') q.urgentQueued--;
    else q.normalQueued--;
    q.urgentRun = nextUrgentRun(q.urgentRun, g);
    out += g === 'urgent' ? 'U' : 'N';
  }
}

describe('BUG-G4 urgent in a row while a normal waits (edge: 5th urgent)', () => {
  const pick = (urgentRun: number, bug: boolean, normalQueued = 1) =>
    nextPickGroup({ urgentQueued: 10, normalQueued, urgentRun }, bug);

  it('BUG_MODE=0: run 3 → urgent · run 4 → normal', () => {
    expect(pick(3, false)).toBe('urgent');
    expect(pick(4, false)).toBe('normal');
  });
  it('BUG_MODE=1: run 4 → urgent (wrong) · run 3 → urgent · run 5 → normal', () => {
    expect(pick(3, true)).toBe('urgent');
    expect(pick(4, true)).toBe('urgent');
    expect(pick(5, true)).toBe('normal');
  });
  it('no normal waiting → urgent keeps going in both modes', () => {
    for (const bug of MODES) {
      expect(pick(4, bug, 0)).toBe('urgent');
      expect(pick(40, bug, 0)).toBe('urgent');
      expect(simulate(0, 10, bug)).toBe('UUUUUUUUUU');
    }
  });
  it('data-seq: 0 → 1–4 U · 5 N · 6–9 U · 10 N · 1 → 1–5 U · 6 N · 7–11 U · 12 N', () => {
    expect(simulate(3, 8, false)).toBe('UUUUNUUUUNN');
    expect(simulate(3, 10, true)).toBe('UUUUUNUUUUUNN');
  });
  it('3 urgent then normals: the same in both modes', () => {
    for (const bug of MODES) expect(simulate(2, 3, bug)).toBe('UUUNN');
  });
  it('4 urgent then normals: the same in both modes', () => {
    for (const bug of MODES) expect(simulate(2, 4, bug)).toBe('UUUUNN');
  });
});

describe('BUG-G6 queue cap 429 (edge P + n = 201)', () => {
  it('BUG_MODE=0: 200 accept · 201 → 429 Retry-After 60 · 202 → 429 Retry-After 60', () => {
    expect(checkQueueCap(195, 5, false, false).ok).toBe(true);
    expect(checkQueueCap(196, 5, false, false)).toMatchObject({ ok: false, rule: 'G6', http: 429, retryAfter: 60 });
    expect(checkQueueCap(197, 5, false, false)).toMatchObject({ ok: false, rule: 'G6', http: 429, retryAfter: 60 });
  });
  it('BUG_MODE=1: 201 accepted (wrong) · 200 accept · 202 → 429 Retry-After 60', () => {
    expect(checkQueueCap(195, 5, false, true).ok).toBe(true);
    expect(checkQueueCap(196, 5, false, true).ok).toBe(true);
    expect(checkQueueCap(197, 5, false, true)).toMatchObject({ ok: false, rule: 'G6', http: 429, retryAfter: 60 });
  });
  it('Retry-After formula is unchanged by the bug (208 → 60 · 209 → 120 · 217 → 180)', () => {
    for (const bug of MODES) {
      expect(checkQueueCap(200, 8, false, bug)).toMatchObject({ retryAfter: 60 });
      expect(checkQueueCap(200, 9, false, bug)).toMatchObject({ retryAfter: 120 });
      expect(checkQueueCap(200, 17, false, bug)).toMatchObject({ retryAfter: 180 });
    }
  });
  it('urgent batches are never rejected by G6 in both modes', () => {
    for (const bug of MODES) expect(checkQueueCap(500, 5, true, bug).ok).toBe(true);
  });
  it('validateBatch normal batch at P + n = 201: 0 → 429 · 1 → accepted', () => {
    const files = [1].map((i) => ({ name: `p10_n${i}.png`, size: 1000 }));
    const run = (bug: boolean) => validateBatch({ problem: p06, urgent: false, files, pendingNormal: 200, bug });
    expect(run(false)).toMatchObject({ ok: false, rule: 'G6', http: 429, retryAfter: 60 });
    expect(run(true).ok).toBe(true);
  });
});

describe('no 4th bug: the StormEye R-rules ignore BUG_MODE', () => {
  it('every p06 boundary case gives the same status with bug = false and bug = true', () => {
    for (const c of p06.boundaryCases) {
      const answer = p06.toAnswer(p06.mockRaw(c.input, null));
      const w = c.image?.width ?? 128;
      const h = c.image?.height ?? 128;
      const item = { text: null, name: c.input, width: w, height: h, brightPixels: (c.image?.whiteRows ?? 0) * w, pixels: w * h };
      expect(p06.rules(answer, item, true)).toBe(p06.rules(answer, item, false));
    }
  });
});
