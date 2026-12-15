// V1–V17: mirrors the teacher's web test table (ref/brief.md "สิ่งที่ชุดทดสอบของผู้สอนตรวจ") against mock mode.
// V2–V6 come from the adapter's boundaryCases (web/problems, PROBLEM from env). Every check resets the system with
// POST /api/test/reset first. The rule checks (R1–R4, G3–G6) are functions that return a list of problems, so V17
// can run the same checks against BUG_MODE=1 and count how many rules fail (≥ 3 expected).
//
// Env: PROBLEM · BASE_URL · TEST_KEY · HW_APP_DIR (app/, for docker compose + logs) · NGINX_ACCESS_LOG ·
//      V17_MODE = switch (default: recreate web with BUG_MODE=1 via a compose override, then back) ·
//                 external (web already runs with BUG_MODE=1: run `npx playwright test -g V17` only) · skip

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { CSV_COLUMNS, countsForRate, formatTenths, isRed, okRateTenths } from '../../web/lib/rules';
import {
  type Item,
  MAX_IMAGE_BYTES,
  caseWithStatus,
  edgeImage,
  itemsFromCases,
  makeItems,
  problemUnderTest,
  textOfLength,
} from './fixtures';
import {
  type Row,
  type Session,
  BASE_URL,
  FINAL,
  STUDENT_TAG,
  bangkokToday,
  captureWrite,
  closeAll,
  compareStatuses,
  compose,
  fillLogin,
  fillSubmitForm,
  health,
  isDenied,
  login,
  nginxLogSince,
  openLogin,
  readRows,
  replay,
  reportCsvText,
  reportRows,
  resetAll,
  resultRows,
  setPaused,
  sleep,
  submitAll,
  submitBatch,
  testIdText,
  upstreamRows,
  waitFinal,
  waitHealthy,
} from './helpers';

const problem = problemUnderTest();
const RUN = Date.now().toString(36);
let uniq = 0;

interface Ctx {
  browser: Browser;
  request: APIRequestContext;
}

function note(description: string): void {
  test.info().annotations.push({ type: 'note', description });
}

/** one batch out of several lists; text items are keyed by their position in the batch (data-item 1, 2, …) */
function batchOf(...lists: Item[][]): Item[] {
  const all = lists.flat();
  return problem.itemKind === 'text' ? all.map((it, i) => ({ ...it, key: String(i + 1) })) : all;
}

const textItem = (text: string, label: string, expect = 'OK'): Item => ({ key: '', text, expect, label });

function rejectedProblems(what: string, r: Awaited<ReturnType<typeof submitBatch>>): string[] {
  if (r.accepted) return [`${what}: accepted (HTTP ${r.status}), must be rejected`];
  if (r.error === '') return [`${what}: rejected (HTTP ${r.status}) but submit-error shows no message`];
  return [];
}

// ---------------------------------------------------------------------------------------------------------------
// Rule checks (each returns the list of problems; [] = pass)

/** V2–V6: every boundaryCase of one rule in one batch → data-status as expected */
async function checkCases(ctx: Ctx, rule: string): Promise<string[]> {
  const cases = problem.boundaryCases.filter((c) => c.rule === rule);
  if (cases.length === 0) return [`problem ${problem.id} has no boundaryCases for ${rule}`];
  if (cases.length > 30) throw new Error(`${rule}: ${cases.length} cases do not fit one batch`);
  await resetAll(ctx.request);
  const s = await login(ctx.browser, 'staff1');
  try {
    const items = itemsFromCases(cases, problem);
    const r = await submitBatch(s.page, items);
    if (!r.accepted) return [`${rule} batch rejected: HTTP ${r.status} ${r.error}`];
    const rows = await waitFinal(s.page, items.length);
    return compareStatuses(rows, items);
  } finally {
    await closeAll(s);
  }
}

