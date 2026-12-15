// Fake, changing stats in the stats_server.py JSON shape (same as `python -m ai.common.stats_server --demo`).
// One "run" every 6 minutes: train for 4 minutes, eval for 2 minutes.

const iso = (ms) => new Date(ms).toISOString();

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function thin(rows, n) {
  if (rows.length <= n) return rows;
  const step = (rows.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => rows[Math.round(i * step)]);
}

function splitUp(n) {
  const ups = ['127.0.0.1:8101', '127.0.0.1:8102', '127.0.0.1:8201', '127.0.0.1:8202'];
  if (!n) return {};
  return Object.fromEntries(ups.map((u, i) => [u, Math.floor(n / 4) + (i < n % 4 ? 1 : 0)]));
}

export function demoStats(elapsedS) {
  const t0 = Date.now() - elapsedS * 1000;
  const cyc = elapsedS % 360;
  const phase = cyc < 240 ? 'train' : 'eval';
  const steps = Math.floor(Math.min(cyc, 240) * 2) + 1;
  const r = rng(7);
  const tag = 'hw-7a-k7m2qx';
  const pts = [];
  for (let s = 0; s < steps; s++) {
    const loss = 0.35 + 2.2 * Math.exp(-s / 140) + (r() - 0.5) * 0.16;
    pts.push({ tag, ts_utc: iso(t0 + s * 500), step: s, epoch: Math.floor(s / 96), train_loss: +loss.toFixed(4),
      lr: 1e-3 * (1 - s / 500), gpu_mem_mb: 14800 + (s % 7) });
  }
  const val = [];
  for (let e = 0; e < Math.floor(steps / 96); e++) {
    val.push({ tag, ts_utc: iso(t0 + e * 48000), epoch: e, step: e * 96 + 95,
      val_loss: +(0.5 + 1.6 * Math.exp(-e / 1.6)).toFixed(4), val_metric: +(0.9 - 0.6 * Math.exp(-e / 1.8)).toFixed(4) });
  }
  const busy = phase === 'train';
  const gpus = [0, 1].map((i) => ({ index: i, name: 'NVIDIA GeForce RTX 4090',
    util: Math.round((busy ? 90 : 55) + 8 * Math.sin(elapsedS / (5 + i))), mem_used_mb: 15000 + 600 * i,
    mem_total_mb: 24564, power_w: 310 - 20 * i, temp_c: 66 + i }));
  const done = Math.floor(Math.max(0, cyc - 240) * 400 / 120);
  const baseDone = Math.min(done, 200);
  const predDone = Math.max(0, Math.min(done - 200, 200));
  return {
    ts_utc: iso(Date.now()), demo: true, nonce: 'k7m2qxdemo', tag, phase,
    evidence_sha: Math.floor(elapsedS / 60).toString(16).padStart(7, '0'),
    gpus, gpu_error: null,
    train: { rows: pts.length, last: pts[pts.length - 1], points: thin(pts, 600) },
    val: { rows: val },
    eval: { files: {
      val_predictions: { done: 0, total: 120, errors: 0, bad_lines: 0, by_model: {}, by_upstream: {} },
      baseline_predictions: { done: baseDone, total: 200, errors: baseDone > 50 ? 1 : 0, bad_lines: 0,
        by_model: { baseline: { done: baseDone, errors: baseDone > 50 ? 1 : 0 } }, by_upstream: splitUp(baseDone) },
      predictions: { done: predDone, total: 200, errors: 0, bad_lines: 0,
        by_model: predDone ? { trained: { done: predDone, errors: 0 } } : {}, by_upstream: splitUp(predDone) },
    } },
  };
}
