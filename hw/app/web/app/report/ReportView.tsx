'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Report } from '@/app/api/_lib/data';

const REFRESH_MS = 5000;

function tenths(n: number): string {
  return (n / 10).toFixed(1);
}

export function ReportView({ initial }: { initial: Report }) {
  const [report, setReport] = useState<Report>(initial);
  const [date, setDate] = useState(initial.date);
  const [error, setError] = useState('');
  const want = useRef(initial.date); // the date the user asked for last (late answers for other dates are dropped)

  const load = useCallback(async (d: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    try {
      const res = await fetch(`/api/report?date=${encodeURIComponent(d)}`, { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (res.status === 401) return window.location.assign('/login');
      if (res.status === 403) return window.location.assign('/login?denied=1');
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) throw new Error(body.error || `HTTP ${res.status}`);
      if (want.current !== d) return;
      setReport(body as Report);
      setError('');
    } catch (err) {
      setError(`โหลดรายงานไม่สำเร็จ: ${(err as Error).message}`);
    }
  }, []);

  function change(d: string) {
    setDate(d);
    want.current = d;
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      window.history.replaceState(null, '', `/report?date=${d}`);
      void load(d);
    }
  }

  useEffect(() => {
    const t = setInterval(() => void load(want.current), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const shown = report.date === date ? report : null;

  return (
    <>
      <div className="card row">
        <label htmlFor="report-date">วันที่ (Asia/Bangkok)</label>
        <input
          id="report-date"
          type="date"
          value={date}
          onChange={(e) => change(e.target.value)}
          data-testid="report-date"
        />
        <a className="btn secondary" href={`/api/report/csv?date=${encodeURIComponent(date)}`} download data-testid="report-export-csv">
          ส่งออก CSV
        </a>
        <span className="hint">
          ข้อ {report.problem} · แดงเมื่อ ok_rate &lt; {tenths(report.redBelowTenths)} · ok_rate = OK ÷ (OK+WARN+ALERT) × 100
        </span>
      </div>
      <p className="error" role="alert">
        {error}
      </p>
      <div className="wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>หน่วยงาน</th>
              <th>ทั้งหมด</th>
              <th>OK</th>
              <th>WARN</th>
              <th>ALERT</th>
              <th>INVALID</th>
              <th>ERROR</th>
              <th>ok_rate</th>
              <th>แจ้งเตือน</th>
            </tr>
          </thead>
          <tbody>
            {(shown?.rows ?? []).map((r) => (
              <tr
                key={r.unit}
                className={r.alertFlag === 'red' ? 'red' : undefined}
                data-testid="report-row"
                data-unit={r.unit}
                data-ok-rate={r.okRate}
                data-alert={r.alertFlag}
                data-total={r.total}
                data-n-ok={r.ok}
                data-n-warn={r.warn}
                data-n-alert={r.alert}
                data-n-invalid={r.invalid}
                data-n-error={r.error}
              >
                <td>{r.unit}</td>
                <td className="num">{r.total}</td>
                <td className="num">{r.ok}</td>
                <td className="num">{r.warn}</td>
                <td className="num">{r.alert}</td>
                <td className="num">{r.invalid}</td>
                <td className="num">{r.error}</td>
                <td className="num">{r.okRate}</td>
                <td>{r.alertFlag === 'red' ? <span className="badge st-ALERT">แดง</span> : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