/** V7: G1 batch 30 accepted (final ≤ 60 s) · 31 rejected · G2 item at the limit accepted · over rejected */
async function checkG1G2(ctx: Ctx): Promise<string[]> {
  const problems: string[] = [];
  await resetAll(ctx.request);
  const s = await login(ctx.browser, 'staff1');
  try {
    const thirty = makeItems('OK', 30, 'g1a');
    const t0 = Date.now();
    const r30 = await submitBatch(s.page, thirty);
    if (!r30.accepted) problems.push(`G1 batch of 30 rejected: HTTP ${r30.status} ${r30.error}`);
    else {
      const rows = await waitFinal(s.page, 30, 90_000).catch((e: Error) => (problems.push(e.message), [] as Row[]));
      const secs = (Date.now() - t0) / 1000;
      if (rows.length && secs > 60) problems.push(`batch of 30 took ${secs.toFixed(1)} s to reach final status (> 60 s)`);
      note(`batch of 30 final after ${secs.toFixed(1)} s`);
    }
    problems.push(...rejectedProblems('G1 batch of 31', await submitBatch(s.page, makeItems('OK', 31, 'g1b'))));

    let accepted = r30.accepted ? 30 : 0;
    let atLimit: Item;
    if (problem.itemKind === 'image') {
      atLimit = edgeImage(MAX_IMAGE_BYTES, `max5mb_${RUN}`);
      const ok = makeItems('OK', 1, 'g2ok');
      const rMax = await submitBatch(s.page, [...ok, atLimit]);
      if (!rMax.accepted) problems.push(`G2 image of exactly ${MAX_IMAGE_BYTES} bytes rejected: HTTP ${rMax.status} ${rMax.error}`);
      else accepted += 2;
      const over = edgeImage(MAX_IMAGE_BYTES + 1, `over5mb_${RUN}`);
      problems.push(...rejectedProblems(`G2 batch with one image of ${MAX_IMAGE_BYTES + 1} bytes`, await submitBatch(s.page, [...makeItems('OK', 1, 'g2ov'), over])));
    } else {
      atLimit = textItem(textOfLength(500), '500 characters');
      const rMax = await submitBatch(s.page, batchOf([textItem(caseWithStatus('OK').input, 'ok')], [atLimit]));
      if (!rMax.accepted) problems.push(`G2 text of 500 characters rejected: HTTP ${rMax.status} ${rMax.error}`);
      else accepted += 2;
      const okText = textItem(caseWithStatus('OK').input, 'ok');
      problems.push(...rejectedProblems('G2 batch with a 501-character text', await submitBatch(s.page, batchOf([okText, textItem(textOfLength(501), '501')]))));
      problems.push(...rejectedProblems('G2 batch with a blank line', await submitBatch(s.page, batchOf([okText, textItem('', 'blank'), okText]))));
    }
    const rows = await waitFinal(s.page, accepted, 120_000).catch((e: Error) => (problems.push(e.message), [] as Row[]));
    if (rows.length !== accepted) problems.push(`rows after G1/G2: ${rows.length}, expected ${accepted} (a rejected batch saved rows?)`);
    if (problem.itemKind === 'image' && rows.length) {
      const big = rows.find((r) => r.item === atLimit.key);
      if (!big) problems.push(`G2 at-limit image ${atLimit.key}: no row`);
      else if (big.status === 'ERROR') problems.push(`G2 at-limit image ${atLimit.key}: accepted but ended ERROR`);
    }
  } finally {
    await closeAll(s);
  }
  return problems;
}

/** V8 · G3: urgent batch of 5 accepted, 6 rejected (no row), data-urgent right */
async function checkG3(ctx: Ctx): Promise<string[]> {
  const problems: string[] = [];
  await resetAll(ctx.request);
  const s = await login(ctx.browser, 'staff1');
  try {
    const five = makeItems('OK', 5, 'g3u5');
    const r5 = await submitBatch(s.page, five, true);
    if (!r5.accepted) problems.push(`urgent batch of 5 rejected: HTTP ${r5.status} ${r5.error}`);
    const six = makeItems('OK', 6, 'g3u6');
    problems.push(...rejectedProblems('urgent batch of 6', await submitBatch(s.page, six, true)));
    const normal = makeItems('OK', 1, 'g3n');
    const rn = await submitBatch(s.page, normal, false);
    if (!rn.accepted) problems.push(`normal batch of 1 rejected: HTTP ${rn.status} ${rn.error}`);
    await sleep(500);
    const rows = await waitFinal(s.page, 1, 60_000).catch((e: Error) => (problems.push(e.message), [] as Row[]));
    const urgent = rows.filter((r) => r.urgent === 'true').length;
    const notUrgent = rows.filter((r) => r.urgent === 'false').length;
    if (urgent !== 5) problems.push(`rows with data-urgent=true: ${urgent}, expected 5`);
    if (notUrgent !== 1) problems.push(`rows with data-urgent=false: ${notUrgent}, expected 1`);
    if (problem.itemKind === 'image') {
      for (const it of five) if (rows.find((r) => r.item === it.key)?.urgent !== 'true') problems.push(`${it.key}: data-urgent not true`);
      for (const it of six) if (rows.some((r) => r.item === it.key)) problems.push(`${it.key}: saved from the rejected urgent batch of 6`);
    }
  } finally {
    await closeAll(s);
  }
  return problems;
}

/** V9 · G4: paused → normal 10, urgent 5 + 5 → resume → data-seq order */
async function checkG4(ctx: Ctx): Promise<string[]> {
  const problems: string[] = [];
  await resetAll(ctx.request);
  await setPaused(ctx.request, true);
  const s = await login(ctx.browser, 'staff1');
  try {
    await submitAll(s.page, makeItems('OK', 10, 'g4n'), false);
    await sleep(50);
    await submitAll(s.page, makeItems('OK', 5, 'g4a'), true);
    await sleep(50);
    await submitAll(s.page, makeItems('OK', 5, 'g4b'), true);
    const queued = await resultRows(s.page);
    if (queued.length !== 20) problems.push(`rows while paused: ${queued.length}, expected 20`);
    const picked = queued.filter((r) => r.seq !== '' || r.status !== 'QUEUED');
    if (picked.length) problems.push(`${picked.length} items picked while the dispatcher was paused`);
    await setPaused(ctx.request, false);
    const rows = await waitFinal(s.page, 20, 90_000);
    const seqOf = (r: Row) => Number(r.seq);
    const bad = rows.filter((r) => !/^\d+$/.test(r.seq));
    if (bad.length) return [...problems, `${bad.length} final rows without a numeric data-seq`];
    const seqs = rows.map(seqOf).sort((a, b) => a - b);
    if (seqs.join(',') !== Array.from({ length: 20 }, (_, i) => i + 1).join(','))
      problems.push(`data-seq after reset must be 1…20, got ${seqs.join(',')}`);
    const order = [...rows].sort((a, b) => seqOf(a) - seqOf(b));
    const pattern = order.map((r) => (r.urgent === 'true' ? 'U' : 'N')).join('');
    note(`pick order by data-seq: ${pattern}`);
    let run = 0;
    for (const r of order) {
      if (r.urgent !== 'true') {
        run = 0;
        continue;
      }
      run++;
      const normalWaiting = order.some((x) => x.urgent !== 'true' && seqOf(x) > seqOf(r));
      if (run > 4 && normalWaiting) {
        problems.push(`${run} urgent in a row (seq ${r.seq}) while a normal item was waiting: ${pattern}`);
        break;
      }
    }
    const normals = order.filter((r) => r.urgent !== 'true');
    const lastUrgent = Math.max(...order.filter((r) => r.urgent === 'true').map(seqOf));
    if (normals.length < 3) problems.push(`only ${normals.length} normal rows`);
    else if (lastUrgent > seqOf(normals[2]))
      problems.push(`urgent picked at seq ${lastUrgent}, after normal item #3 (seq ${normals[2].seq}): ${pattern}`);
  } finally {
    await setPaused(ctx.request, false).catch(() => undefined);
    await closeAll(s);
  }
  return problems;
}

