// Live Training Dashboard page: polls /api/stats every 2 s (GPU refresh <= 5 s), ticks the UTC clock,
// reloads the Vast.ai screenshot when capture.mjs writes a new one.
// capture.mjs calls window.__dashReady() right before each frame: fresh stats + rendered + image loaded.
'use strict';

const $ = (id) => document.getElementById(id);
const POLL_MS = 2000;
const UTIL_WINDOW_MS = 5 * 60 * 1000;
const utilHist = [[], []];
let last = null;
let vastMtime = null;

const pad = (n, w = 2) => String(n).padStart(w, '0');
function utcText(d) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}
function tickClock() { $('clock').textContent = utcText(new Date()); }

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'style') e.style.cssText = v; else if (k === 'class') e.className = v; else e.setAttribute(k, v);
  }
  for (const k of kids) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
function bar(pct, text, cls = '') {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return el('div', { class: `bar ${cls}` }, el('i', { style: `width:${p}%` }), el('span', {}, text));
}
function fmt(v, d = 4) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '-';
  const t = Number(v).toFixed(d);
  return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t;
}
// numbers as logged (shortest form of the CSV value) so a frame can be checked against train-log.csv (K15)
const raw = (v) => (v === null || v === undefined ? '-' : String(v));
const ago = (ms) => (ms < 0 ? 0 : Math.round(ms / 1000));

function renderCorner(s) {
  $('nonce').textContent = s.nonce || s.dash?.env_nonce || '-';
  $('sha').textContent = s.evidence_sha || '-';
  $('tag').textContent = s.tag || '';
  $('demo').hidden = !s.demo;
  const ph = $('phase');
  ph.textContent = s.phase || 'no phase';
  ph.className = `pill ${s.phase ? s.phase : 'none'}`;
}

function renderGpus(s) {
  const box = $('gpus');
  box.replaceChildren();
  const now = Date.now();
  if (s.gpu_error) box.append(el('div', { class: 'warn' }, s.gpu_error));
  for (const g of s.gpus || []) {
    const memPct = g.mem_total_mb ? (100 * g.mem_used_mb) / g.mem_total_mb : 0;
    box.append(el('div', { class: 'gpu' },
      el('div', { class: 'head' }, el('b', {}, `GPU ${g.index} · ${g.name}`),
        el('span', { class: 'mono' }, `${fmt(g.power_w, 0)} W · ${fmt(g.temp_c, 0)} °C`)),
      el('div', { class: 'row' }, el('span', { class: 'lbl' }, 'util'), bar(g.util, `${fmt(g.util, 0)} %`)),
      el('div', { class: 'row' }, el('span', { class: 'lbl' }, 'mem'),
        bar(memPct, `${fmt(g.mem_used_mb, 0)} / ${fmt(g.mem_total_mb, 0)} MiB`, 'mem'))));
    if (g.index < 2 && g.util !== null) utilHist[g.index].push([now, g.util]);
  }
  for (const h of utilHist) while (h.length && h[0][0] < now - UTIL_WINDOW_MS) h.shift();
  drawUtil();
}

function drawUtil() {
  const c = $('utilchart');
  const x = c.getContext('2d');
  const W = c.width, H = c.height, L = 28, B = 4;
  x.clearRect(0, 0, W, H);
  x.strokeStyle = '#30363d'; x.fillStyle = '#8b949e'; x.font = '10px monospace';
  for (const v of [0, 50, 100]) {
    const y = H - B - (v / 100) * (H - B - 6);
    x.beginPath(); x.moveTo(L, y); x.lineTo(W, y); x.stroke(); x.fillText(String(v), 2, y + 3);
  }
  const now = Date.now();
  ['#2ea043', '#f0883e'].forEach((col, i) => {
    const h = utilHist[i];
    if (!h.length) return;
    x.strokeStyle = col; x.lineWidth = 2; x.beginPath();
    h.forEach(([t, v], k) => {
      const px = L + ((t - (now - UTIL_WINDOW_MS)) / UTIL_WINDOW_MS) * (W - L);
      const py = H - B - (v / 100) * (H - B - 6);
      k ? x.lineTo(px, py) : x.moveTo(px, py);
    });
    x.stroke(); x.lineWidth = 1;
  });
}

