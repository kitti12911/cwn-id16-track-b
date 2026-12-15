#!/usr/bin/env node
// Timelapse capture (brief "ขั้นที่ 4", SPEC section 8). Runs on the Mac next to server.mjs.
//
// Every 20 s (on a fixed grid from the start, so frames stay 20 s ± 5 s apart, K15):
//  (b) screenshot the dashboard (1280x720, JPEG q70) -> $DASH_WORK/frames/train_0001.jpg … / eval_0001.jpg …
//      and scp it at once to the box: ~/evidence/evidence/live/timelapse/frames/
//  (a) then reload https://cloud.vast.ai/instances/ with the Playwright storage state at $VAST_STATE (a path OUTSIDE the
//      repo), inject CSS that blurs email, balance/credit and API keys, screenshot -> $DASH_WORK/vast/latest.jpg
//      (panel 1 of the dashboard, so every frame shows a Vast.ai shot at most ~20 s old).
// The frame is taken first, exactly on the grid; the slow Vast.ai page load never shifts the frame times.
// Frames are taken only while the phase (from the dashboard's stats JSON) is `train` or `eval`; the phase picks
// the name. Numbering continues from the frames already in $DASH_WORK/frames (restart-safe).
//
//   export VAST_STATE=~/.config/cwn/vast-state.json      # once: node capture.mjs --login
//   export BOX="root@ssh4.vast.ai" BOX_PORT=12345         # same as your ssh command
//   node server.mjs &  node capture.mjs
//   node capture.mjs --demo --no-scp --once              # offline test against `node server.mjs --demo`
//
// Options: --phase train|eval (force the name, ignore the stats phase) · --interval 20 · --once · --no-vast ·
//          --no-scp · --check-vast (one blurred Vast.ai shot, then exit: look at it before you start) ·
//          --login (opens a browser, you sign in to Vast.ai, the storage state is saved to $VAST_STATE) ·
//          --headed · --demo (= --no-vast; frames still named from the demo phase)
// Env: DASH_URL (http://127.0.0.1:3440/) · DASH_WORK (~/hw-dashboard) · VAST_STATE · BOX · BOX_PORT · BOX_KEY
//      (ssh identity file) · BOX_DIR (~/evidence/evidence/live/timelapse/frames) · VAST_BLUR (extra CSS selectors)
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// the git repository that holds app/ (else app/ itself): nothing private may be written inside it
const REPO_ROOT = (() => {
  for (let d = HERE; d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) return d;
  return path.resolve(HERE, '..');
})();
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
};
const expand = (p) => (p ? path.resolve(p.replace(/^~(?=$|\/)/, os.homedir())) : p);

const DEMO = flag('--demo');
const ONCE = flag('--once');
const NO_VAST = flag('--no-vast') || DEMO;
const NO_SCP = flag('--no-scp');
const FORCE_PHASE = opt('--phase', null);
const INTERVAL_MS = Number(opt('--interval', 20)) * 1000;
const DASH_URL = process.env.DASH_URL || 'http://127.0.0.1:3440/';
const WORK = expand(process.env.DASH_WORK || '~/hw-dashboard');
const FRAMES = path.join(WORK, 'frames');
const VAST_DIR = path.join(WORK, 'vast');
const VAST_STATE = expand(process.env.VAST_STATE || '');
const VAST_URL = 'https://cloud.vast.ai/instances/';
const BOX = process.env.BOX || '';
const BOX_PORT = process.env.BOX_PORT || '';
const BOX_KEY = expand(process.env.BOX_KEY || '');
const BOX_DIR = process.env.BOX_DIR || '~/evidence/evidence/live/timelapse/frames';
const LOG = path.join(WORK, 'capture.jsonl');
const W = 1280, H = 720, QUALITY = 70, MAX_BYTES = 150 * 1024;
const PHASES = new Set(['train', 'eval']);