/** V10 · G5: fail2 → normal result with attempts 3 · poison → ERROR attempts 3 · the rest of the batch done */
async function checkG5(ctx: Ctx): Promise<string[]> {
  const problems: string[] = [];
  await resetAll(ctx.request);
  const s = await login(ctx.browser, 'staff1');
  try {
    const ok = makeItems('OK', 3, 'g5ok');
    const f2 = makeItems('OK', 1, 'g5f', `fail2_${RUN}${++uniq}`); // fail2 counts per exact name/text in the mock
    const poison = makeItems('OK', 1, 'g5p', `poison_${RUN}`).map((it) => ({ ...it, expect: 'ERROR' }));
    const items = batchOf([ok[0]], f2, [ok[1]], poison, [ok[2]]);
    const r = await submitBatch(s.page, items);
    if (!r.accepted) return [`G5 batch rejected: HTTP ${r.status} ${r.error}`];
    await waitFinal(s.page, items.length, 120_000);
    await sleep(3000); // a 4th attempt would show up here
    const rows = await resultRows(s.page);
    problems.push(...compareStatuses(rows, items));
    const byKey = (k: string) => rows.find((x) => x.item === k);
    const f2Row = byKey(items[1].key);
    const pRow = byKey(items[3].key);
    if (f2Row && f2Row.attempts !== '3') problems.push(`fail2 item: data-attempts ${f2Row.attempts}, expected 3`);
    if (pRow && pRow.attempts !== '3') problems.push(`poison item: data-attempts ${pRow.attempts}, expected 3`);
    for (const x of rows)
      if (!/^[0-3]$/.test(x.attempts)) problems.push(`${x.item}: data-attempts "${x.attempts}" not 0–3`);
  } finally {
    await closeAll(s);
  }
  return problems;
}

/** V11 · G6: paused → 200 normal pending accepted (199, 200) · item 201 → 429 + Retry-After 60 · urgent still accepted */
async function checkG6(ctx: Ctx): Promise<string[]> {
  const problems: string[] = [];
  await resetAll(ctx.request);
  await setPaused(ctx.request, true);
  const s = await login(ctx.browser, 'staff1');
  try {
    const all = makeItems('OK', 202, 'g6n');
    await submitAll(s.page, all.slice(0, 180)); // P = 180
    const r199 = await submitBatch(s.page, all.slice(180, 199)); // P + n = 199
    if (!r199.accepted) problems.push(`P + n = 199 rejected: HTTP ${r199.status} ${r199.error}`);
    const r200 = await submitBatch(s.page, all.slice(199, 200)); // P + n = 200
    if (!r200.accepted) problems.push(`P + n = 200 rejected: HTTP ${r200.status} ${r200.error}`);
    const r201 = await submitBatch(s.page, all.slice(200, 201)); // P + n = 201
    if (r201.accepted) problems.push(`P + n = 201 accepted (HTTP ${r201.status}), must be 429`);
    else {
      if (r201.status !== 429) problems.push(`P + n = 201: HTTP ${r201.status}, expected 429`);
      if (r201.retryAfter !== '60') problems.push(`P + n = 201: Retry-After "${r201.retryAfter}", expected "60"`);
      if (r201.error === '') problems.push('P + n = 201: submit-error shows no message');
    }
    const urgent = makeItems('OK', 5, 'g6u');
    const ru = await submitBatch(s.page, urgent, true);
    if (!ru.accepted) problems.push(`urgent batch at P = 200 rejected: HTTP ${ru.status} ${ru.error}`);
    const expected = (r199.accepted ? 19 : 0) + (r200.accepted ? 1 : 0) + 180 + (ru.accepted ? 5 : 0);
    const rows = await resultRows(s.page);
    if (rows.length !== expected) problems.push(`rows: ${rows.length}, expected ${expected} (201st item saved?)`);
    if (problem.itemKind === 'image' && rows.some((r) => r.item === all[200].key))
      problems.push(`${all[200].key} saved from the rejected batch`);
  } finally {
    await setPaused(ctx.request, false).catch(() => undefined);
    await closeAll(s);
  }
  return problems;
}