function range(vals) {
  const v = vals.filter((a) => a !== null && a !== undefined && Number.isFinite(a));
  if (!v.length) return null;
  let lo = Math.min(...v), hi = Math.max(...v);
  if (lo === hi) { lo -= 0.5; hi += 0.5; }
  const pad = (hi - lo) * 0.06;
  return [lo - pad, hi + pad];
}

function drawLoss(s) {
  const c = $('losschart');
  const x = c.getContext('2d');
  const W = c.width, H = c.height, L = 46, R = 44, T = 6, B = 20;
  x.clearRect(0, 0, W, H);
  const pts = s.train?.points || [];
  const val = s.val?.rows || [];
  const steps = [...pts.map((p) => p.step), ...val.map((v) => v.step)].filter(Number.isFinite);
  x.font = '10px monospace';
  if (!steps.length) {
    x.fillStyle = '#8b949e'; x.fillText('waiting for train-log.csv …', L + 10, H / 2);
    return;
  }
  const xr = [Math.min(...steps), Math.max(...steps, Math.min(...steps) + 1)];
  const yr = range([...pts.map((p) => p.train_loss), ...val.map((v) => v.val_loss)]) || [0, 1];
  const mr = range(val.map((v) => v.val_metric));
  const X = (st) => L + ((st - xr[0]) / (xr[1] - xr[0])) * (W - L - R);
  const Y = (v, r) => T + (1 - (v - r[0]) / (r[1] - r[0])) * (H - T - B);
  x.strokeStyle = '#30363d'; x.fillStyle = '#8b949e';
  for (let i = 0; i <= 4; i++) {
    const v = yr[0] + ((yr[1] - yr[0]) * i) / 4;
    const y = Y(v, yr);
    x.beginPath(); x.moveTo(L, y); x.lineTo(W - R, y); x.stroke();
    x.fillText(v.toPrecision(3), 2, y + 3);
    if (mr) { const m = mr[0] + ((mr[1] - mr[0]) * i) / 4; x.fillStyle = '#3fb950'; x.fillText(m.toPrecision(3), W - R + 4, Y(m, mr) + 3); x.fillStyle = '#8b949e'; }
  }
  for (let i = 0; i <= 5; i++) {
    const st = xr[0] + ((xr[1] - xr[0]) * i) / 5;
    x.fillText(`${Math.round(st)}`, X(st) - 8, H - 6);
  }
  x.fillText('step', 2, H - 6);
  const line = (rows, key, col, r, dots) => {
    const ok = rows.filter((p) => Number.isFinite(p[key]) && Number.isFinite(p.step));
    if (!ok.length) return;
    x.strokeStyle = col; x.fillStyle = col; x.lineWidth = dots ? 2 : 1.5; x.beginPath();
    ok.forEach((p, k) => (k ? x.lineTo(X(p.step), Y(p[key], r)) : x.moveTo(X(p.step), Y(p[key], r))));
    x.stroke();
    if (dots) ok.forEach((p) => { x.beginPath(); x.arc(X(p.step), Y(p[key], r), 3, 0, 7); x.fill(); });
    x.lineWidth = 1;
  };
  line(pts, 'train_loss', '#58a6ff', yr, false);
  line(val, 'val_loss', '#f0883e', yr, true);
  if (mr) line(val, 'val_metric', '#3fb950', mr, true);
}

function renderTrain(s) {
  const t = s.train || {};
  const l = t.last;
  $('rows').textContent = `${t.rows ?? 0} steps · ${(s.val?.rows || []).length} epochs`;
  $('lossinfo').textContent = l
    ? `last step ${l.step} · epoch ${l.epoch} · train_loss ${raw(l.train_loss)} · lr ${l.lr == null ? '-' : Number(l.lr).toExponential(2)} · ${l.ts_utc || ''}`
    : 'train-log.csv: no rows yet';
  const v = (s.val?.rows || []).at(-1);
  $('valinfo').textContent = v
    ? `last val epoch ${v.epoch} · step ${v.step} · val_loss ${raw(v.val_loss)} · val_metric ${raw(v.val_metric)}`
    : 'val-log.csv: no rows yet';
  drawLoss(s);
}

