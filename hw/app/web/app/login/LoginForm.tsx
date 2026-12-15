'use client';

import { useState, type FormEvent } from 'react';

export function LoginForm({ initialError }: { initialError: string }) {
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: fd.get('username') ?? '', password: fd.get('password') ?? '' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        setError(body.error || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        setBusy(false);
        return;
      }
      window.location.assign(body.redirect || '/');
    } catch {
      setError('ติดต่อเซิร์ฟเวอร์ไม่ได้');
      setBusy(false);
    }
  }

  // method/action = fallback when JavaScript is not running yet (the API answers 303)
  return (
    <form method="post" action="/api/auth/login" onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="username">ชื่อผู้ใช้</label>
        <input id="username" name="username" type="text" autoComplete="username" data-testid="login-username" />
      </div>
      <div className="field">
        <label htmlFor="password">รหัสผ่าน</label>
        <input id="password" name="password" type="password" autoComplete="current-password" data-testid="login-password" />
      </div>
      <p className="error" role="alert" data-testid="login-error">
        {error}
      </p>
      <button type="submit" disabled={busy} data-testid="login-submit">
        เข้าสู่ระบบ
      </button>
    </form>
  );
}
