import { NextResponse, type NextRequest } from 'next/server';
import { checkLogin, homePath, setSessionCookie } from '@/lib/auth';
import { jsonError, readFields, redirectTo, wantsRedirect } from '../../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST /api/auth/login · JSON {username, password} or a form post.
// fetch: 200 {ok, user, redirect} + Set-Cookie hw_session · 401 {ok:false, error} (show it in login-error).
// browser form post: 303 to the role's home page, or 303 /login?error=1.
export async function POST(req: NextRequest) {
  const form = wantsRedirect(req);
  const f = await readFields(req);
  const user = await checkLogin(String(f.username ?? ''), String(f.password ?? ''));
  if (!user) return form ? redirectTo(req, '/login?error=1') : jsonError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  const to = homePath(user.role);
  const res = form
    ? redirectTo(req, to)
    : NextResponse.json({ ok: true, user: { username: user.username, role: user.role, unit: user.unit }, redirect: to });
  return setSessionCookie(res, user);
}
