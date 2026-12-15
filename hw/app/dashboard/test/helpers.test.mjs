// Tests for the evidence helpers (gap rows 10 · 11 · 18): node --test test/helpers.test.mjs
// Needs ffmpeg + ffprobe and Playwright chromium (the devtool container has both). Offline: fake pages only,
// never Vast.ai, no web stack needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkState, initScript, recordVideo, downloadCsv } from '../backcheck.mjs';
import { checkGif, GIF_CAP, gifTotalBytes, probe, toGif, toMp4 } from '../lib/gif.mjs';
import { failoverWindow, gpuGroup } from '../record_gpu.mjs';
import { gifName, mapIds, mdTable, run as tcRun, testsOf } from '../tc_gifs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'helpers-test-'));
const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

/** synthetic 960 x 540 webm with a moving pattern, `sec` seconds at 25 fps */
function synth(name, sec, size = '960x540') {
  const out = path.join(tmp, name);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=25:duration=${sec}`,
    '-c:v', 'libvpx', '-b:v', '400k', out]);
  return out;
}

test('gpuGroup: track A 81xx / 82xx, track B 8001 / 8002, failover list -> last address', () => {
  assert.equal(gpuGroup('10.0.0.2:8101'), 0);
  assert.equal(gpuGroup('127.0.0.1:8203'), 1);
  assert.equal(gpuGroup('127.0.0.1:8001'), 0);
  assert.equal(gpuGroup('127.0.0.1:8002, 127.0.0.1:8001'), 0);
  assert.equal(gpuGroup('127.0.0.1:8101, 127.0.0.1:8201'), 1);
  assert.equal(gpuGroup(''), null);
});

test('failoverWindow: seconds 25–45 after t0, clamped to the video', () => {
  const start = Date.parse('2026-12-12T10:00:00Z');
  assert.deepEqual(failoverWindow(start, start + 5000, 120), { from: 30, to: 50 });
  assert.deepEqual(failoverWindow(start, start - 30000, 120), { from: 0, to: 20 });
  assert.deepEqual(failoverWindow(start, start, 40), { from: 25, to: 40 });
});

test('tc_gifs: ids from titles, videos per id, worst result wins, markdown table', () => {
  const report = { suites: [{ title: 'e2e.spec.ts', file: 'e2e.spec.ts', specs: [
    { title: 'TC-R1-1 normal item OK', file: 'e2e.spec.ts', tests: [{ results: [{ status: 'passed',
      attachments: [{ name: 'video', contentType: 'video/webm', path: '/x/a.webm' }, { name: 'trace', path: '/x/t.zip' }] }] }] },
    { title: 'batch page (06 TC-SUM-1)', file: 'e2e.spec.ts', tests: [{ results: [
      { status: 'failed', attachments: [] }, { status: 'failed', attachments: [{ name: 'video', path: 'v/b.webm' }] }] }] },
    { title: 'no id here', tests: [{ results: [{ status: 'passed', attachments: [] }] }] },
  ], suites: [{ title: 'G3', specs: [{ title: 'TC-R1-1 second part', tests: [{ results: [{ status: 'failed',
    attachments: [{ name: 'video', path: '/x/c.webm' }] }] }] }] }] }] };
  const tests = testsOf(report, '/base');
  assert.equal(tests.length, 4);
  assert.equal(tests[3].title, 'G3 › TC-R1-1 second part');
  const { cases, noId } = mapIds(tests);
  assert.deepEqual(noId, ['no id here']);
  assert.deepEqual(cases.map((c) => c.id), ['TC-R1-1', 'TC-SUM-1']);
  assert.deepEqual(cases[0].videos, ['/x/a.webm', '/x/c.webm']);
  assert.equal(cases[0].status, 'failed');
  assert.deepEqual(cases[1].videos, ['/base/v/b.webm']); // last retry, relative path from the report folder
  assert.equal(mapIds(tests, 'V\\d+').cases.length, 0);
  assert.equal(gifName('TC-SUM-1'), 'TC-SUM-1.gif');
  const md = mdTable([{ id: 'TC-R1-1', status: 'passed', gif: '/o/TC-R1-1.gif' }, { id: 'TC-X', status: 'failed', gif: null }]);
  assert.match(md, /\| TC-R1-1 \| ผ่าน \| \[TC-R1-1\.gif\]\(\.\.\/evidence\/gif\/TC-R1-1\.gif\) \|/);
  assert.match(md, /\| TC-X \| ไม่ผ่าน \| ไม่มี \|/);
});

test('toGif + tc_gifs run: 2 clips of 14 s -> one GIF sped up to <= 20 s, 960 px, 10 fps, <= 3 MB', { skip: !hasFfmpeg }, async () => {
  const a = synth('a.webm', 14);
  const b = synth('b.webm', 14, '800x450');
  const report = { suites: [{ title: 'v.spec.ts', specs: [{ title: 'TC-G1-1 batch 30', tests: [{ results: [{ status: 'passed',
    attachments: [{ name: 'video', path: a }, { name: 'video', path: b }] }] }] },
  { title: 'TC-G1-2 missing video', tests: [{ results: [{ status: 'passed', attachments: [{ name: 'video', path: '/nope.webm' }] }] }] }] }] };
  const results = path.join(tmp, 'results.json');
  fs.writeFileSync(results, JSON.stringify(report));
  const outDir = path.join(tmp, 'gif');
  const lines = [];
  const r = await tcRun({ results, outDir, idRe: 'TC-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*', only: null, list: false, md: null }, (l) => lines.push(l));
  assert.equal(r.bad, 1, 'the Test Case without its video is a problem');
  const ok = r.cases.find((c) => c.id === 'TC-G1-1');
  assert.deepEqual(ok.problems, []);
  assert.ok(ok.speed > 1.39 && ok.speed < 1.42, `speed ${ok.speed}`);
  const chk = await checkGif(path.join(outDir, 'TC-G1-1.gif'));
  assert.deepEqual(chk.problems, []);
  assert.equal(chk.width, GIF_CAP.width);
  assert.ok(chk.seconds <= 20 && chk.seconds > 19, `seconds ${chk.seconds}`);
  assert.ok(fs.existsSync(path.join(outDir, 'tc_gifs.json')));
  assert.equal(gifTotalBytes(outDir), fs.statSync(path.join(outDir, 'TC-G1-1.gif')).size);
  // a short clip is not sped up
  const g = await toGif([{ file: a, from: 2, to: 6 }], path.join(tmp, 'short.gif'));
  assert.equal(g.speed, 1);
  assert.ok(Math.abs(g.seconds - 4) < 0.25, `short ${g.seconds}`);
});

test('toMp4: 70 s -> 1280 x 720, <= 60 s (sped up, whole video kept), <= 10 MB', { skip: !hasFfmpeg }, async () => {
  const long = synth('long.webm', 70, '640x360');
  const m = await toMp4(long, path.join(tmp, 'long.mp4'));
  assert.equal(m.width, 1280);
  assert.equal(m.height, 720);
  assert.ok(m.seconds <= 60 && m.seconds > 58, `seconds ${m.seconds}`);
  assert.ok(m.bytes <= 10 * 1024 * 1024);
  const cut = await toMp4(long, path.join(tmp, 'cut.mp4'), { cut: true });
  assert.ok(Math.abs(cut.seconds - 60) < 0.2, `cut ${cut.seconds}`);
  assert.equal((await probe(path.join(tmp, 'cut.mp4'))).codec, 'h264');
});

test('backcheck: state file must exist and sit outside the repo; init script carries nonce and needles', () => {
  assert.throws(() => checkState(null), /--state is required/);
  assert.throws(() => checkState(path.join(tmp, 'none.json')), /not found/);
  const inside = path.join(HERE, 'fake-vast', 'state-fake.json');
  assert.throws(() => checkState(inside, path.resolve(HERE, '..')), /inside the repository/);
  const outside = path.join(tmp, 'state.json');
  fs.writeFileSync(outside, '{"cookies":[],"origins":[]}');
  assert.equal(checkState(outside, path.resolve(HERE, '..')), outside);
  const src = initScript('n0nce', ['hw-16a-abc123', null]);
  assert.match(src, /"nonce":"n0nce"/);
  assert.match(src, /"needles":\["hw-16a-abc123"\]/);
  assert.doesNotMatch(src, /new Function|eval\(/);
});

test('backcheck video + csv on fake Billing / Instances pages (never Vast.ai)', { skip: !hasFfmpeg, timeout: 120_000 }, async () => {
  const dir = path.join(HERE, 'fake-vast');
  const server = http.createServer((req, res) => {
    const f = path.join(dir, path.basename(new URL(req.url, 'http://x').pathname));
    if (!fs.existsSync(f) || f.endsWith('.json')) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/csv' });
    res.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const state = path.join(tmp, 'state.json');
  fs.writeFileSync(state, '{"cookies":[],"origins":[]}');
  const common = { state, billingUrl: `${base}/billing.html`, instancesUrl: `${base}/instances.html`, headed: false };
  try {
    const v = await recordVideo({ ...common, label: 'hw-16a-abc123', instance: '29384756', nonce: '7f3a9c', holdMs: 2000,
      out: path.join(tmp, 'live', 'vast_backcheck.mp4'), keepWebm: false }, () => {});
    assert.ok(v.ok, JSON.stringify(v.checks));
    assert.equal(v.mp4.width, 1280);
    assert.equal(v.mp4.height, 720);
    // the machine still listed on Instances -> the check fails
    const bad = await recordVideo({ ...common, instancesUrl: `${base}/billing.html`, label: 'hw-16a-abc123', nonce: 'x',
      holdMs: 500, out: path.join(tmp, 'live', 'bad.mp4'), keepWebm: false }, () => {});
    assert.equal(bad.ok, false);
    assert.equal(bad.checks.find((c) => c.check.startsWith('instances page empty')).ok, false);
    const c = await downloadCsv({ ...common, exportText: 'export|download|csv', out: path.join(tmp, 'live', 'vast_billing.csv') }, () => {});
    assert.equal(c.rows, 2);
  } finally {
    server.close();
  }
});
