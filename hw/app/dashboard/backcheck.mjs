#!/usr/bin/env node
// Teardown back-check, brief ขั้นที่ 7 steps 4–5 (L664–669) · rubric 1c (L532) · cap L638. Runs on the Mac.
// Usage: node backcheck.mjs video --state VAST_STATE.json --label hw-16a-xxxxxx --nonce NONCE [--instance ID]
//        node backcheck.mjs csv   --state VAST_STATE.json --out vast_billing.csv
//
//   video  (within 60 min after deleting the machine) ONE continuous Playwright recording with your own storage
//          state: the Billing page scrolled to the rows of this instance (label / instance id: start, end, amount),
//          then the Instances page, now empty. Email, balance / credit and API keys are blurred (same CSS + text
//          pass as capture.mjs; a white cover hides each page until the blur is on), a corner shows a live UTC
//          clock and the nonce. -> evidence/live/vast_backcheck.mp4 (H.264 · 1280 x 720 · <= 60 s, sped up to fit ·
//          <= 10 MB). Before the file is kept it checks: no visible email / key text left unblurred, the label or
//          instance id is on the Billing page, and neither is on the Instances page. Exit 2 when a check fails.
//   csv    (1–24 h after deleting) opens Billing and clicks the export / download control -> vast_billing.csv
//          (headless, nothing printed but the file name and its row count).
//
// The storage state file is a secret: keep it OUTSIDE the repo (refused if inside), it is only read by Playwright,
// never printed or copied. Vast.ai page layout is not fixed: the URLs and the export button are options.
// Options: --billing-url (https://cloud.vast.ai/billing/) · --instances-url (https://cloud.vast.ai/instances/) ·
//          --out FILE (video: ../../evidence/live/vast_backcheck.mp4 · csv: ../../evidence/live/vast_billing.csv) ·
//          --hold 12 (s on each page) · --export-text 'export|download|csv' (regex of the export control) ·
//          --keep-webm · --headed
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BLUR_CSS, tagPrivateText } from './capture.mjs';
import { MP4_CAP, toMp4 } from './lib/gif.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VIEW = { width: 1280, height: 720 };
const LIVE = path.resolve(HERE, '..', '..', 'evidence', 'live');

export function options(args) {
  const get = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
  const mode = args[0] && !args[0].startsWith('-') ? args[0] : null;
  return {
    mode,
    state: get('--state', process.env.VAST_STATE || null),
    label: get('--label', process.env.STUDENT_TAG || null),
    instance: get('--instance', null),
    nonce: get('--nonce', process.env.NONCE || null),
    billingUrl: get('--billing-url', 'https://cloud.vast.ai/billing/'),
    instancesUrl: get('--instances-url', 'https://cloud.vast.ai/instances/'),
    out: path.resolve(get('--out', path.join(LIVE, mode === 'csv' ? 'vast_billing.csv' : 'vast_backcheck.mp4'))),
    holdMs: Number(get('--hold', 12)) * 1000,
    exportText: get('--export-text', 'export|download|csv'),
    keepWebm: args.includes('--keep-webm'),
    headed: args.includes('--headed'),
    help: args.includes('--help') || args.includes('-h'),
  };
}

/** the git repository that holds this file (else app/): the storage state must not be inside it */
function repoRoot() {
  for (let d = HERE; d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) return d;
  return path.resolve(HERE, '..');
}

