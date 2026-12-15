import { NextResponse } from 'next/server';
import { ping } from '@/lib/db';
import { startupState } from '@/lib/startup-state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 200 {"status":"ok"} once the database answers and migrate + seed + dispatcher start have finished.
export async function GET() {
  const s = startupState();
  if (s.error) return NextResponse.json({ status: 'error', error: s.error }, { status: 503 });
  if (!s.done) return NextResponse.json({ status: 'starting' }, { status: 503 });
  if (!(await ping())) return NextResponse.json({ status: 'error', error: 'database unavailable' }, { status: 503 });
  return NextResponse.json({ status: 'ok' });
}