// Blur everything private on the Vast.ai page. Class names on cloud.vast.ai change, so this is layered:
// generic CSS selectors + a DOM pass that tags elements by their TEXT (emails, $ balance/credit, long keys).
// The per-hour price, GPU count, label and uptime stay readable (panel 1 must show them).
export const BLUR_CSS = `
  [class*="email" i], [class*="Email"], [data-testid*="email" i], [href^="mailto:"],
  [class*="balance" i], [class*="credit" i], [data-testid*="balance" i], [data-testid*="credit" i],
  [class*="apikey" i], [class*="api-key" i], [class*="api_key" i], [class*="ApiKey"], [class*="token" i],
  [class*="avatar" i], [class*="user-menu" i], [class*="usermenu" i],
  [class*="ssh" i] code, [class*="ssh-key" i], input[type="password"], input[type="email"],
  .cwn-blur ${process.env.VAST_BLUR ? `, ${process.env.VAST_BLUR}` : ''}
  { filter: blur(7px) !important; }
`;

export function tagPrivateText() {
  const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const KEY = /\b(?:[a-f0-9]{32,}|[A-Za-z0-9_-]{40,}|sk-[A-Za-z0-9]{8,}|ssh-(?:rsa|ed25519) )/;
  const MONEY_WORD = /\b(balance|credits?)\b/i;
  const PER_HOUR = /\/\s*h(?:r|our)?\b/i;
  let n = 0;
  const mark = (e) => { if (e && !e.classList.contains('cwn-blur')) { e.classList.add('cwn-blur'); n++; } };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const s = t.nodeValue || '';
    const e = t.parentElement;
    if (!e || !s.trim()) continue;
    if (EMAIL.test(s) || KEY.test(s)) mark(e);
    // "Credit: $12.34" / "Balance" label next to the amount: blur the small box that holds both
    if (MONEY_WORD.test(s) && !PER_HOUR.test(s)) {
      let box = e;
      for (let i = 0; i < 3 && box.parentElement && box.parentElement !== document.body && (box.innerText || '').length < 40; i++) box = box.parentElement;
      if ((box.innerText || '').length <= 80 && !PER_HOUR.test(box.innerText || '')) mark(box); else mark(e);
    }
    // a bare "$1,234.56" not followed by /hr is a balance, not a price
    if (/^\s*\$\s?[\d,]+(\.\d+)?\s*$/.test(s) && !PER_HOUR.test(e.parentElement?.innerText || '')) mark(e);
  }
  for (const i of document.querySelectorAll('input')) {
    if (EMAIL.test(i.value || '') || KEY.test(i.value || '')) mark(i);
  }
  return n;
}

const now = () => new Date().toISOString();
const log = (...a) => console.log(`[${now()}]`, ...a);
function record(obj) {
  fs.appendFileSync(LOG, `${JSON.stringify({ ts_utc: now(), ...obj })}\n`);
}

function insideRepo(p) {
  const rel = path.relative(REPO_ROOT, p);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function nextIndex(prefix) {
  let max = 0;
  for (const f of fs.existsSync(FRAMES) ? fs.readdirSync(FRAMES) : []) {
    const m = f.match(new RegExp(`^${prefix}_(\\d{4,})\\.jpg$`));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

function run(cmd, argv, timeoutMs) {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, err: String(e) }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code, err: err.trim() }); });
  });
}

function sshOpts() {
  const o = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=accept-new'];
  if (BOX_KEY) o.push('-i', BOX_KEY);
  return o;
}

async function ensureBoxDir() {
  const argv = [...sshOpts(), ...(BOX_PORT ? ['-p', BOX_PORT] : []), BOX, `mkdir -p ${BOX_DIR}`];
  const r = await run('ssh', argv, 30000);
  if (r.code !== 0) throw new Error(`ssh ${BOX} mkdir failed (${r.code}): ${r.err}`);
}

