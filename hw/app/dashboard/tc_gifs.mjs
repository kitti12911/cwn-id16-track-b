#!/usr/bin/env node
// Test Case GIFs, brief D4 (L443) · rubric D4a (L975) · caps L639: evidence/gif/TC-*.gif, one per Test Case.
// Usage: node tc_gifs.mjs [--results test-results/results.json] [--out-dir ../../evidence/gif] [options]
//
// Reads the Playwright JSON report (reporter `json`, outputFile test-results/results.json), finds the Test Case id(s)
// in each test title (default regex TC-…, e.g. "TC-R1-2 …" or "… (06 TC-SUM-1)") and turns that test's `video`
// attachments (one webm per browser context, in context order) into <id>.gif: 10 fps · 960 px wide · <= 20 s
// (sped up to fit, whole story kept) · <= 3 MB. A Test Case found in several tests gets their videos in file order.
// Also writes tc_gifs.json (id, result, tests, gif, bytes, seconds, speed) for TEST-REPORT.md and checks that all
// GIFs in the folder stay <= 90 MB. Exit 1 when a Test Case has no video, a GIF breaks a cap, or the total is over.
// Options: --id-regex RE (e.g. 'V\d+' to try it on the kit's V tests) · --only ID[,ID] · --list (mapping only,
//          no GIFs) · --md FILE (a | Test Case | ผล | GIF | table to paste into TEST-REPORT.md)
// Needs ffmpeg + ffprobe. Videos come from tests/conformance (helpers.ts openLogin: recordVideo 960 x 540).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkGif, gifTotalBytes, GIF_CAP, toGif } from './lib/gif.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ID_RE = 'TC-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*';

/** every test of a Playwright JSON report: { title (describe › … › test), file, status, videos[] } (last retry) */
export function testsOf(report, baseDir = '.') {
  const out = [];
  const walk = (suite, names) => {
    const here = suite.title && !/\.(spec|test)\.[cm]?[jt]s$/.test(suite.title) ? [...names, suite.title] : names;
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        const r = (t.results || []).at(-1);
        if (!r) continue;
        const videos = (r.attachments || [])
          .filter((a) => a.path && (a.name === 'video' || /^video\//.test(a.contentType || '')))
          .map((a) => path.resolve(baseDir, a.path));
        out.push({ title: [...here, spec.title].join(' › '), file: spec.file || suite.file, line: spec.line,
          status: r.status, videos });
      }
    }
    for (const s of suite.suites || []) walk(s, here);
  };
  for (const s of report.suites || []) walk(s, []);
  return out;
}

/** Test Case id -> { id, tests: [title], status (worst), videos: [file] }, in report order */
export function mapIds(tests, idRe = DEFAULT_ID_RE) {
  const re = new RegExp(`(?<![A-Za-z0-9-])(${idRe})(?![A-Za-z0-9])`, 'g');
  const rank = { passed: 0, skipped: 1, flaky: 2, failed: 3, timedOut: 3, interrupted: 3 };
  const map = new Map();
  const noId = [];
  for (const t of tests) {
    const ids = [...new Set([...t.title.matchAll(re)].map((m) => m[1]))];
    if (!ids.length) { noId.push(t.title); continue; }
    for (const id of ids) {
      const e = map.get(id) || { id, tests: [], status: 'passed', videos: [] };
      e.tests.push(t.title);
      if ((rank[t.status] ?? 3) > (rank[e.status] ?? 0)) e.status = t.status;
      e.videos.push(...t.videos);
      map.set(id, e);
    }
  }
  return { cases: [...map.values()], noId };
}

/** file name for an id: TC-R1-2 -> TC-R1-2.gif; anything else is made safe */
export const gifName = (id) => `${id.replace(/[^A-Za-z0-9._-]+/g, '_')}.gif`;

const RESULT_TH = { passed: 'ผ่าน', failed: 'ไม่ผ่าน', timedOut: 'ไม่ผ่าน (หมดเวลา)', skipped: 'ข้าม', interrupted: 'ไม่ผ่าน (ถูกหยุด)' };