const RULE_CHECKS: [string, (ctx: Ctx) => Promise<string[]>][] = [
  ...['R1', 'R2', 'R3', 'R4']
    .filter((rule) => problem.boundaryCases.some((c) => c.rule === rule))
    .map((rule) => [rule, (ctx: Ctx) => checkCases(ctx, rule)] as [string, (ctx: Ctx) => Promise<string[]>]),
  ['G3', checkG3],
  ['G4', checkG4],
  ['G5', checkG5],
  ['G6', checkG6],
];

// ---------------------------------------------------------------------------------------------------------------
// Override (G8)

/** open the dialog on the first row matching `rowSel`, choose `status`, type `reason`, send; result after ≤ 10 s */
async function override(page: Page, rowSel: string, status: string, reason: string): Promise<{ error: string; row: Row | null }> {
  await page.goto('/results');
  const row = page.locator(`[data-testid="result-row"]${rowSel}`).first();
  const item = await row.getAttribute('data-item');
  const unit = await row.getAttribute('data-unit');
  await row.getByTestId('override-open').click();
  await page.getByTestId('override-status').selectOption(status);
  await page.getByTestId('override-reason').fill(reason);
  await page.getByTestId('override-submit').click();
  const end = Date.now() + 10_000;
  let error = '';
  while (Date.now() < end) {
    await sleep(500);
    error = await testIdText(page, 'override-error');
    if (error) break;
    const now = (await readRows(page)).find((r) => r.item === item && r.unit === unit);
    if (now?.status === status) break;
  }
  const rows = await resultRows(page);
  return { error, row: rows.find((r) => r.item === item && r.unit === unit) ?? null };
}

/** exactly n code points (Thai, vowels / tone marks count 1 each) */
const reasonOf = (n: number) => textOfLength(n);

// ---------------------------------------------------------------------------------------------------------------
// Tests

test.describe.configure({ mode: 'serial' });

test.beforeAll(() => {
  console.log(`[conformance] problem ${problem.id} ${problem.name} · track ${problem.track} · ${problem.itemKind} · ${BASE_URL}`);
});

test('V1 health · 4 logins · wrong password · normal item OK', async ({ browser, request }) => {
  const h = await health(request);
  expect(h.status, '/api/health status').toBe(200);
  expect(h.body).toEqual(expect.objectContaining({ status: 'ok' }));

  for (const user of ['staff1', 'staff2', 'reviewer1', 'admin1'] as const) {
    const s = await login(browser, user);
    const stamp = await testIdText(s.page, 'build-stamp');
    expect(stamp, `build-stamp after ${user} login`).not.toBe('');
    expect(stamp).toContain('mock');
    if (STUDENT_TAG) expect(stamp).toContain(STUDENT_TAG);
    await closeAll(s);
  }

  for (const [user, pw] of [['staff1', 'Hw-test-pass-wrong'], ['nobody9', 'Hw-test-pass']]) {
    const { context, page } = await openLogin(browser);
    await fillLogin(page, user, pw);
    await expect(page.getByTestId('login-error')).toHaveText(/\S/);
    expect(new URL(page.url()).pathname).toMatch(/^\/login/);
    expect((await isDenied(page, '/results')).denied, `${user} with a wrong password reached /results`).toBe(true);
    await context.close();
  }

  await resetAll(request);
  const s = await login(browser, 'staff1');
  const items = makeItems('OK', 1, 'v1');
  const r = await submitBatch(s.page, items);
  expect(r.accepted, `submit: HTTP ${r.status} ${r.error}`).toBe(true);
  const rows = await waitFinal(s.page, 1, 60_000);
  expect(compareStatuses(rows, items)).toEqual([]);
  await closeAll(s);
});

for (const [v, rule] of [['V2', 'R1'], ['V3', 'R2'], ['V4', 'R3'], ['V5', 'R4']]) {
  test(`${v} ${rule} edge values (adapter boundaryCases)`, async ({ browser, request }) => {
    test.skip(!problem.boundaryCases.some((c) => c.rule === rule), `problem ${problem.id} has no ${rule} cases`);
    expect(await checkCases({ browser, request }, rule)).toEqual([]);
  });
}

test('V6 G7 several conditions → most important status', async ({ browser, request }) => {
  expect(await checkCases({ browser, request }, 'G7')).toEqual([]);
});

test('V7 G1 batch 30 / 31 · G2 item at the limit / over', async ({ browser, request }) => {
  test.setTimeout(600_000);
  expect(await checkG1G2({ browser, request })).toEqual([]);
});

test('V8 G3 urgent 5 accepted · 6 rejected · data-urgent', async ({ browser, request }) => {
  expect(await checkG3({ browser, request })).toEqual([]);
});

test('V9 G4 urgent 4 : normal 1 by data-seq', async ({ browser, request }) => {
  expect(await checkG4({ browser, request })).toEqual([]);
});

test('V10 G5 fail2 → 3 attempts OK · poison → ERROR 3 attempts', async ({ browser, request }) => {
  expect(await checkG5({ browser, request })).toEqual([]);
});

test('V11 G6 200 pending accepted · 201 → 429 Retry-After 60 · urgent accepted', async ({ browser, request }) => {
  test.setTimeout(600_000);
  expect(await checkG6({ browser, request })).toEqual([]);
});

