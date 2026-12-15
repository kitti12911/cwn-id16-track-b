'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BatchView } from '@/app/api/_lib/data';

const REFRESH_MS = 2000;
const STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR', 'PENDING'] as const;

export function BatchSummary({ initial }: { initial: BatchView }) {
  const [batch, setBatch] = useState<BatchView>(initial);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch(`/api/batch/${initial.id}`, { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (res.status === 401) return window.location.assign('/login');
      if (res.ok) setBatch((await res.json()).batch);
    } catch {
      // keep the last view; the next tick tries again
    } finally {
      inFlight.current = false;
    }
  }, [initial.id]);

  useEffect(() => {
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const c = batch.counts;
  return (
    <section
      data-testid="batch-summary"
      data-batch={batch.id}
      data-total={batch.size}
      data-n-ok={c.OK}
      data-n-warn={c.WARN}
      data-n-alert={c.ALERT}
      data-n-invalid={c.INVALID}
      data-n-error={c.ERROR}
      data-n-pending={c.PENDING}
    >
      <p className="hint">
        {batch.size} รายการ · รีเฟรชทุก 2 วินาที · <a href="/results">ผลทั้งหมด</a>
      </p>
      <table className="grid">
        <thead>
          <tr>
            {STATUSES.map((st) => (
              <th key={st}>{st === 'PENDING' ? 'รอ/กำลังทำ' : st}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {STATUSES.map((st) => (
              <td key={st} className="num" data-testid="batch-count" data-status={st} data-count={c[st]}>
                {c[st]}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      {batch.top ? (
        <>
          <h2>
            {batch.top.textLabel} · {batch.top.label} ตาม {batch.top.scoreLabel} (เท่ากันเรียงตาม seq)
          </h2>
          <ol>
            {batch.top.rows.map((r) => (
              <li key={r.id} data-testid="batch-top" data-rank={r.rank} data-item={r.item} data-seq={r.seq ?? ''} data-score={r.score}>
                <span className="mono">{r.item}</span> · {batch.top!.scoreLabel} {r.score} · seq {r.seq ?? ''} ·{' '}
                <span data-testid="batch-top-text">{r.text}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}
