'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ResultRow } from '@/app/api/_lib/data';

const REFRESH_MS = 2000;

function answerText(a: unknown): string {
  if (a === null || a === undefined) return '';
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

function bkk(iso: string | null): string {
  if (!iso) return '';
  return new Date(Date.parse(iso) + 7 * 3600 * 1000).toISOString().slice(5, 19).replace('T', ' ');
}

interface Dialog {
  id: number;
  item: string;
  unit: string;
  current: string;
  status: string;
  reason: string;
  error: string;
  busy: boolean;
}

export function ResultsTable({ initialRows, statuses }: { initialRows: ResultRow[]; statuses: string[] }) {
  const [rows, setRows] = useState<ResultRow[]>(initialRows);
  const [updated, setUpdated] = useState<string>('');
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch('/api/results', { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (res.status === 401) return window.location.assign('/login');
      if (res.status === 403) return window.location.assign('/login?denied=1');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      setRows(body.rows ?? []);
      setUpdated(new Date().toISOString().slice(11, 19));
      setLoadError('');
    } catch (err) {
      setLoadError(`โหลดผลไม่สำเร็จ: ${(err as Error).message}`);
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  function open(r: ResultRow) {
    setDialog({
      id: r.id,
      item: r.item,
      unit: r.unit,
      current: r.status,
      status: statuses.includes(r.status) ? r.status : statuses[0],
      reason: '',
      error: '',
      busy: false,
    });
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!dialog) return;
    const d = dialog;
    setDialog({ ...d, busy: true, error: '' });
    try {
      const res = await fetch('/api/override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ itemId: d.id, status: d.status, reason: d.reason }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        setDialog({ ...d, busy: false, error: body.error || `แก้ผลไม่สำเร็จ (HTTP ${res.status})` });
        return;
      }
      setRows((rs) => rs.map((r) => (r.id === d.id ? { ...r, status: body.status, originalStatus: body.originalStatus } : r)));
      setDialog(null);
      void refresh();
    } catch {
      setDialog({ ...d, busy: false, error: 'ติดต่อเซิร์ฟเวอร์ไม่ได้' });
    }
  }

  const final = rows.filter((r) => r.status !== 'QUEUED' && r.status !== 'PROCESSING').length;

  return (
    <>
      <p className="hint">
        {rows.length} รายการ · เสร็จแล้ว {final} · รีเฟรชทุก 2 วินาที{updated ? ` · ล่าสุด ${updated} UTC` : ''}
        {loadError ? <span className="error"> · {loadError}</span> : null}
      </p>
      <div className="wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>#</th>
              <th>ชุด</th>
              <th>รายการ</th>
              <th>หน่วยงาน</th>
              <th>ด่วน</th>
              <th>สถานะ</th>
              <th>สถานะเดิม</th>
              <th>seq</th>
              <th>ครั้ง</th>
              <th>upstream</th>
              <th>request id</th>
              <th>คำตอบ</th>
              <th>รับเมื่อ (BKK)</th>
              <th>แก้ผล</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                data-testid="result-row"
                data-item={r.item}
                data-unit={r.unit}
                data-urgent={r.urgent ? 'true' : 'false'}
                data-status={r.status}
                data-original-status={r.originalStatus ?? ''}
                data-seq={r.seq ?? ''}
                data-attempts={r.attempts}
                data-upstream={r.upstream ?? ''}
                data-request-id={r.requestId ?? ''}
              >
                <td className="num hint">{r.id}</td>
                <td className="num">
                  <a href={`/batch/${r.batchId}`} data-testid="batch-link">
                    #{r.batchId}
                  </a>
                </td>
                <td className="clip" title={r.text ?? r.item}>
                  {r.kind === 'text' ? `${r.item}. ${r.text ?? ''}` : r.item}
                </td>
                <td>{r.unit}</td>
                <td>{r.urgent ? 'ด่วน' : ''}</td>
                <td>
                  <span className={`badge st-${r.status}`}>{r.status}</span>
                </td>
                <td>
                  {r.override ? (
                    <span title={`${r.override.by}: ${r.override.reason}`}>
                      {r.originalStatus} → {r.status} ({r.override.by})
                    </span>
                  ) : (
                    (r.originalStatus ?? '')
                  )}
                </td>
                <td className="num">{r.seq ?? ''}</td>
                <td className="num">{r.attempts}</td>
                <td className="mono">{r.upstream ?? ''}</td>
                <td className="mono">{r.requestId ?? ''}</td>
                <td className="mono clip" title={r.lastError ?? answerText(r.answer)}>
                  {r.status === 'ERROR' && r.lastError ? r.lastError : answerText(r.answer)}
                </td>
                <td className="mono">{bkk(r.receivedAt)}</td>
                <td>
                  {r.canOverride ? (
                    <button type="button" className="small secondary" onClick={() => open(r)} data-testid="override-open">
                      แก้ผล
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog ? (
        <div className="overlay" onClick={(e) => e.target === e.currentTarget && !dialog.busy && setDialog(null)}>
          <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="override-title" onSubmit={send}>
            <h1 id="override-title">
              แก้ผล · {dialog.item} ({dialog.unit})
            </h1>
            <p className="hint">สถานะปัจจุบัน {dialog.current}</p>
            <div className="field">
              <label htmlFor="override-status">สถานะใหม่</label>
              <select
                id="override-status"
                value={dialog.status}
                onChange={(e) => setDialog({ ...dialog, status: e.target.value })}
                data-testid="override-status"
              >
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="override-reason">เหตุผล (อย่างน้อย 10 ตัวอักษร)</label>
              <textarea
                id="override-reason"
                value={dialog.reason}
                onChange={(e) => setDialog({ ...dialog, reason: e.target.value })}
                data-testid="override-reason"
              />
            </div>
            <p className="error" role="alert" data-testid="override-error">
              {dialog.error}
            </p>
            <div className="row">
              <button type="submit" disabled={dialog.busy} data-testid="override-submit">
                บันทึก
              </button>
              <button type="button" className="secondary" disabled={dialog.busy} onClick={() => setDialog(null)}>
                ยกเลิก
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