test('V12 G8 override: reviewer only · reason 9 / 10 / 11 · original status kept', async ({ browser, request }) => {
  await resetAll(request);
  const staff = await login(browser, 'staff1');
  const rev = await login(browser, 'reviewer1');
  try {
    const items = makeItems('OK', 4, 'v12');
    const r = await submitBatch(staff.page, items);
    expect(r.accepted, `submit: HTTP ${r.status} ${r.error}`).toBe(true);
    await waitFinal(staff.page, 4, 60_000);
    expect(await staff.page.getByTestId('override-open').count(), 'override-open visible to staff1').toBe(0);
    const sel = (k: string) => `[data-item="${k}"]`;

    // 9 characters (and 9 surrounded by spaces) → rejected, nothing changes
    for (const reason of [reasonOf(9), `   ${reasonOf(9)}   `]) {
      const o = await override(rev.page, sel(items[0].key), 'WARN', reason);
      expect(o.error, `reason "${reason}" (9 characters after trim) must show override-error`).not.toBe('');
      expect(o.row?.status, 'status after a rejected override').toBe('OK');
    }
    // 10 → accepted · 11 → accepted · original status kept
    const o10 = await override(rev.page, sel(items[0].key), 'WARN', reasonOf(10));
    expect(o10.error, 'reason of 10 characters rejected').toBe('');
    expect(o10.row?.status).toBe('WARN');
    expect(o10.row?.originalStatus).toBe('OK');
    const o11 = await override(rev.page, sel(items[1].key), 'ALERT', reasonOf(11));
    expect(o11.error, 'reason of 11 characters rejected').toBe('');
    expect(o11.row?.status).toBe('ALERT');
    expect(o11.row?.originalStatus).toBe('OK');

    // permission: the reviewer's own request replayed with staff1's session must not change the row
    await rev.page.goto('/results');
    const target = rev.page.locator(`[data-testid="result-row"]${sel(items[2].key)}`).first();
    const captured = await captureWrite(rev.page, async () => {
      await target.getByTestId('override-open').click();
      await rev.page.getByTestId('override-status').selectOption('WARN');
      await rev.page.getByTestId('override-reason').fill(reasonOf(12));
      await rev.page.getByTestId('override-submit').click();
    });
    expect(captured, 'override-submit sent no request').not.toBeNull();
    const st = await replay(staff.context, captured!);
    const after = (await resultRows(rev.page)).find((x) => x.item === items[2].key);
    expect(after?.status, `override replayed as staff1 (HTTP ${st}) changed the row`).toBe('OK');
    const rt = await replay(rev.context, captured!);
    const check = (await resultRows(rev.page)).find((x) => x.item === items[2].key);
    note(`override replay: staff1 HTTP ${st} · reviewer HTTP ${rt} → ${check?.status} (${check?.status === 'WARN' ? 'replay valid' : 'replay inconclusive'})`);
  } finally {
    await closeAll(staff, rev);
  }
});

test('V13 (1) G9 G10 ok_rate and red at 3 edge values · INVALID / ERROR not counted · follows override', async ({ browser, request }) => {
  test.setTimeout(900_000);
  const T = problem.redBelowTenths;
  const [below, at, above] = [T - 1, T, T + 1].map((t) => countsForRate(t)!);
  const warn = caseWithStatus('WARN').expect === 'WARN' ? 'WARN' : 'ALERT';
  const staff1 = await login(browser, 'staff1');
  const staff2 = await login(browser, 'staff2');
  const rev = await login(browser, 'reviewer1');
  const expectRow = (rows: Awaited<ReturnType<typeof reportRows>>, unit: string, c: { ok: number; others: number; invalid?: number; error?: number }) => {
    const r = rows.find((x) => x.unit === unit);
    expect(r, `report-row ${unit}`).toBeTruthy();
    const tenths = okRateTenths(c.ok, c.others, 0);
    const label = `${unit} ${c.ok} OK + ${c.others} ${warn} + ${c.invalid ?? 0} INVALID + ${c.error ?? 0} ERROR`;
    expect({
      okRate: r!.okRate,
      alert: r!.alert,
      total: r!.total,
      nOk: r!.nOk,
      nWarn: r!.nWarn,
      nAlert: r!.nAlert,
      nInvalid: r!.nInvalid,
      nError: r!.nError,
    }, label).toEqual({
      okRate: formatTenths(tenths),
      alert: isRed(tenths, T) ? 'red' : 'none',
      total: String(c.ok + c.others + (c.invalid ?? 0) + (c.error ?? 0)),
      nOk: String(c.ok),
      nWarn: String(warn === 'WARN' ? c.others : 0),
      nAlert: String(warn === 'ALERT' ? c.others : 0),
      nInvalid: String(c.invalid ?? 0),
      nError: String(c.error ?? 0),
    });
  };
  const fill = async (s: Session, c: { ok: number; others: number }, tag: string, extra: Item[] = []) => {
    await submitAll(s.page, [...makeItems('OK', c.ok, `${tag}o`), ...makeItems(warn, c.others, `${tag}w`)]);
    if (extra.length) await submitAll(s.page, batchOf(extra));
  };
  try {
    // round 1: U1 just below the threshold (+ 2 INVALID + 1 ERROR, not counted) · U2 exactly at it
    await resetAll(request);
    await fill(staff1, below, 'b', [...makeItems('INVALID', 2, 'bi'), ...makeItems('OK', 1, 'be', `poison_${RUN}`)]);
    await fill(staff2, at, 'a');
    const n1 = below.ok + below.others + 3 + at.ok + at.others;
    await waitFinal(rev.page, n1, 180_000);
    await rev.page.goto('/report');
    await expect(rev.page.getByTestId('report-date')).toHaveValue(bangkokToday());
    let rows = await reportRows(rev.page);
    expectRow(rows, 'U1', { ...below, invalid: 2, error: 1 });
    expectRow(rows, 'U2', at);

    // override one OK row of U2 to WARN → U2 drops below the threshold
    const o = await override(rev.page, '[data-unit="U2"][data-status="OK"]', 'WARN', reasonOf(12));
    expect(o.error, 'override rejected').toBe('');
    rows = await reportRows(rev.page);
    const r2 = rows.find((x) => x.unit === 'U2')!;
    const t2 = okRateTenths(at.ok - 1, at.others + 1, 0);
    expect({ okRate: r2.okRate, alert: r2.alert, nOk: r2.nOk }, 'U2 after override OK → WARN').toEqual({
      okRate: formatTenths(t2),
      alert: isRed(t2, T) ? 'red' : 'none',
      nOk: String(at.ok - 1),
    });

    // round 2: U1 just above the threshold
    await resetAll(request);
    await fill(staff1, above, 'c');
    await waitFinal(rev.page, above.ok + above.others, 180_000);
    rows = await reportRows(rev.page);
    expectRow(rows, 'U1', above);
  } finally {
    await closeAll(staff1, staff2, rev);
  }
});

