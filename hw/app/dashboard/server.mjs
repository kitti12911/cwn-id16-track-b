#!/usr/bin/env node
// Live Training Dashboard server (brief "ขั้นที่ 4", SPEC section 8). Runs on the Mac, no dependencies.
//
//   node server.mjs                      # stats from STATS_URL (SSH tunnel to ai/common/stats_server.py)
//   node server.mjs --demo               # fake changing stats, no box needed (offline test)
//   node server.mjs --stats-file x.json  # a fixed stats JSON (e.g. demo/stats.json)
//
// GET /            the 1280x720 page          GET /api/stats   stats JSON (+ dash meta)
// GET /vast.jpg    latest Vast.ai screenshot written by capture.mjs into $DASH_WORK/vast/latest.jpg
//
// Env: DASH_PORT (3440) · STATS_URL (http://127.0.0.1:9100/stats) · DASH_WORK (~/hw-dashboard, outside the repo)
//      NONCE (fallback when the stats JSON has none)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoStats } from './lib/demo.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

const PORT = Number(opt('--port', process.env.DASH_PORT || 3440));
const STATS_URL = opt('--stats-url', process.env.STATS_URL || 'http://127.0.0.1:9100/stats');
const STATS_FILE = opt('--stats-file', null);
const DEMO = flag('--demo');
const WORK = path.resolve(opt('--work', process.env.DASH_WORK || path.join(os.homedir(), 'hw-dashboard')));
const VAST_SHOT = path.join(WORK, 'vast', 'latest.jpg');
const START = Date.now();

async function getStats() {
  if (DEMO) return demoStats((Date.now() - START) / 1000);
  if (STATS_FILE) return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
  if (!SLOW) return fetchStats(3000);
  if (!lastStats) throw new Error(lastErr || 'no stats yet (slow link: first fetch still running)');
  return lastStats;
}

async function fetchStats(ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(STATS_URL, { signal: ctl.signal, cache: 'no-store' });
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

// Slow link (16 Dec, real B box: ~5 KB/s box -> Mac): STATS_TIMEOUT_MS > 3000 switches to a background poller that
// keeps the last good stats JSON; its own ts_utc ("box time … s ago" on the page) shows how old it is.
const SLOW = Number(process.env.STATS_TIMEOUT_MS || 0) > 3000;
let lastStats = null;
let lastErr = null;
async function poll() {
  for (;;) {
    try { lastStats = await fetchStats(Number(process.env.STATS_TIMEOUT_MS)); lastErr = null; }
    catch (e) { lastErr = String(e.message || e); }
    await new Promise((r) => setTimeout(r, 2000));
  }
}
if (SLOW && !DEMO && !STATS_FILE) poll();

function vastInfo() {
  try {
    const st = fs.statSync(VAST_SHOT);
    return { vast_shot_mtime_ms: st.mtimeMs };
  } catch {
    return { vast_shot_mtime_ms: null };
  }
}

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(path.join(HERE, 'public', 'index.html')));
    }
    if (url.pathname === '/app.js') {
      return send(res, 200, 'text/javascript; charset=utf-8', fs.readFileSync(path.join(HERE, 'public', 'app.js')));
    }
    if (url.pathname === '/api/stats') {
      const meta = { ...vastInfo(), source: DEMO ? 'demo' : STATS_FILE ? 'file' : STATS_URL, env_nonce: process.env.NONCE || null };
      try {
        const stats = await getStats();
        return send(res, 200, 'application/json', JSON.stringify({ ...stats, dash: { ok: true, ...meta } }));
      } catch (e) {
        return send(res, 200, 'application/json', JSON.stringify({ dash: { ok: false, error: String(e.message || e), ...meta } }));
      }
    }
    if (url.pathname === '/vast.jpg') {
      if (!fs.existsSync(VAST_SHOT)) return send(res, 404, 'text/plain', 'no Vast.ai screenshot yet');
      return send(res, 200, 'image/jpeg', fs.readFileSync(VAST_SHOT));
    }
    send(res, 404, 'text/plain', 'not found');
  } catch (e) {
    send(res, 500, 'text/plain', String(e.stack || e));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const src = DEMO ? 'demo stats' : STATS_FILE ? `stats file ${STATS_FILE}` : STATS_URL;
  console.log(`dashboard on http://127.0.0.1:${PORT}/ (${src}) · Vast.ai shot: ${VAST_SHOT}`);
});