export function mdTable(rows) {
  const lines = ['| Test Case | ผล | GIF |', '| --- | --- | --- |'];
  for (const r of rows) {
    lines.push(`| ${r.id} | ${RESULT_TH[r.status] || r.status} | ${r.gif ? `[${path.basename(r.gif)}](../evidence/gif/${path.basename(r.gif)})` : 'ไม่มี'} |`);
  }
  return `${lines.join('\n')}\n`;
}

export function options(args) {
  const get = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
  return {
    results: path.resolve(get('--results', path.join(HERE, '..', 'tests', 'conformance', 'test-results', 'results.json'))),
    outDir: path.resolve(get('--out-dir', path.join(HERE, '..', '..', 'evidence', 'gif'))),
    idRe: get('--id-regex', DEFAULT_ID_RE),
    only: get('--only', null)?.split(',').map((s) => s.trim()).filter(Boolean) || null,
    list: args.includes('--list'),
    md: get('--md', null),
    help: args.includes('--help') || args.includes('-h'),
  };
}

export async function run(o, log = console.log) {
  const report = JSON.parse(fs.readFileSync(o.results, 'utf8'));
  // attachment paths in the report are absolute; relative ones are taken from the report's folder
  const tests = testsOf(report, path.dirname(o.results));
  let { cases, noId } = mapIds(tests, o.idRe);
  if (o.only) cases = cases.filter((c) => o.only.includes(c.id));
  if (noId.length) log(`note: ${noId.length} test(s) without an id matching /${o.idRe}/ (no GIF): ${noId.slice(0, 3).join(' | ')}${noId.length > 3 ? ' …' : ''}`);
  if (!cases.length) throw new Error(`no test title matches /${o.idRe}/ in ${o.results}`);
  const rows = [];
  let bad = 0;
  fs.mkdirSync(o.outDir, { recursive: true });
  for (const c of cases) {
    const videos = c.videos.filter((v) => fs.existsSync(v) && fs.statSync(v).size > 0);
    const row = { id: c.id, status: c.status, tests: c.tests, videos: videos.length, gif: null, problems: [] };
    if (!videos.length) {
      row.problems.push(c.videos.length ? 'video files missing (test-results cleaned?)' : 'no video attachment (PW_VIDEO=off?)');
    } else if (!o.list) {
      const out = path.join(o.outDir, gifName(c.id));
      try {
        const g = await toGif(videos.map((file) => ({ file })), out);
        const chk = await checkGif(out);
        Object.assign(row, { gif: out, bytes: chk.bytes, seconds: +chk.seconds.toFixed(2), speed: g.speed,
          sourceSeconds: g.sourceSeconds, colors: g.colors });
        row.problems.push(...chk.problems);
      } catch (e) {
        row.problems.push(e.message);
      }
    }
    if (row.problems.length) bad += 1;
    log(`${c.id.padEnd(14)} ${String(c.status).padEnd(8)} ${videos.length} video(s) ${row.gif ? `-> ${path.basename(row.gif)} ${(row.bytes / 1048576).toFixed(2)} MB ${row.seconds} s x${row.speed}` : ''}${row.problems.length ? `  PROBLEM: ${row.problems.join('; ')}` : ''}`);
    rows.push(row);
  }
  const total = gifTotalBytes(o.outDir);
  const summary = { results: o.results, idRegex: o.idRe, cap: GIF_CAP, totalGifBytes: total,
    totalOk: total <= GIF_CAP.totalBytes, cases: rows };
  if (!o.list) {
    fs.writeFileSync(path.join(o.outDir, 'tc_gifs.json'), `${JSON.stringify(summary, null, 2)}\n`);
    log(`all GIFs in ${o.outDir}: ${(total / 1048576).toFixed(1)} MB (cap ${GIF_CAP.totalBytes / 1048576} MB)${summary.totalOk ? '' : '  PROBLEM: over the cap'}`);
  }
  if (o.md) fs.writeFileSync(o.md, mdTable(rows));
  return { ...summary, bad: bad + (summary.totalOk ? 0 : 1) };
}

async function main() {
  const o = options(process.argv.slice(2));
  if (o.help) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^#!.*\n/, '').replace(/^\/\/ ?/gm, ''));
    return;
  }
  const r = await run(o);
  if (r.bad) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => { console.error(`tc_gifs: ${e.message}`); process.exit(1); });
}