test('V13 (2) G11 CSV columns and numbers match report-row', async ({ browser, request }) => {
  await resetAll(request);
  const staff1 = await login(browser, 'staff1');
  const staff2 = await login(browser, 'staff2');
  const rev = await login(browser, 'reviewer1');
  try {
    await submitAll(staff1.page, batchOf(makeItems('OK', 3, 'co'), makeItems('WARN', 1, 'cw'), makeItems('INVALID', 1, 'ci')));
    await submitAll(staff2.page, batchOf(makeItems('OK', 2, 'do'), makeItems('WARN', 2, 'dw')));
    await waitFinal(rev.page, 9, 90_000);
    const rows = await reportRows(rev.page);
    const date = await rev.page.getByTestId('report-date').inputValue();
    expect(date).toBe(bangkokToday());
    const csv = (await reportCsvText(rev.page)).replace(/^﻿/, '');
    const lines = csv.split(/\r?\n/).filter((l) => l.trim() !== '');
    expect(lines[0], 'CSV header').toBe(CSV_COLUMNS.join(','));
    const data = lines.slice(1).map((l) => l.split(','));
    for (const r of rows) {
      const line = data.find((f) => f[1] === r.unit);
      expect(line, `CSV line for ${r.unit}`).toBeTruthy();
      expect(line, `CSV ${r.unit} vs report-row`).toEqual([date, r.unit, r.total, r.nOk, r.nWarn, r.nAlert, r.nInvalid, r.nError, r.okRate]);
    }
    for (const u of ['U1', 'U2']) expect(rows.some((r) => r.unit === u), `report-row ${u}`).toBe(true);
    expect(rows.find((r) => r.unit === 'U1')?.total).toBe('5');
  } finally {
    await closeAll(staff1, staff2, rev);
  }
});

test('V14 G12 staff2 cannot see U1 · admin1 cannot submit / override · staff1 cannot open /telemetry', async ({ browser, request }) => {
  await resetAll(request);
  const staff1 = await login(browser, 'staff1');
  const staff2 = await login(browser, 'staff2');
  const admin = await login(browser, 'admin1');
  const rev = await login(browser, 'reviewer1');
  try {
    await submitAll(staff1.page, makeItems('OK', 2, 'u1'));
    await submitAll(staff2.page, makeItems('OK', 2, 'u2'));
    await waitFinal(rev.page, 4, 60_000);
    const seen2 = await resultRows(staff2.page);
    expect(seen2.filter((r) => r.unit === 'U1').length, 'U1 rows visible to staff2').toBe(0);
    expect(seen2.length, 'own U2 rows visible to staff2').toBe(2);
    const seen1 = await resultRows(staff1.page);
    expect(seen1.filter((r) => r.unit !== 'U1').length, 'other-unit rows visible to staff1').toBe(0);

    const sub = await isDenied(admin.page, '/submit');
    expect(sub.denied, `admin1 /submit: ${sub.how}`).toBe(true);
    const res = await isDenied(admin.page, '/results');
    if (!res.denied) expect(await admin.page.getByTestId('override-open').count(), 'override-open visible to admin1').toBe(0);
    const tel = await isDenied(staff1.page, '/telemetry');
    expect(tel.denied, `staff1 /telemetry: ${tel.how}`).toBe(true);
    const telAdmin = await isDenied(admin.page, '/telemetry');
    expect(telAdmin.denied, 'admin1 must open /telemetry').toBe(false);

    // the submit request of staff1, replayed with admin1's session, must not save an item
    await staff1.page.goto('/submit');
    const one = makeItems('OK', 1, 'adm');
    const capSubmit = await captureWrite(staff1.page, async () => {
      await fillSubmitForm(staff1.page, one, false);
      await staff1.page.getByTestId('submit-send').click();
    });
    expect(capSubmit, 'submit-send sent no request').not.toBeNull();
    const sa = await replay(admin.context, capSubmit!);
    await sleep(500);
    expect((await resultRows(rev.page)).length, `submit replayed as admin1 (HTTP ${sa}) saved an item`).toBe(4);
    const ss = await replay(staff1.context, capSubmit!);
    await sleep(500);
    note(`submit replay: admin1 HTTP ${sa} · staff1 HTTP ${ss} → rows ${(await resultRows(rev.page)).length} (5 = replay valid)`);

    // the reviewer's override request, replayed with admin1's session, must not change the row
    await rev.page.goto('/results');
    const target = rev.page.locator('[data-testid="result-row"][data-unit="U2"][data-status="OK"]').first();
    const item = await target.getAttribute('data-item');
    const capOv = await captureWrite(rev.page, async () => {
      await target.getByTestId('override-open').click();
      await rev.page.getByTestId('override-status').selectOption('ALERT');
      await rev.page.getByTestId('override-reason').fill(reasonOf(12));
      await rev.page.getByTestId('override-submit').click();
    });
    expect(capOv, 'override-submit sent no request').not.toBeNull();
    const oa = await replay(admin.context, capOv!);
    const row = (await resultRows(rev.page)).find((r) => r.unit === 'U2' && r.item === item);
    expect(row?.status, `override replayed as admin1 (HTTP ${oa}) changed the row`).toBe('OK');
  } finally {
    await closeAll(staff1, staff2, admin, rev);
  }
});

