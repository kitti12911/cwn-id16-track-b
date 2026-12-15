#!/usr/bin/env node
// GPU scenes, brief ขั้นที่ 6 (L650–656) · rubric C1b: evidence/gif/gpu-e2e.gif · gpu-load.gif · gpu-failover.gif.
// Usage: node record_gpu.mjs e2e|load|failover|cut [options]   (web in GPU mode on BASE_URL, default :3430)
//
//   e2e       phase serve: staff1 uploads the 10 C1 files (python -m ai.eval.e2e_report pick) on /submit, /results
//             until all 10 are final, then admin1 opens /telemetry (both GPU groups `up`) -> gpu-e2e.gif + .json
//   load      phase load (c3): admin1 on /telemetry while staff1 keeps sending batches through the web, so the
//             counters of both GPU groups go up (loadgen on the box does not pass through the web) -> gpu-load.gif
//   failover  phase failover: start this FIRST, then failover.py on the box within ~20 s. Records /telemetry with
//             web traffic for --seconds (default 120), then keeps seconds 25–45 after t0: t0 from --timeline
//             (failover_timeline.json) or --t0, else found on its own (first GPU 1 `down` seen − 30 s) -> gpu-failover.gif
//   cut       re-cut a kept failover recording: --webm gpu-failover.webm --timeline failover_timeline.json
//
// Every GIF: 10 fps · 960 px wide · <= 20 s · <= 3 MB (lib/gif.mjs), viewport 960 x 600 so the build-stamp at the
// bottom (tag · AI_MODE · commit · Vast instance id · UTC) is in every frame; the tool checks it is in view and
// says when it does not show `gpu`.
// Options: --base URL · --files DIR (images to upload) · --out-dir (default ../../evidence/gif = hw/evidence/gif)
//          --seconds N · --user staff1 · --admin admin1 · --password (brief test password) · --every 3 (s between
//          batches) · --batch 30 · --keep-webm · --timeline FILE · --t0 ISO · --headed
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkGif, gifTotalBytes, GIF_CAP, mediaDuration, toGif } from './lib/gif.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };

export const VIEW = { width: 960, height: 600 };
const IMG = /\.(jpe?g|png)$/i;
const FINAL = new Set(['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.error(`[record_gpu] ${m}`);

/** GPU group of an upstream address (track A 81xx / 82xx · track B 8001 / 8002); a failover list -> last one */
export function gpuGroup(addr) {
  const last = String(addr || '').split(/\s*,\s*|\s+:\s+/).filter(Boolean).pop() || '';
  const port = Number(last.split(':').pop());
  if ((port >= 8100 && port <= 8199) || port === 8001) return 0;
  if ((port >= 8200 && port <= 8299) || port === 8002) return 1;
  return null;
}

/** seconds inside the recording to keep for the failover GIF: [t0 + 25, t0 + 45] (brief L654) */
export function failoverWindow(videoStartMs, t0Ms, videoSeconds) {
  const from = Math.max(0, (t0Ms - videoStartMs) / 1000 + 25);
  const to = Math.min(videoSeconds, from + 20);
  return { from, to };
}

async function login(ctx, base, user, password) {
  const r = await ctx.request.post(`${base}/api/auth/login`, { data: { username: user, password } });
  if (!r.ok()) throw new Error(`login ${user}: HTTP ${r.status()}`);
}

function listFiles(dir) {
  if (!dir || !fs.existsSync(dir)) throw new Error(`--files ${dir}: folder not found`);
  const files = fs.readdirSync(dir).filter((f) => IMG.test(f)).sort().map((f) => path.join(dir, f));
  if (!files.length) throw new Error(`--files ${dir}: no .jpg / .png`);
  return files;
}

/** the build-stamp is fully inside the viewport, and its text */
export async function stampCheck(page) {
  const el = page.getByTestId('build-stamp');
  const box = await el.boundingBox().catch(() => null);
  const text = ((await el.textContent().catch(() => '')) || '').trim();
  const vp = page.viewportSize();
  const inView = !!box && box.y >= 0 && box.y + box.height <= vp.height + 0.5 && box.height > 0;
  return { inView, text };
}

async function newRecorded(browser, dir, opts = {}) {
  const ctx = await browser.newContext({ viewport: VIEW, recordVideo: { dir, size: VIEW }, ...opts });
  const page = await ctx.newPage();
  const startMs = Date.now();
  return { ctx, page, startMs };
}

async function saveVideo(rec, file) {
  const video = rec.page.video();
  await rec.ctx.close();
  const tmp = await video.path();
  fs.renameSync(tmp, file);
  fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  return file;
}

/** keep sending batches as `user` until stop(): pending (admin view) kept below `maxPending` (G6 is 200) */
function trafficLoop(subCtx, adminCtx, base, files, { every = 3000, batch = 30, maxPending = 150 } = {}) {
  let stop = false, sent = 0, k = 0, rejected = 0;
  const done = (async () => {
    while (!stop) {
      try {
        const t = await adminCtx.request.get(`${base}/api/telemetry`);
        const pending = t.ok() ? (await t.json()).pending : 0;
        if (pending < maxPending) {
          const fd = new FormData();
          for (let i = 0; i < batch; i++) {
            const f = files[k++ % files.length];
            fd.append('files', new Blob([fs.readFileSync(f)]), path.basename(f));
          }
          const r = await subCtx.request.post(`${base}/api/submit`, { multipart: fd });
          if (r.ok()) sent += batch; else rejected++;
        }
      } catch (e) {
        log(`traffic: ${e.message}`);
      }
      for (let w = 0; w < every && !stop; w += 250) await sleep(250);
    }
  })();
  return { stop: async () => { stop = true; await done; return { sent, rejected }; } };
}

async function telemetryRows(ctx, base) {
  const r = await ctx.request.get(`${base}/api/telemetry`);
  return r.ok() ? (await r.json()).upstreams || [] : [];
}

function outPaths(outDir, name) {
  fs.mkdirSync(outDir, { recursive: true });
  return { gif: path.join(outDir, `${name}.gif`), webm: path.join(outDir, `${name}.webm`), json: path.join(outDir, `${name}.json`) };
}

async function finish(name, clips, paths, meta, keepWebm) {
  const g = await toGif(clips, paths.gif);
  const chk = await checkGif(paths.gif);
  meta.gif = { file: path.basename(paths.gif), bytes: g.bytes, width: g.width, fps: g.fps, seconds: g.seconds,
    frames: g.frames, colors: g.colors, speed: g.speed, problems: chk.problems };
  if (!keepWebm && fs.existsSync(paths.webm) && name !== 'gpu-failover') fs.rmSync(paths.webm);
  fs.writeFileSync(paths.json, JSON.stringify(meta, null, 2) + '\n');
  const total = gifTotalBytes(path.dirname(paths.gif));
  log(`${paths.gif}: ${g.width}px ${g.fps} fps ${g.seconds.toFixed(1)} s ${g.bytes} B (colours ${g.colors}, speed ×${g.speed})` +
    `${chk.problems.length ? ` PROBLEMS: ${chk.problems.join('; ')}` : ''} · all GIFs ${total} B`);
  if (total > GIF_CAP.totalBytes) log(`WARNING: GIFs in ${path.dirname(paths.gif)} total ${total} B > 90 MB`);
  return meta;
}

function stampWarn(meta) {
  if (!meta.stamp.inView) log('WARNING: build-stamp not fully in view at the end');
  if (!/\bgpu\b/.test(meta.stamp.text)) log(`WARNING: build-stamp does not say gpu (AI_MODE): "${meta.stamp.text}"`);
}

// ------------------------------------------------------------------ scenes
export async function sceneE2e(o) {
  const files = listFiles(o.files);
  const paths = outPaths(o.outDir, 'gpu-e2e');
  const browser = await chromium.launch({ headless: !o.headed });
  const rec = await newRecorded(browser, path.join(o.outDir, '.video-e2e'));
  const { ctx, page } = rec;
  await login(ctx, o.base, o.user, o.password);
  await page.goto(`${o.base}/submit`);
  await sleep(800);
  await page.getByTestId('submit-files').setInputFiles(files);
  await sleep(700);
  const respP = page.waitForResponse((r) => r.url().includes('/api/submit'), { timeout: 60_000 });
  await page.getByTestId('submit-send').click();
  const resp = await respP;
  if (!resp.ok()) throw new Error(`submit: HTTP ${resp.status()} ${await resp.text()}`);
  await sleep(800);
  await page.goto(`${o.base}/results`);
  const names = new Set(files.map((f) => path.basename(f)));
  let rows = [];
  const end = Date.now() + (o.seconds || 90) * 1000;
  while (Date.now() < end) {
    rows = await page.$$eval('[data-testid="result-row"]', (els) => els.map((e) => ({
      item: e.getAttribute('data-item'), status: e.getAttribute('data-status'), requestId: e.getAttribute('data-request-id'),
      upstream: e.getAttribute('data-upstream'), seq: e.getAttribute('data-seq') })));
    const mine = new Map();
    for (const r of rows) if (names.has(r.item) && !mine.has(r.item)) mine.set(r.item, r);   // newest first
    rows = [...mine.values()];
    if (rows.length === names.size && rows.every((r) => FINAL.has(r.status))) break;
    await sleep(500);
  }
  await sleep(2500);                                       // statuses visible on /results
  await login(ctx, o.base, o.admin, o.password);          // same tab, now as admin1 (only admin sees /telemetry)
  await page.goto(`${o.base}/telemetry`);
  await page.getByTestId('upstream-row').first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  await sleep(3000);
  const upstreams = await page.$$eval('[data-testid="upstream-row"]', (els) => els.map((e) => ({
    upstream: e.getAttribute('data-upstream'), state: e.getAttribute('data-state'), count: Number(e.getAttribute('data-count')) })));
  const stamp = await stampCheck(page);
  await saveVideo(rec, paths.webm);
  await browser.close();
  const groupsUp = [...new Set(upstreams.filter((u) => u.state === 'up').map((u) => gpuGroup(u.upstream)))].filter((g) => g !== null).sort();
  const meta = { scene: 'e2e', base: o.base, videoStartUtc: new Date(rec.startMs).toISOString(), items: rows, upstreams,
    gpuGroupsUp: groupsUp, stamp };
  if (rows.length !== names.size || !rows.every((r) => FINAL.has(r.status))) log(`WARNING: ${rows.length}/${names.size} items final`);
  if (groupsUp.length < 2) log(`WARNING: /telemetry shows GPU groups up: [${groupsUp}] (brief wants both groups up)`);
  stampWarn(meta);
  return finish('gpu-e2e', [{ file: paths.webm }], paths, meta, o.keepWebm);
}

export async function sceneTelemetry(o, name) {
  const files = listFiles(o.files);
  const paths = outPaths(o.outDir, name);
  const browser = await chromium.launch({ headless: !o.headed });
  const sub = await browser.newContext();
  await login(sub, o.base, o.user, o.password);
  const rec = await newRecorded(browser, path.join(o.outDir, `.video-${name}`));
  await login(rec.ctx, o.base, o.admin, o.password);
  const traffic = trafficLoop(sub, rec.ctx, o.base, files, { every: o.every * 1000, batch: o.batch });
  await rec.page.goto(`${o.base}/telemetry`);
  const samples = [];
  let firstDownMs = null;
  const end = rec.startMs + o.seconds * 1000;
  while (Date.now() < end) {
    const ups = await telemetryRows(rec.ctx, o.base).catch(() => []);
    const now = Date.now();
    samples.push({ t: +((now - rec.startMs) / 1000).toFixed(1), rows: ups.map((u) => [u.upstream, u.state, u.count]) });
    if (firstDownMs === null && ups.some((u) => gpuGroup(u.upstream) === 1 && u.state === 'down')) firstDownMs = now;
    await sleep(1000);
  }
  const stamp = await stampCheck(rec.page);
  const sent = await traffic.stop();
  await saveVideo(rec, paths.webm);
  await sub.close();
  await browser.close();
  const meta = { scene: name.replace('gpu-', ''), base: o.base, videoStartMs: rec.startMs,
    videoStartUtc: new Date(rec.startMs).toISOString(), firstGpu1DownUtc: firstDownMs ? new Date(firstDownMs).toISOString() : null,
    traffic: sent, stamp, samples };
  stampWarn(meta);
  const first = samples.find((s) => s.rows.length), last = samples[samples.length - 1];
  log(`telemetry first ${JSON.stringify(first?.rows || [])} -> last ${JSON.stringify(last?.rows || [])}`);
  if (name === 'gpu-load') {                              // real time: keep the last 20 s (drops the page load)
    const secs = await mediaDuration(paths.webm);
    return finish(name, [{ file: paths.webm, from: Math.max(0, secs - (GIF_CAP.maxSec - 0.1)), to: secs }], paths, meta, o.keepWebm);
  }
  return cutFailover({ ...o, webm: paths.webm, meta, paths });
}

/** failover: keep [t0 + 25, t0 + 45] s; t0 from --timeline / --t0, else first GPU 1 `down` − 30 s (GPU 1 stops at second 30) */
export async function cutFailover(o) {
  const paths = o.paths || outPaths(o.outDir, 'gpu-failover');
  const meta = o.meta || JSON.parse(fs.readFileSync(paths.json, 'utf8'));
  const webm = o.webm || paths.webm;
  const secs = await mediaDuration(webm);
  let t0Ms = null, how = '';
  if (o.timeline) {
    t0Ms = Date.parse(JSON.parse(fs.readFileSync(o.timeline, 'utf8')).t0_utc);
    how = `t0_utc of ${path.basename(o.timeline)}`;
  } else if (o.t0) {
    t0Ms = Date.parse(o.t0);
    how = '--t0';
  } else if (meta.firstGpu1DownUtc) {
    t0Ms = Date.parse(meta.firstGpu1DownUtc) - 30_000;      // GPU 1 stops at second 30: first `down` ≈ t0 + 30
    how = 'first GPU 1 down seen on /telemetry − 30 s';
  } else {
    throw new Error('no t0: pass --timeline failover_timeline.json (or --t0), GPU 1 never showed `down` on /telemetry');
  }
  const w = failoverWindow(meta.videoStartMs, t0Ms, secs);
  if (w.to - w.from < 19.5) log(`WARNING: the recording covers only ${(w.to - w.from).toFixed(1)} s of seconds 25–45`);
  meta.window = { t0Utc: new Date(t0Ms).toISOString(), how, fromSec: +w.from.toFixed(2), toSec: +w.to.toFixed(2) };
  log(`failover window: video ${w.from.toFixed(1)}–${w.to.toFixed(1)} s (${how})`);
  return finish('gpu-failover', [{ file: webm, from: w.from, to: w.to }], paths, meta, true);
}

export function options(args = argv) {
  const get = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
  return {
    base: (get('--base', process.env.BASE_URL || 'http://127.0.0.1:3430')).replace(/\/$/, ''),
    files: get('--files', null), outDir: path.resolve(get('--out-dir', path.resolve(HERE, '..', '..', 'evidence', 'gif'))),
    user: get('--user', 'staff1'), admin: get('--admin', 'admin1'), password: get('--password', 'Hw-test-pass'),
    every: Number(get('--every', 3)), batch: Number(get('--batch', 30)), keepWebm: args.includes('--keep-webm'),
    timeline: get('--timeline', null), t0: get('--t0', null), webm: get('--webm', null), headed: args.includes('--headed'),
    seconds: get('--seconds', null) === null ? null : Number(get('--seconds', null)),
  };
}

async function main() {
  const scene = argv[0];
  const o = options();
  if (!scene || flag('--help') || flag('-h')) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^#!.*\n/, '').replace(/^\/\/ ?/gm, ''));
    return;
  }
  if (scene === 'e2e') await sceneE2e({ ...o, seconds: o.seconds ?? 90 });
  else if (scene === 'load') await sceneTelemetry({ ...o, seconds: o.seconds ?? 20 }, 'gpu-load');
  else if (scene === 'failover') await sceneTelemetry({ ...o, seconds: o.seconds ?? 120 }, 'gpu-failover');
  else if (scene === 'cut') await cutFailover(o);
  else throw new Error(`unknown scene ${scene} (e2e | load | failover | cut)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => { console.error(`record_gpu: ${e.message}`); process.exit(1); });
}
