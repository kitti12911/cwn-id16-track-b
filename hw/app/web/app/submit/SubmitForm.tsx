'use client';

import { useState, type FormEvent } from 'react';

// Sends the whole form to POST /api/submit as multipart (files → "files", textarea → "text", checkbox → "urgent").
// No check in the browser: the API decides (G1 · G2 · G3 · G6) and a rejection is shown in submit-error.
export function SubmitForm({ kind }: { kind: 'image' | 'text' }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [batchId, setBatchId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError('');
    setNotice('');
    setBatchId(null);
    try {
      const res = await fetch('/api/submit', { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) {
        window.location.assign('/login');
        return;
      }
      if (!res.ok || !body.ok) {
        const retry = res.headers.get('Retry-After');
        const rule = body.rule ? `[${body.rule}] ` : '';
        setError(`${rule}${body.error || `ส่งไม่สำเร็จ (HTTP ${res.status})`}${retry && !String(body.error || '').includes('ลองใหม่ใน') ? ` · ลองใหม่ใน ${retry} วินาที` : ''}`);
        return;
      }
      form.reset();
      setNotice(`รับแล้ว ${body.count} รายการ${body.urgent ? ' (ด่วน)' : ''} · ดูผลที่หน้า ผล`);
      setBatchId(typeof body.batchId === 'number' ? body.batchId : null);
    } catch {
      setError('ติดต่อเซิร์ฟเวอร์ไม่ได้');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} encType="multipart/form-data">
      {kind === 'image' ? (
        <div className="field">
          <label htmlFor="files">ไฟล์ภาพ (เลือกได้หลายไฟล์)</label>
          <input id="files" name="files" type="file" multiple accept="image/jpeg,image/png,.jpg,.jpeg,.png" data-testid="submit-files" />
        </div>
      ) : (
        <div className="field">
          <label htmlFor="text">ข้อความ (1 บรรทัดต่อ 1 ข้อความ)</label>
          <textarea id="text" name="text" spellCheck={false} data-testid="submit-text" />
        </div>
      )}
      <label className="check">
        <input type="checkbox" name="urgent" value="on" data-testid="submit-urgent" /> ด่วน
      </label>
      <p className="error" role="alert" data-testid="submit-error">
        {error}
      </p>
      {notice ? (
        <p className="notice" data-testid="submit-ok">
          {notice}
          {batchId !== null ? (
            <>
              {' · '}
              <a href={`/batch/${batchId}`} data-testid="submit-batch-link">
                ชุดงาน #{batchId}
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      <button type="submit" disabled={busy} data-testid="submit-send">
        {busy ? 'กำลังส่ง…' : 'ส่ง'}
      </button>
    </form>
  );
}