// A frame that reaches the box more than 60 s after the time in it is out of the chain: try twice within ~45 s.
async function scpFrame(file, takenMs) {
  const argv = [...sshOpts(), ...(BOX_PORT ? ['-P', BOX_PORT] : []), file, `${BOX}:${BOX_DIR}/`];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = await run('scp', argv, 20000);
    const lagMs = Date.now() - takenMs;
    if (r.code === 0) return { ok: true, attempt, lag_ms: lagMs };
    log(`scp ${path.basename(file)} attempt ${attempt} failed: ${r.err || r.code}`);
    if (lagMs > 40000) return { ok: false, attempt, lag_ms: lagMs, error: r.err };
  }
  return { ok: false, attempt: 2, lag_ms: Date.now() - takenMs };
}

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    console.error('playwright is missing: cd app/dashboard && npm install && npx playwright install chromium');
    process.exit(2);
  }
}

async function login(chromium) {
  if (!VAST_STATE) throw new Error('set VAST_STATE to a path outside the repo first');
  const browser = await chromium.launch({ headless: false });
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  await page.goto('https://cloud.vast.ai/');
  console.log('Sign in to Vast.ai in the opened window, open the Instances page, then press Enter here.');
  await new Promise((r) => process.stdin.once('data', r));
  fs.mkdirSync(path.dirname(VAST_STATE), { recursive: true, mode: 0o700 });
  await ctx.storageState({ path: VAST_STATE });
  fs.chmodSync(VAST_STATE, 0o600);
  console.log(`storage state saved to ${VAST_STATE} (mode 600)`);
  await browser.close();
}

async function vastShot(vastPage) {
  const t0 = Date.now();
  if (vastPage.url().startsWith(VAST_URL)) {
    await vastPage.reload({ waitUntil: 'domcontentloaded', timeout: 10000 });
  } else {
    await vastPage.goto(VAST_URL, { waitUntil: 'domcontentloaded', timeout: 10000 });
  }
  await vastPage.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  if (/login|signin|sign-in/i.test(vastPage.url())) throw new Error(`not signed in (at ${vastPage.url()}): run --login again`);
  await vastPage.addStyleTag({ content: BLUR_CSS });
  const marked = await vastPage.evaluate(tagPrivateText);
  await vastPage.waitForTimeout(150); // let the blur filter paint
  const tmp = path.join(VAST_DIR, `.latest-${process.pid}.jpg`);
  await vastPage.screenshot({ path: tmp, type: 'jpeg', quality: 80 });
  fs.renameSync(tmp, path.join(VAST_DIR, 'latest.jpg')); // atomic for server.mjs
  return { ms: Date.now() - t0, marked };
}

async function dashFrame(dashPage, file) {
  await dashPage.screenshot({ path: file, type: 'jpeg', quality: QUALITY, clip: { x: 0, y: 0, width: W, height: H } });
  let size = fs.statSync(file).size;
  // brief cap: 150 KB per frame. q70 of the dark dashboard is far below it; keep q70 unless the cap is hit.
  for (const q of [60, 50]) {
    if (size <= MAX_BYTES) break;
    log(`${path.basename(file)} is ${size} B > 150 KB at q${QUALITY}, retaking at q${q}`);
    await dashPage.screenshot({ path: file, type: 'jpeg', quality: q, clip: { x: 0, y: 0, width: W, height: H } });
    size = fs.statSync(file).size;
  }
  return size;
}

