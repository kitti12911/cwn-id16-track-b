// Sessions and permissions (brief G12, SPEC section 5).
//
// Session = signed cookie `hw_session`: base64url(JSON payload) + '.' + base64url(HMAC-SHA256(payload, SESSION_SECRET)).
// No session table: the payload carries uid / username / role / unit / exp, the signature makes it tamper-proof.
// Passwords: bcryptjs (seeded by db/seed.ts). Node runtime only (node:crypto): use from route handlers and
// server components, not from Edge middleware.
//
// Pages (server components): `const s = await requirePage('results')` → redirects to /login when not signed in or
// not allowed (brief: "ต้องถูกพากลับ /login หรือได้รหัส 403"). API routes: `requireApi(req, 'submit')` → 401 / 403.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse, type NextRequest } from 'next/server';
import { query } from './db';
import { getEnv } from './env';
import { can, visibleUnits, type Action, type Role } from './rules';

export { can, visibleUnits };
export type { Action, Role };

export const SESSION_COOKIE = 'hw_session';
export const SESSION_MAX_AGE_S = 12 * 60 * 60;

export interface Session {
  uid: number;
  username: string;
  role: Role;
  unit: string | null; // U1 / U2 for submitters, null for reviewer (all units) and admin
  exp: number; // unix seconds
}

const ROLES: readonly Role[] = ['submitter', 'reviewer', 'admin'];

// ---------------------------------------------------------------------------------------------------------------
// Token

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function mac(payload: string, secret = getEnv().SESSION_SECRET): Buffer {
  return createHmac('sha256', secret).update(payload).digest();
}

export function signSession(s: Omit<Session, 'exp'> & { exp?: number }, secret?: string): string {
  const exp = s.exp ?? Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_S;
  const payload = b64url(Buffer.from(JSON.stringify({ uid: s.uid, username: s.username, role: s.role, unit: s.unit, exp })));
  return `${payload}.${b64url(mac(payload, secret))}`;
}

/** the session in a cookie value, or null when missing, forged, malformed or expired */
export function verifySession(token: string | null | undefined, secret?: string, nowS = Date.now() / 1000): Session | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const payload = token.slice(0, dot);
  let sig: Buffer;
  try {
    sig = Buffer.from(token.slice(dot + 1), 'base64url');
  } catch {
    return null;
  }
  const want = mac(payload, secret);
  if (sig.length !== want.length || !timingSafeEqual(sig, want)) return null;
  let s: unknown;
  try {
    s = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!s || typeof s !== 'object') return null;
  const o = s as Record<string, unknown>;
  if (typeof o.uid !== 'number' || typeof o.username !== 'string' || typeof o.exp !== 'number') return null;
  if (!ROLES.includes(o.role as Role)) return null;
  if (o.unit !== null && typeof o.unit !== 'string') return null;
  if (o.exp <= nowS) return null;
  return { uid: o.uid, username: o.username, role: o.role as Role, unit: o.unit as string | null, exp: o.exp };
}

// ---------------------------------------------------------------------------------------------------------------
// Login

// bcrypt hash of a random string: compared when the user does not exist, so both paths take the same time
let dummyHash: string | null = null;
function getDummyHash(): string {
  dummyHash ??= bcrypt.hashSync(randomBytes(16).toString('hex'), 10);
  return dummyHash;
}

/** username + password → session (not yet signed), or null on a wrong username or password */
export async function checkLogin(username: string, password: string): Promise<Omit<Session, 'exp'> | null> {
  const name = (username ?? '').trim();
  if (!name || typeof password !== 'string' || password === '') return null;
  const { rows } = await query<{ id: number; username: string; password_hash: string; role: Role; unit: string | null }>(
    'SELECT id, username, password_hash, role, unit FROM users WHERE username = $1',
    [name],
  );
  const u = rows[0];
  const ok = await bcrypt.compare(password, u?.password_hash ?? getDummyHash());
  if (!u || !ok) return null;
  return { uid: u.id, username: u.username, role: u.role, unit: u.unit };
}

export function sessionCookieOptions(maxAge = SESSION_MAX_AGE_S) {
  return { httpOnly: true, sameSite: 'lax' as const, path: '/', secure: false, maxAge };
}

export function setSessionCookie(res: NextResponse, s: Omit<Session, 'exp'>): NextResponse {
  res.cookies.set(SESSION_COOKIE, signSession(s), sessionCookieOptions());
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, '', sessionCookieOptions(0));
  return res;
}

/** first page after login for a role */
export function homePath(role: Role): string {
  return role === 'admin' ? '/telemetry' : role === 'reviewer' ? '/results' : '/submit';
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the session

/** session of the current request (server components, route handlers) */
export function getSession(): Session | null {
  return verifySession(cookies().get(SESSION_COOKIE)?.value);
}

export function sessionFromRequest(req: NextRequest | Request): Session | null {
  if ('cookies' in req && typeof (req as NextRequest).cookies?.get === 'function')
    return verifySession((req as NextRequest).cookies.get(SESSION_COOKIE)?.value);
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return verifySession(decodeURIComponent(part.slice(i + 1).trim()));
  }
  return null;
}

/** pages: the session, or redirect to /login (not signed in, or the role may not do `action`) */
export function requirePage(action?: Action): Session {
  const s = getSession();
  if (!s) redirect('/login');
  if (action && !can(s.role, action)) redirect('/login?denied=1');
  return s;
}

/** API: { session } or a ready 401 / 403 JSON response */
export function requireApi(
  req: NextRequest | Request,
  action?: Action,
): { session: Session; response?: undefined } | { session?: undefined; response: NextResponse } {
  const session = sessionFromRequest(req);
  if (!session) return { response: NextResponse.json({ ok: false, error: 'กรุณาเข้าสู่ระบบ' }, { status: 401 }) };
  if (action && !can(session.role, action))
    return { response: NextResponse.json({ ok: false, error: 'ไม่มีสิทธิ์' }, { status: 403 }) };
  return { session };
}