test('V15 30 items → 2 upstream-rows with data-count > 0 · nginx_access.log has 2 upstreams', async ({ browser, request }) => {
  await resetAll(request);
  const since = Date.now() - 1000;
  const staff = await login(browser, 'staff1');
  const admin = await login(browser, 'admin1');
  try {
    await submitAll(staff.page, makeItems('OK', 30, 'v15'));
    const rows = await waitFinal(staff.page, 30, 60_000);
    expect(rows.filter((r) => r.status === 'ERROR').map((r) => r.item), 'ERROR rows').toEqual([]);
    for (const r of rows) {
      expect(r.requestId, `${r.item} data-request-id`).toMatch(/^[0-9a-f]{32}$/);
      expect(r.upstream, `${r.item} data-upstream`).not.toBe('');
    }
    const t = await upstreamRows(admin.page);
    note(`telemetry: pending ${t.pending} · ${t.rows.map((r) => `${r.upstream}=${r.count}/${r.state}`).join(' ')}`);
    expect(t.rows.length, 'upstream-row count').toBe(2);
    for (const r of t.rows) {
      expect(r.count, `${r.upstream} data-count`).toBeGreaterThan(0);
      expect(r.state, `${r.upstream} data-state`).toBe('up');
    }
    expect(t.rows.reduce((a, r) => a + r.count, 0), 'sum of data-count = answers since reset').toBe(30);
    expect(new Set(t.rows.map((r) => r.upstream))).toEqual(new Set(rows.map((r) => r.upstream)));
    expect(t.pending.replace(/\D/g, ''), 'telemetry-pending after the batch').toBe('0');

    await sleep(1000); // nginx flushes the access log line on request end
    const lines = nginxLogSince(since);
    expect(lines.length, `nginx_access.log lines since the test started`).toBeGreaterThanOrEqual(30);
    const addrs = new Set(lines.flatMap((f) => f[2].split(',').map((a) => a.trim())).filter((a) => a && a !== '-'));
    expect([...addrs].length, `upstream addresses in nginx_access.log: ${[...addrs].join(' ')}`).toBeGreaterThanOrEqual(2);
    for (const f of lines.slice(-30)) {
      expect(f[0], 'log $request_id').toMatch(/^[0-9a-f]{32}$/);
      if (STUDENT_TAG) expect(f[f.length - 1], 'log tag field').toBe(STUDENT_TAG);
    }
  } finally {
    await closeAll(staff, admin);
  }
});

test('V16 docker compose stop mock-ai-1 → 20 items all final, none ERROR', async ({ browser, request }) => {
  test.setTimeout(600_000);
  await resetAll(request);
  const staff = await login(browser, 'staff1');
  try {
    compose(['stop', 'mock-ai-1']);
    await sleep(10_000);
    const cases = itemsFromCases(problem.boundaryCases.filter((c) => c.rule !== 'MOCK'), problem).slice(0, 15);
    const items = batchOf(cases, makeItems('OK', 20 - cases.length, 'v16'));
    const r = await submitBatch(staff.page, items);
    expect(r.accepted, `submit: HTTP ${r.status} ${r.error}`).toBe(true);
    const rows = await waitFinal(staff.page, 20, 120_000);
    expect(rows.length).toBe(20);
    expect(rows.filter((x) => !FINAL.includes(x.status) || x.status === 'ERROR').map((x) => `${x.item}=${x.status}`)).toEqual([]);
    expect(compareStatuses(rows, items)).toEqual([]);
  } finally {
    compose(['start', 'mock-ai-1']);
    await closeAll(staff);
    await sleep(3000);
  }
});