export function checkState(file, root = repoRoot()) {
  if (!file) throw new Error('--state is required (your Vast.ai Playwright storage state, kept outside the repo)');
  const abs = path.resolve(file.replace(/^~(?=$|\/)/, os.homedir()));
  if (!fs.existsSync(abs)) throw new Error('--state file not found');
  const rel = path.relative(root, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('--state is inside the repository: move it out first');
  return abs;
}

/** runs in the page on every load: white cover until the runner lifts it, UTC clock + nonce in the corner,
 *  blur CSS and the private-text pass every 250 ms (pages that render late are blurred too). Amounts in table rows
 *  that name this instance (needles) stay readable (brief: start, end, amount); every other $ figure stays blurred.
 *  Cover and clock hang on <html>, outside <body>, so the text pass never blurs the clock. */
export function pageScript({ css, nonce, needles }, tag) {
  const MONEY = /^\s*-?\s?\$?\s?-?[\d,]+(\.\d+)?\s*$/;
  const keepRowAmounts = () => {
    // the row of this instance must be readable (start, end, amount): lift a blur that a container got from a
    // generic rule (16 Dec: the whole "Credit Usage" section was blurred); private items keep their own blur
    // (rows are not always <tr> / role=row: start from the text node that holds the id or label)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!needles.some((n) => n && (t.nodeValue || '').includes(n))) continue;
      for (let x = t.parentElement; x && x !== document.body; x = x.parentElement) {
        if ((getComputedStyle(x).filter || '').includes('blur') || x.classList.contains('cwn-blur')) x.setAttribute('data-cwn-keep', '');
      }
    }
    for (const e of document.querySelectorAll('.cwn-blur')) {
      const row = e.closest('tr, [role="row"]');
      if (!row || !MONEY.test(e.textContent || '')) continue;
      if (needles.some((n) => n && (row.textContent || '').includes(n))) e.setAttribute('data-cwn-keep', '');
    }
  };
  const ready = () => {
    const root = document.documentElement;
    if (!root) return; // too early: no <html> yet
    if (!document.getElementById('cwn-style')) {
      const st = document.createElement('style');
      st.id = 'cwn-style';
      st.textContent = `${css}
        html body [data-cwn-keep][data-cwn-keep]{filter:none !important}
        #cwn-cover{position:fixed;inset:0;background:#fff;z-index:2147483646}
        #cwn-clock{position:fixed;right:8px;top:8px;z-index:2147483647;background:#111;color:#fff;padding:6px 10px;
          font:600 15px/1.35 ui-monospace,Menlo,monospace;border-radius:6px;opacity:.92;pointer-events:none}`;
      root.appendChild(st);
    }
    if (!window.__cwnLifted && !document.getElementById('cwn-cover')) {
      const c = document.createElement('div');
      c.id = 'cwn-cover';
      root.appendChild(c);
    }
    if (!document.getElementById('cwn-clock')) {
      const k = document.createElement('div');
      k.id = 'cwn-clock';
      root.appendChild(k);
    }
    const k = document.getElementById('cwn-clock');
    k.textContent = `UTC ${new Date().toISOString().replace('T', ' ').slice(0, 19)} · nonce ${nonce}`;
    if (document.body) { tag(); keepRowAmounts(); }
  };
  document.addEventListener('DOMContentLoaded', ready);
  setInterval(ready, 200);
  window.__cwnLift = () => { window.__cwnLifted = true; document.getElementById('cwn-cover')?.remove(); };
  ready();
}

/** the init script source: pageScript + capture.mjs's text pass inlined (no eval in the page, CSP-safe) */
export const initScript = (nonce, needles = []) =>
  `(${pageScript.toString()})(${JSON.stringify({ css: BLUR_CSS, nonce: String(nonce), needles: needles.filter(Boolean).map(String) })}, ${tagPrivateText.toString()});`;

/** visible text that still shows an email or a key outside a blurred element -> count (0 = fine) */
export function unblurredPrivate() {
  const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const KEY = /\b(?:[a-f0-9]{32,}|[A-Za-z0-9_-]{40,}|sk-[A-Za-z0-9]{8,}|ssh-(?:rsa|ed25519) )/;
  const blurred = (e) => {
    for (let x = e; x; x = x.parentElement) if ((getComputedStyle(x).filter || '').includes('blur')) return true;
    return false;
  };
  let n = 0;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    const s = t.nodeValue || '';
    const e = t.parentElement;
    if (!e || e.closest('#cwn-clock') || !(EMAIL.test(s) || KEY.test(s))) continue;
    const r = e.getBoundingClientRect();
    if (r.width && r.height && !blurred(e)) n++;
  }
  return n;
}

async function openPage(page, url, o) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  if (/login|signin|sign-in/i.test(new URL(page.url()).pathname)) {
    throw new Error('not signed in on Vast.ai: refresh the storage state (node capture.mjs --login)');
  }
  await page.addStyleTag({ content: BLUR_CSS });
  await page.evaluate(tagPrivateText);
  await page.waitForTimeout(450); // two passes of the page script (blur + row amounts)
  const left = await page.evaluate(unblurredPrivate);
  await page.evaluate(() => window.__cwnLift?.());
  return left;
}

async function findText(page, needles) {
  for (const n of needles.filter(Boolean)) {
    const loc = page.getByText(n, { exact: false }).first();
    if (await loc.count()) return { needle: n, loc };
  }
  return null;
}

