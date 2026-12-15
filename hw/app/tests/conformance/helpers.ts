// Helpers for the V1–V17 conformance tests: config, test API, login, submit through the UI (capturing the HTTP
// answer of the submit request so G6's 429 + Retry-After can be checked whatever the API path is), reading
// result-row / report-row / upstream-row attributes, and docker compose for V16 / V17.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { APIRequestContext, Browser, BrowserContext, Page, Request as PwRequest } from '@playwright/test';
import type { Item } from './fixtures';

// ---------------------------------------------------------------------------------------------------------------
// Config (env overrides for CI)

export const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3430';
export const APP_DIR = path.resolve(process.env.HW_APP_DIR || path.join(__dirname, '..', '..'));
export const PASSWORD = 'Hw-test-pass';
export const FINAL = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'];

/** KEY=value pairs of app/.env (the running stack's values), {} when missing */
export function dotEnv(): Record<string, string> {
  const file = path.join(APP_DIR, '.env');
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trimStart().startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export const TEST_KEY = process.env.TEST_KEY || dotEnv().TEST_KEY || 'hw-test-key';
export const STUDENT_TAG = process.env.STUDENT_TAG || dotEnv().STUDENT_TAG || '';
export const NGINX_ACCESS_LOG = process.env.NGINX_ACCESS_LOG || path.join(APP_DIR, 'logs', 'nginx_access.log');

export const USERS = {
  staff1: { role: 'submitter', unit: 'U1' },
  staff2: { role: 'submitter', unit: 'U2' },
  reviewer1: { role: 'reviewer', unit: null },
  admin1: { role: 'admin', unit: null },
} as const;
export type UserName = keyof typeof USERS;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** today as YYYY-MM-DD in Asia/Bangkok (G9 day of an item, default of report-date) */
export function bangkokToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

// ---------------------------------------------------------------------------------------------------------------
// Health + test API

export async function health(request: APIRequestContext): Promise<{ status: number; body: unknown }> {
  try {
    const r = await request.get(`${BASE_URL}/api/health`, { timeout: 5000 });
    let body: unknown = null;
    try {
      body = await r.json();
    } catch {
      /* not JSON */
    }
    return { status: r.status(), body };
  } catch {
    return { status: 0, body: null };
  }
}

export async function waitHealthy(request: APIRequestContext, timeoutMs = 600_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  let last = { status: 0, body: null as unknown };
  while (Date.now() < end) {
    last = await health(request);
    if (last.status === 200 && (last.body as { status?: string } | null)?.status === 'ok') return;
    await sleep(2000);
  }
  throw new Error(`/api/health not 200 {"status":"ok"} in ${timeoutMs / 1000} s (last ${last.status})`);
}

async function testApi(request: APIRequestContext, p: string, data?: unknown): Promise<void> {
  const r = await request.post(`${BASE_URL}${p}`, { headers: { 'X-Test-Key': TEST_KEY }, data: data ?? {} });
  if (!r.ok()) throw new Error(`POST ${p} → ${r.status()} ${await r.text().catch(() => '')}`);
}

/** POST /api/test/reset: clear items/results/reports/telemetry, dispatcher running, seq back to 0 */
export const resetAll = (request: APIRequestContext) => testApi(request, '/api/test/reset');
/** POST /api/test/dispatcher {"paused": …} */
export const setPaused = (request: APIRequestContext, paused: boolean) =>
  testApi(request, '/api/test/dispatcher', { paused });

// ---------------------------------------------------------------------------------------------------------------
// Login

export interface Session {
  user: UserName;
  context: BrowserContext;
  page: Page;
}

/** brief D4: a video per browser context (960 × 540 webm), listed as a `video` attachment of the running test so
 *  dashboard/tc_gifs.mjs finds it in results.json. PW_VIDEO=off turns it off; outside a test it is off. */
const VIDEO_SIZE = { width: 960, height: 540 };
function videoDir(): string | undefined {
  if (process.env.PW_VIDEO === 'off') return undefined;
  try {
    return path.join(test.info().outputDir, 'videos');
  } catch {
    return undefined; // not inside a test (e.g. global setup)
  }
}

export async function openLogin(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const dir = videoDir();
  const context = await browser.newContext({
    baseURL: BASE_URL,
    ...(dir ? { recordVideo: { dir, size: VIDEO_SIZE } } : {}),
  });
  const page = await context.newPage();
  const video = dir ? page.video() : null;
  // the file is complete once the context closes; Playwright's own `video` option attaches it the same way
  if (video) test.info().attachments.push({ name: 'video', contentType: 'video/webm', path: await video.path() });
  await page.goto('/login');
  return { context, page };
}

export async function fillLogin(page: Page, user: string, password: string): Promise<void> {
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
}

export async function login(browser: Browser, user: UserName): Promise<Session> {
  const { context, page } = await openLogin(browser);
  await fillLogin(page, user, PASSWORD);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
  return { user, context, page };
}

export async function closeAll(...sessions: (Session | undefined)[]): Promise<void> {
  for (const s of sessions) await s?.context.close().catch(() => undefined);
}

/** visible text of all elements with this test id (no waiting), joined and trimmed */
export async function testIdText(page: Page, id: string): Promise<string> {
  const texts = await page.getByTestId(id).allTextContents().catch(() => [] as string[]);
  return texts.join(' ').trim();
}

/** true when the user may not use the page: HTTP 401/403 or sent back to /login */
export async function isDenied(page: Page, p: string): Promise<{ denied: boolean; how: string }> {
  const resp = await page.goto(p).catch(() => null);
  await page.waitForLoadState('domcontentloaded').catch(() => undefined);
  const status = resp?.status() ?? 0;
  const at = new URL(page.url()).pathname;
  if (status === 401 || status === 403) return { denied: true, how: `HTTP ${status}` };
  if (at.startsWith('/login')) return { denied: true, how: 'redirect /login' };
  return { denied: false, how: `HTTP ${status} at ${at}` };
}

// ---------------------------------------------------------------------------------------------------------------
// Submit through the UI

export interface SubmitResult {
  accepted: boolean;
  /** HTTP status of the submit request (0 = the page sent no request, e.g. rejected in the browser) */
  status: number;
  retryAfter: string | null;
  error: string;
  url: string;
}

const sameOrigin = (u: string) => u.startsWith(BASE_URL);
const isSubmitRequest = (r: PwRequest) =>
  r.method() !== 'GET' && r.method() !== 'HEAD' && sameOrigin(r.url()) && !r.url().includes('/_next/static');

/** put the items into the submit form (files or one text per line) and tick / untick urgent */
export async function fillSubmitForm(page: Page, items: Item[], urgent: boolean): Promise<void> {
  if (new URL(page.url()).pathname !== '/submit') await page.goto('/submit');
  if (items.some((i) => i.file)) await page.getByTestId('submit-files').setInputFiles(items.map((i) => i.file!));
  else await page.getByTestId('submit-text').fill(items.map((i) => i.text ?? '').join('\n'));
  await page.getByTestId('submit-urgent').setChecked(urgent);
}

/** one batch through /submit; accepted = HTTP < 400 and no text in submit-error */
export async function submitBatch(page: Page, items: Item[], urgent = false): Promise<SubmitResult> {
  await page.goto('/submit');
  await fillSubmitForm(page, items, urgent);
  const respP = page.waitForResponse((r) => isSubmitRequest(r.request()), { timeout: 60_000 }).catch(() => null);
  const errorP = page
    .getByTestId('submit-error')
    .filter({ hasText: /\S/ })
    .first()
    .waitFor({ state: 'visible', timeout: 60_000 })
    .then(() => 'error' as const)
    .catch(() => null);
  await page.getByTestId('submit-send').click();
  const first = await Promise.race([respP, errorP]);
  const resp = first === 'error' ? await Promise.race([respP, sleep(1500).then(() => null)]) : first;
  await sleep(400); // let the page render the answer
  const error = await testIdText(page, 'submit-error');
  const status = resp?.status() ?? 0;
  const retryAfter = resp ? ((await resp.allHeaders())['retry-after'] ?? null) : null;
  return { accepted: resp !== null && status < 400 && error === '', status, retryAfter, error, url: resp?.url() ?? '' };
}

/** submit many items in batches of ≤ 30; every batch must be accepted */
export async function submitAll(page: Page, items: Item[], urgent = false, batch = 30): Promise<void> {
  for (let i = 0; i < items.length; i += batch) {
    const r = await submitBatch(page, items.slice(i, i + batch), urgent);
    if (!r.accepted)
      throw new Error(`batch ${i / batch + 1} (${Math.min(batch, items.length - i)} items) rejected: HTTP ${r.status} ${r.error}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Results

export interface Row {
  item: string;
  unit: string;
  urgent: string;
  status: string;
  originalStatus: string;
  seq: string;
  attempts: string;
  upstream: string;
  requestId: string;
}

export async function readRows(page: Page): Promise<Row[]> {
  return page.$$eval('[data-testid="result-row"]', (els) =>
    els.map((e) => ({
      item: e.getAttribute('data-item') ?? '',
      unit: e.getAttribute('data-unit') ?? '',
      urgent: e.getAttribute('data-urgent') ?? '',
      status: e.getAttribute('data-status') ?? '',
      originalStatus: e.getAttribute('data-original-status') ?? '',
      seq: e.getAttribute('data-seq') ?? '',
      attempts: e.getAttribute('data-attempts') ?? '',
      upstream: e.getAttribute('data-upstream') ?? '',
      requestId: e.getAttribute('data-request-id') ?? '',
    })),
  );
}

/** /results rows now (fresh load) */
export async function resultRows(page: Page): Promise<Row[]> {
  await page.goto('/results');
  return readRows(page);
}

/** reload /results until ≥ n rows (optionally filtered) all have a final status */
export async function waitFinal(page: Page, n: number, timeoutMs = 90_000, filter?: (r: Row) => boolean): Promise<Row[]> {
  const end = Date.now() + timeoutMs;
  let rows: Row[] = [];
  for (;;) {
    rows = (await resultRows(page)).filter(filter ?? (() => true));
    if (rows.length >= n && rows.every((r) => FINAL.includes(r.status))) return rows;
    if (Date.now() > end) break;
    await sleep(1000);
  }
  const waiting = rows.filter((r) => !FINAL.includes(r.status)).map((r) => `${r.item}=${r.status}`);
  throw new Error(`waited ${timeoutMs / 1000} s: ${rows.length}/${n} rows, not final: ${waiting.slice(0, 10).join(' ')}`);
}

/** expected vs data-status per item key; returns the mismatches */
export function compareStatuses(rows: Row[], items: Item[]): string[] {
  const problems: string[] = [];
  for (const it of items) {
    const found = rows.filter((r) => r.item === it.key);
    if (found.length !== 1) problems.push(`${it.label} [${it.key}]: ${found.length} rows with data-item`);
    else if (found[0].status !== it.expect)
      problems.push(`${it.label} [${it.key}]: expected ${it.expect}, got ${found[0].status}`);
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------
// Capturing a write request so it can be replayed with another user's session (G12 / G8 permission checks)

export interface CapturedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Buffer | null;
}

/**
 * Run `action` on the page while the first non-GET same-origin request is captured and NOT sent (aborted), so the
 * same request can be replayed later with other sessions.
 */
export async function captureWrite(page: Page, action: () => Promise<void>): Promise<CapturedRequest | null> {
  let captured: CapturedRequest | null = null;
  const handler = async (route: import('@playwright/test').Route) => {
    const r = route.request();
    if (!captured && isSubmitRequest(r)) {
      const headers = { ...(await r.allHeaders()) };
      for (const h of Object.keys(headers))
        if (/^(cookie|host|content-length|connection|origin|referer)$/i.test(h) || h.startsWith(':')) delete headers[h];
      captured = { url: r.url(), method: r.method(), headers, body: r.postDataBuffer() };
      await route.abort();
    } else await route.continue();
  };
  await page.route('**/*', handler);
  try {
    await action();
    const end = Date.now() + 10_000;
    while (!captured && Date.now() < end) await sleep(100);
  } finally {
    await page.unroute('**/*', handler);
  }
  return captured;
}

export async function replay(context: BrowserContext, req: CapturedRequest): Promise<number> {
  const r = await context.request.fetch(req.url, {
    method: req.method,
    headers: { ...req.headers, origin: BASE_URL, referer: BASE_URL + '/' },
    data: req.body ?? undefined,
    maxRedirects: 0,
    failOnStatusCode: false,
  });
  return r.status();
}

// ---------------------------------------------------------------------------------------------------------------
// Report + telemetry

export interface ReportRowAttrs {
  unit: string;
  okRate: string;
  alert: string;
  total: string;
  nOk: string;
  nWarn: string;
  nAlert: string;
  nInvalid: string;
  nError: string;
}

export async function reportRows(page: Page, date?: string): Promise<ReportRowAttrs[]> {
  await page.goto('/report');
  if (date) {
    await page.getByTestId('report-date').fill(date);
    await page.getByTestId('report-date').dispatchEvent('change');
    await sleep(800);
  }
  await page.getByTestId('report-row').first().waitFor({ timeout: 15_000 });
  return page.$$eval('[data-testid="report-row"]', (els) =>
    els.map((e) => ({
      unit: e.getAttribute('data-unit') ?? '',
      okRate: e.getAttribute('data-ok-rate') ?? '',
      alert: e.getAttribute('data-alert') ?? '',
      total: e.getAttribute('data-total') ?? '',
      nOk: e.getAttribute('data-n-ok') ?? '',
      nWarn: e.getAttribute('data-n-warn') ?? '',
      nAlert: e.getAttribute('data-n-alert') ?? '',
      nInvalid: e.getAttribute('data-n-invalid') ?? '',
      nError: e.getAttribute('data-n-error') ?? '',
    })),
  );
}

/** CSV text behind report-export-csv (download event, or the link's href fetched with the session) */
export async function reportCsvText(page: Page): Promise<string> {
  const btn = page.getByTestId('report-export-csv');
  const dl = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null);
  const href = await btn.getAttribute('href').catch(() => null);
  if (href && !href.startsWith('blob:') && !href.startsWith('data:')) {
    const r = await page.context().request.get(new URL(href, page.url()).toString());
    if (r.ok()) return r.text();
  }
  await btn.click();
  const d = await dl;
  if (!d) throw new Error('report-export-csv gave no download');
  const p = await d.path();
  return readFileSync(p, 'utf8');
}

export interface UpstreamRow {
  upstream: string;
  state: string;
  count: number;
}

export async function upstreamRows(page: Page): Promise<{ pending: string; rows: UpstreamRow[] }> {
  await page.goto('/telemetry');
  await page.getByTestId('telemetry-pending').waitFor({ timeout: 15_000 });
  const pending = (await page.getByTestId('telemetry-pending').textContent())?.trim() ?? '';
  const rows = await page.$$eval('[data-testid="upstream-row"]', (els) =>
    els.map((e) => ({
      upstream: e.getAttribute('data-upstream') ?? '',
      state: e.getAttribute('data-state') ?? '',
      count: Number(e.getAttribute('data-count') ?? 'NaN'),
    })),
  );
  return { pending, rows };
}

// ---------------------------------------------------------------------------------------------------------------
// docker compose (V16 / V17); COMPOSE_PROJECT_NAME / COMPOSE_FILE from the environment are honoured by docker

export function compose(args: string[], extraFiles: string[] = []): string {
  const files = (process.env.COMPOSE_FILE ? process.env.COMPOSE_FILE.split(path.delimiter) : ['docker-compose.yml'])
    .concat(extraFiles)
    .flatMap((f) => ['-f', path.resolve(APP_DIR, f)]);
  return execFileSync('docker', ['compose', '--project-directory', APP_DIR, ...files, ...args], {
    cwd: APP_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 900_000,
  });
}

/** the nginx access log lines written at or after `sinceMs` (field 2 = $msec) */
export function nginxLogSince(sinceMs: number): string[][] {
  if (!existsSync(NGINX_ACCESS_LOG)) return [];
  return readFileSync(NGINX_ACCESS_LOG, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => l.split('|'))
    .filter((f) => f.length >= 9 && Number(f[1]) * 1000 >= sinceMs);
}
