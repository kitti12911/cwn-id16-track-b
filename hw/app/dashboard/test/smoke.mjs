#!/usr/bin/env node
// Offline smoke test (no box, no Vast.ai account): node test/smoke.mjs
//  1. the Vast.ai blur hides email / balance / keys on a fake Instances page but keeps label, GPUs and $/hr
//  2. server.mjs --demo + capture.mjs --demo --no-scp --once -> eval_0001.jpg is a JPEG 1280x720 <= 150 KB
//  3. /api/stats has the stats_server shape
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { BLUR_CSS, tagPrivateText } from '../capture.mjs';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3449;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-smoke-'));

const FAKE_VAST = `<!doctype html><body>
  <header><span id="email">student@example.com</span><div class="topbar"><span>Credit</span> <span id="bal">$41.27</span></div></header>
  <div class="row"><span id="label">hw-7a-k7m2qx</span><span id="gpus">2x RTX 4090</span>
    <span id="price">$0.702/hr</span><span id="uptime">Uptime 41m</span></div>
  <div><span id="key">5d41402abc4b2a76b9719d911017c5925d41402abc4b2a76b9719d911017c592</span></div>
  <div class="api-key-box"><span id="key2">hidden</span></div>
</body>`;

function jpegSize(buf) {
  assert.equal(buf.readUInt16BE(0), 0xffd8, 'not a JPEG');
  let i = 2;
  while (i < buf.length) {
    const m = buf.readUInt16BE(i);
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xffc0 && m <= 0xffc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error('no SOF');
}

async function blurTest(browser) {
  const page = await browser.newPage();
  await page.setContent(FAKE_VAST);
  await page.addStyleTag({ content: BLUR_CSS });
  await page.evaluate(tagPrivateText);
  const blurred = async (id) => page.evaluate((i) => {
    for (let e = document.getElementById(i); e; e = e.parentElement) if (getComputedStyle(e).filter.includes('blur')) return true;
    return false;
  }, id);
  for (const id of ['email', 'bal', 'key', 'key2']) assert.ok(await blurred(id), `${id} must be blurred`);
  for (const id of ['label', 'gpus', 'price', 'uptime']) assert.ok(!(await blurred(id)), `${id} must stay readable`);
  await page.close();
  console.log('ok 1 · Vast.ai blur');
}

function start(cmd, argv, env) {
  const p = spawn(cmd, argv, { cwd: DIR, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  return { p, out: () => out };
}

async function main() {
  const browser = await chromium.launch();
  try {
    await blurTest(browser);
  } finally {
    await browser.close();
  }
  const env = { DASH_WORK: work, DASH_PORT: String(PORT), DASH_URL: `http://127.0.0.1:${PORT}/` };
  const srv = start('node', ['server.mjs', '--demo'], env);
  try {
    for (let i = 0; i < 50; i++) {
      try { if ((await fetch(`http://127.0.0.1:${PORT}/api/stats`)).ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    const s = await (await fetch(`http://127.0.0.1:${PORT}/api/stats`)).json();
    for (const k of ['ts_utc', 'nonce', 'phase', 'evidence_sha', 'gpus', 'train', 'val', 'eval']) assert.ok(k in s, `stats.${k}`);
    assert.equal(s.gpus.length, 2);
    console.log('ok 2 · /api/stats shape');
    const cap = start('node', ['capture.mjs', '--demo', '--no-scp', '--once', '--phase', 'eval'], env);
    const code = await new Promise((r) => cap.p.on('close', r));
    assert.equal(code, 0, cap.out());
    const buf = fs.readFileSync(path.join(work, 'frames', 'eval_0001.jpg'));
    assert.deepEqual(jpegSize(buf), { w: 1280, h: 720 });
    assert.ok(buf.length <= 150 * 1024, `frame ${buf.length} B > 150 KB`);
    const rec = JSON.parse(fs.readFileSync(path.join(work, 'capture.jsonl'), 'utf8').trim().split('\n').at(-1));
    assert.equal(rec.frame, 'eval_0001.jpg');
    console.log(`ok 3 · eval_0001.jpg 1280x720 ${buf.length} B`);
  } finally {
    srv.p.kill();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