const EVAL_NAMES = [
  ['val_predictions', 'train/val_predictions.jsonl'],
  ['baseline_predictions', 'quality/baseline_predictions.jsonl'],
  ['predictions', 'quality/predictions.jsonl'],
];
function renderEval(s) {
  const box = $('evals');
  box.replaceChildren();
  const files = s.eval?.files || {};
  let done = 0, errs = 0;
  for (const [key, label] of EVAL_NAMES) {
    const f = files[key] || { done: 0, total: null, errors: 0, by_upstream: {}, by_model: {} };
    done += f.done; errs += f.errors;
    const pct = f.total ? (100 * f.done) / f.total : 0;
    const ups = Object.entries(f.by_upstream || {}).map(([u, n]) => `${u.replace(/^127\.0\.0\.1:/, ':')} ${n}`).join(' · ');
    const models = Object.entries(f.by_model || {}).map(([m, d]) => `${m} ${d.done}`).join(' · ');
    box.append(el('div', { class: `ev${f.done ? '' : ' idle'}` },
      el('div', { class: 'head' }, el('b', { class: 'mono' }, label),
        el('span', { class: f.errors ? 'warn' : '' }, `errors ${f.errors}${f.bad_lines ? ` · bad lines ${f.bad_lines}` : ''}`)),
      bar(pct, `${f.done} / ${f.total ?? '?'}${f.total ? ` (${pct.toFixed(1)} %)` : ''}`),
      el('div', { class: 'ups mono' }, `per upstream: ${ups || '-'}${models ? `   models: ${models}` : ''}`)));
  }
  $('evaltotal').textContent = `${done} answered · ${errs} errors`;
}

function renderAges(s) {
  const now = Date.now();
  const sa = $('statsage');
  if (!s.dash?.ok || s.error) {
    sa.textContent = `stats error: ${s.dash?.error || s.error}`;
    sa.className = 'r warn';
  } else {
    const a = ago(now - Date.parse(s.ts_utc));
    sa.textContent = `box time ${s.ts_utc?.slice(11, 19)} · ${a} s ago`;
    sa.className = a > 10 ? 'r warn' : 'r';
  }
  const va = $('vastage');
  const m = s.dash?.vast_shot_mtime_ms;
  va.textContent = m ? `captured ${utcText(new Date(m)).slice(11)} · ${ago(now - m)} s ago` : 'no screenshot';
  va.className = m && now - m > 60000 ? 'r warn' : 'r';
}

function loadVast(mtime) {
  return new Promise((resolve) => {
    if (!mtime) return resolve(false);
    if (mtime === vastMtime) return resolve(true);
    const img = $('vast');
    img.onload = () => { img.style.display = 'block'; $('vastnone').style.display = 'none'; vastMtime = mtime; resolve(true); };
    img.onerror = () => resolve(false);
    img.src = `/vast.jpg?t=${mtime}`;
  });
}

async function refresh() {
  let s;
  try {
    const r = await fetch('/api/stats', { cache: 'no-store' });
    s = await r.json();
  } catch (e) {
    s = { dash: { ok: false, error: `dashboard server: ${e.message}` } };
  }
  last = s;
  if (s.dash?.ok && !s.error) {
    renderCorner(s);
    renderGpus(s);
    renderTrain(s);
    renderEval(s);
  }
  renderAges(s);
  await loadVast(s.dash?.vast_shot_mtime_ms);
  return s;
}

// For capture.mjs: fetch + render now, wait for the image, then the next paint.
window.__dashReady = async () => {
  const s = await refresh();
  tickClock();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { ok: !!s.dash?.ok && !s.error, phase: s.phase || null, ts_utc: s.ts_utc || null };
};
window.__dashLast = () => last;

tickClock();
setInterval(tickClock, 200);
refresh();
setInterval(refresh, POLL_MS);