export async function recordVideo(o, log = console.log) {
  if (!o.nonce) throw new Error('--nonce is required (shown in the corner)');
  if (!o.label && !o.instance) throw new Error('--label (and/or --instance) is required');
  const state = checkState(o.state);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'backcheck-'));
  const browser = await chromium.launch({ headless: !o.headed });
  const checks = [];
  let webm;
  try {
    const ctx = await browser.newContext({ storageState: state, viewport: VIEW, recordVideo: { dir: tmp, size: VIEW } });
    await ctx.addInitScript({ content: initScript(o.nonce, [o.label, o.instance]) });
    const page = await ctx.newPage();
    const video = page.video();

    const leftBilling = await openPage(page, o.billingUrl, o);
    const hit = await findText(page, [o.label, o.instance]);
    if (hit) {
      await hit.loc.scrollIntoViewIfNeeded().catch(() => {});
      await hit.loc.evaluate((e) => { (e.closest('tr') || e).style.outline = '3px solid #e11d48'; }).catch(() => {});
    }
    checks.push({ check: 'billing shows label / instance id', ok: !!hit, detail: hit ? `found "${hit.needle}"` : 'not found' });
    checks.push({ check: 'billing: no private text left unblurred', ok: leftBilling === 0, detail: `${leftBilling} left` });
    await page.waitForTimeout(o.holdMs);

    const leftInst = await openPage(page, o.instancesUrl, o);
    const still = await findText(page, [o.label, o.instance]);
    checks.push({ check: 'instances page empty of this machine', ok: !still, detail: still ? `"${still.needle}" still listed` : 'not listed' });
    checks.push({ check: 'instances: no private text left unblurred', ok: leftInst === 0, detail: `${leftInst} left` });
    await page.waitForTimeout(o.holdMs);
    await ctx.close();
    webm = await video.path();
  } finally {
    await browser.close();
  }
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  const mp4 = await toMp4(webm, o.out);
  checks.push({ check: `mp4 ${MP4_CAP.width}x${MP4_CAP.height} · <= ${MP4_CAP.maxSec} s · <= 10 MB`,
    ok: mp4.width === MP4_CAP.width && mp4.height === MP4_CAP.height && mp4.seconds <= MP4_CAP.maxSec + 0.05 && mp4.bytes <= MP4_CAP.maxBytes,
    detail: `${mp4.width}x${mp4.height} ${mp4.seconds.toFixed(1)} s ${(mp4.bytes / 1048576).toFixed(2)} MB crf ${mp4.crf} x${mp4.speed}` });
  if (o.keepWebm) fs.copyFileSync(webm, o.out.replace(/\.mp4$/, '.webm'));
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const c of checks) log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.check}: ${c.detail}`);
  log(`-> ${o.out}`);
  return { out: o.out, mp4, checks, ok: checks.every((c) => c.ok) };
}

export async function downloadCsv(o, log = console.log) {
  const state = checkState(o.state);
  const browser = await chromium.launch({ headless: !o.headed });
  try {
    const ctx = await browser.newContext({ storageState: state, viewport: VIEW, acceptDownloads: true });
    const page = await ctx.newPage();
    await page.goto(o.billingUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    if (/login|signin|sign-in/i.test(new URL(page.url()).pathname)) throw new Error('not signed in on Vast.ai');
    const re = new RegExp(o.exportText, 'i');
    // Vast.ai (Dec 2026): 2 "Export All" buttons (charges, invoices); the charges one opens a menu "Export CSV | Export PDF".
    const charges = page.getByTestId('charges-export-all-button');
    const ctl = (await charges.count()) ? charges : page.getByRole('button', { name: re }).or(page.getByRole('link', { name: re })).first();
    if (!(await ctl.count())) throw new Error(`no button / link matching /${o.exportText}/ on the Billing page (use --export-text)`);
    const dlP = page.waitForEvent('download', { timeout: 30_000 });
    await ctl.click();
    const csvItem = page.getByRole('menuitem', { name: /csv/i });
    if (await csvItem.first().isVisible({ timeout: 3000 }).catch(() => false)) await csvItem.first().click();
    const dl = await dlP;
    fs.mkdirSync(path.dirname(o.out), { recursive: true });
    await dl.saveAs(o.out);
    await ctx.close();
  } finally {
    await browser.close();
  }
  const rows = fs.readFileSync(o.out, 'utf8').split(/\r?\n/).filter((l) => l.trim()).length - 1;
  log(`-> ${o.out} (${rows} rows; cost_md.py reads it)`);
  return { out: o.out, rows };
}

async function main() {
  const o = options(process.argv.slice(2));
  if (o.help || !o.mode) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^#!.*\n/, '').replace(/^\/\/ ?/gm, ''));
    return;
  }
  if (o.mode === 'video') {
    const r = await recordVideo(o);
    if (!r.ok) process.exit(2);
  } else if (o.mode === 'csv') {
    await downloadCsv(o);
  } else {
    throw new Error(`unknown mode ${o.mode} (video | csv)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => { console.error(`backcheck: ${e.message}`); process.exit(1); });
}
