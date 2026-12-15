'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { UpstreamRow } from '@/lib/dispatcher/telemetry';

const REFRESH_MS = 2000;

interface Data {
  pending: number;
  upstreams: UpstreamRow[];
  paused: boolean;
}

function utc(iso: string | null): string {
  return iso ? `${iso.slice(11, 19)} UTC` : '';
}

export function TelemetryView({ initial }: { initial: Data }) {
  const [data, setData] = useState<Data>(initial);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch('/api/telemetry', { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (res.status === 401) return window.location.assign('/login');
      if (res.status === 403) return window.location.assign('/login?denied=1');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const b = await res.json();
      setData({ pending: b.pending, upstreams: b.upstreams ?? [], paused: !!b.dispatcher?.paused });
      setError('');
    } catch (err) {
      setError(`โหลดสถานะไม่สำเร็จ: ${(err as Error).message}`);
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  return (
    <>
      <div className="card row">
        <div>
          <div className="hint">รายการปกติที่รอ (QUEUED + PROCESSING)</div>
          <div className="big" data-testid="telemetry-pending">
            {data.pending}
          </div>
        </div>
        <div style={{ marginLeft: 32 }}>
          <div className="hint">Dispatcher</div>
          <span className={`badge ${data.paused ? 'state-down' : 'state-up'}`}>{data.paused ? 'หยุด' : 'ทำงาน'}</span>
        </div>
      </div>
      <p className="error" role="alert">
        {error}
      </p>
      <div className="wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>upstream</th>
              <th>สถานะ</th>
              <th>จำนวนคำตอบ</th>
              <th>ผลล่าสุด</th>
              <th>เวลาล่าสุด</th>
              <th>ตอบ 200 ล่าสุด</th>
            </tr>
          </thead>
          <tbody>
            {data.upstreams.map((u) => (
              <tr key={u.upstream} data-testid="upstream-row" data-upstream={u.upstream} data-state={u.state} data-count={u.count}>
                <td className="mono">{u.upstream}</td>
                <td>
                  <span className={`badge state-${u.state}`}>{u.state}</span>
                </td>
                <td className="num">{u.count}</td>
                <td>{u.lastStatus === null ? '' : u.lastStatus === 0 ? 'เชื่อมต่อไม่ได้' : `HTTP ${u.lastStatus}`}</td>
                <td className="mono">{utc(u.lastAt)}</td>
                <td className="mono">{utc(u.lastOkAt)}</td>
              </tr>
            ))}
            {data.upstreams.length === 0 ? (
              <tr>
                <td colSpan={6} className="hint">
                  ยังไม่มีคำขอไปยัง upstream ตั้งแต่ reset
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