async function main() {
  const { chromium } = await loadPlaywright();
  if (flag('--login')) return login(chromium);

  fs.mkdirSync(FRAMES, { recursive: true });
  fs.mkdirSync(VAST_DIR, { recursive: true });
  for (const [name, p] of [['DASH_WORK', WORK], ['VAST_STATE', VAST_STATE]]) {
    if (p && insideRepo(p)) throw new Error(`${name}=${p} is inside the repository; keep it outside (e.g. ~/hw-dashboard)`);
  }
  if (!NO_VAST) {
    if (!VAST_STATE || !fs.existsSync(VAST_STATE)) throw new Error('VAST_STATE missing: export VAST_STATE=<path outside repo>, then node capture.mjs --login (or use --no-vast)');
  }
  if (!NO_SCP && !flag('--check-vast')) {
    if (!BOX) throw new Error('BOX missing: export BOX=root@<host> BOX_PORT=<port> (or use --no-scp)');
    await ensureBoxDir();
  }
  if (FORCE_PHASE && !PHASES.has(FORCE_PHASE)) throw new Error('--phase must be train or eval');

  const browser = await chromium.launch({ headless: !flag('--headed') });
  const dashCtx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const dashPage = await dashCtx.newPage();
  let vastPage = null;
  if (!NO_VAST) {
    const vastCtx = await browser.newContext({ storageState: VAST_STATE, viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    vastPage = await vastCtx.newPage();
  }
  if (flag('--check-vast')) {
    const r = await vastShot(vastPage);
    log(`Vast.ai shot ${path.join(VAST_DIR, 'latest.jpg')} (${r.ms} ms, ${r.marked} text elements blurred): open it and check email / balance / keys are blurred`);
    return browser.close();
  }
  await dashPage.goto(DASH_URL, { waitUntil: 'load' });
  log(`capturing ${DASH_URL} every ${INTERVAL_MS / 1000} s -> ${FRAMES}${NO_SCP ? '' : ` -> ${BOX}:${BOX_DIR}`}`);

  let stop = false;
  process.on('SIGINT', () => { stop = true; log('stopping after this tick'); });
  process.on('SIGTERM', () => { stop = true; });
  const pending = new Set();
  let vast = null;
  const refreshVast = async () => {
    if (!vastPage) return;
    try {
      vast = { ...(await vastShot(vastPage)), at: now() };
    } catch (e) {
      log(`Vast.ai shot failed (panel 1 keeps the previous one): ${e.message}`);
      vast = { ...vast, error: e.message };
    }
  };
  await refreshVast();
  const start = Date.now();
  let lastPhase = null;

  for (let k = 0; !stop; k++) {
    const due = start + k * INTERVAL_MS;
    const wait = due - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (wait < -INTERVAL_MS / 2) continue; // a slow tick: skip the missed slot instead of bunching frames
    if (stop) break;

    let ready;
    try {
      ready = await dashPage.evaluate(() => window.__dashReady());
    } catch (e) {
      log(`dashboard not ready (${e.message}); reloading`);
      await dashPage.goto(DASH_URL, { waitUntil: 'load' }).catch(() => {});
      continue;
    }
    const phase = FORCE_PHASE || ready.phase;
    if (phase !== lastPhase) { log(`phase: ${phase}`); lastPhase = phase; }
    if (!PHASES.has(phase)) {
      if (ONCE) { log(`phase is ${phase}: no frame (use --phase train|eval)`); break; }
      await refreshVast(); // keep panel 1 fresh so the first train/eval frame has a recent shot
      continue;
    }
    if (!ready.ok) log('warning: stats are not fresh in this frame');

    const idx = nextIndex(phase);
    const name = `${phase}_${String(idx).padStart(4, '0')}.jpg`;
    const file = path.join(FRAMES, name);
    const takenMs = Date.now();
    const bytes = await dashFrame(dashPage, file);
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    log(`${name} ${bytes} B ${sha256.slice(0, 12)}${vast ? ` · vast ${vast.error ? 'FAILED' : `${vast.ms} ms`}` : ''}`);
    const rec = { frame: name, taken_utc: new Date(takenMs).toISOString(), bytes, sha256, phase, stats_ok: ready.ok,
      vast_shot_utc: vast?.at || null };
    if (NO_SCP) {
      record(rec);
    } else {
      const job = scpFrame(file, takenMs).then((s) => {
        record({ ...rec, scp: s });
        if (!s.ok) log(`${name}: NOT on the box (${s.error || 'scp failed'})`);
        else if (s.lag_ms > 60000) log(`${name}: reached the box ${s.lag_ms} ms after capture (> 60 s, out of chain)`);
      });
      pending.add(job);
      job.finally(() => pending.delete(job));
    }
    if (ONCE) break;
    await refreshVast(); // for the next frame
  }
  await Promise.all(pending);
  await browser.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(`capture: ${e.message}`);
    process.exit(1);
  });
}
