import { NextResponse, type NextRequest } from 'next/server';
import { clearSessionCookie } from '@/lib/auth';
import { redirectTo, wantsRedirect } from '../../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST /api/auth/logout → 200 {ok} (fetch) or 303 /login (form) · GET → 303 /login (a plain link works too)
export async function POST(req: NextRequest) {
  return clearSessionCookie(wantsRedirect(req) ? redirectTo(req, '/login') : NextResponse.json({ ok: true }));
}

export async function GET(req: NextRequest) {
  return clearSessionCookie(redirectTo(req, '/login'));
}