// Problem-specific batch detail page (p06 §4 "หน้ารายละเอียดของชุดงาน", §9 TC-SUM-1): only when the adapter sets batchTop.
async function readBatchSummary(page: Page, timeoutMs = 90_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const box = page.getByTestId('batch-summary');
    await box.waitFor({ state: 'visible', timeout: 30_000 });
    const pending = Number(await box.getAttribute('data-n-pending'));
    if (pending === 0 || Date.now() > end) {
      const counts: Record<string, number> = {};
      for (const st of ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR', 'PENDING'])
        counts[st] = Number(await page.locator(`[data-testid="batch-count"][data-status="${st}"]`).getAttribute('data-count'));
      const top = await page.$$eval('[data-testid="batch-top"]', (els) =>
        els.map((e) => ({
          item: e.getAttribute('data-item') ?? '',
          seq: Number(e.getAttribute('data-seq')),
          score: Number(e.getAttribute('data-score')),
          text: e.querySelector('[data-testid="batch-top-text"]')?.textContent ?? '',
        })),
      );
      return { counts, top, summaryText: (await box.textContent()) ?? '' };
    }
    await sleep(1000);
    await page.reload();
  }
}

test('V18 batch-summary: counts per status + top 3 summaries (06 TC-SUM-1)', async ({ browser, request }) => {
  test.skip(!problem.batchTop, `problem ${problem.id} has no batch detail page rule`);
  await resetAll(request);
  const s = await login(browser, 'staff1');
  try {
    const items = itemsFromCases(
      ['p10', 'p45', 'p72', 'p90'].map((p) => ({ rule: 'SUM', input: `${p}_sum${RUN}.png`, expect: 'OK' as const })),
    );
    const r = await submitBatch(s.page, items);
    expect(r.accepted, `submit: HTTP ${r.status} ${r.error}`).toBe(true);
    const link = s.page.getByTestId('submit-batch-link');
    const href = await link.getAttribute('href');
    expect(href, 'submit-batch-link').toMatch(/^\/batch\/\d+$/);
    await s.page.goto(href!);
    const b = await readBatchSummary(s.page);
    expect(b.counts).toEqual({ OK: 1, WARN: 1, ALERT: 2, INVALID: 0, ERROR: 0, PENDING: 0 });
    expect(b.top.map((t) => t.text)).toEqual(['สรุปจำลอง p90', 'สรุปจำลอง p72', 'สรุปจำลอง p45']);
    for (const t of ['สรุปจำลอง p90', 'สรุปจำลอง p72', 'สรุปจำลอง p45']) expect(b.summaryText).toContain(t);
    // the same page is reachable from /results (data-testid batch-link of a row of this batch)
    await s.page.goto('/results');
    expect(await s.page.locator(`[data-testid="batch-link"][href="${href}"]`).count()).toBeGreaterThan(0);

    // ties on p_pct: data-seq ascending
    const tie = itemsFromCases(
      ['p72', 'p72', 'p90', 'p72', 'p10'].map((p) => ({ rule: 'SUM', input: `${p}_tie${RUN}.png`, expect: 'OK' as const })),
    );
    const r2 = await submitBatch(s.page, tie);
    expect(r2.accepted, `submit: HTTP ${r2.status} ${r2.error}`).toBe(true);
    await s.page.goto((await s.page.getByTestId('submit-batch-link').getAttribute('href'))!);
    const b2 = await readBatchSummary(s.page);
    expect(b2.top.map((t) => t.score)).toEqual([90, 72, 72]);
    expect(b2.top[1].seq, 'tie: smaller data-seq first').toBeLessThan(b2.top[2].seq);
    const rows = await waitFinal(s.page, 5, 60_000, (row) => row.item.includes(`_tie${RUN}`));
    const p72seqs = rows.filter((row) => row.item.startsWith('p72')).map((row) => Number(row.seq)).sort((a, z) => a - z);
    expect([b2.top[1].seq, b2.top[2].seq]).toEqual(p72seqs.slice(0, 2));
  } finally {
    await closeAll(s);
  }
});

test('V17 BUG_MODE=1 → at least 3 rules (R1–R4, G3–G6) fail', async ({ browser, request }) => {
  test.setTimeout(3_600_000);
  const mode = process.env.V17_MODE || 'switch';
  test.skip(mode === 'skip', 'V17_MODE=skip');
  const override = path.join(__dirname, '.tmp', 'bug-mode.compose.yml');
  if (mode === 'switch') {
    mkdirSync(path.dirname(override), { recursive: true });
    writeFileSync(override, 'services:\n  web:\n    environment:\n      BUG_MODE: "1"\n');
    compose(['up', '-d', '--no-deps', '--no-build', 'web'], [override]);
    await sleep(3000);
    await waitHealthy(request, 600_000);
  }
  try {
    const failed: string[] = [];
    for (const [rule, fn] of RULE_CHECKS) {
      let problems: string[];
      try {
        problems = await fn({ browser, request });
      } catch (e) {
        problems = [`check stopped: ${(e as Error).message.split('\n')[0]}`];
      }
      if (problems.length) failed.push(rule);
      note(`BUG_MODE=1 ${rule}: ${problems.length ? 'FAIL · ' + problems.join(' | ') : 'pass'}`);
    }
    console.log(`[V17] rules failing with BUG_MODE=1: ${failed.join(' ') || 'none'}`);
    expect(failed.length, `rules failing with BUG_MODE=1: ${failed.join(' ') || 'none'}`).toBeGreaterThanOrEqual(3);
  } finally {
    if (mode === 'switch') {
      compose(['up', '-d', '--no-deps', '--no-build', 'web']);
      await sleep(3000);
      await waitHealthy(request, 600_000);
      await resetAll(request).catch(() => undefined);
    }
  }
});
