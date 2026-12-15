import { NextResponse, type NextRequest } from 'next/server';
import { dispatcherInfo, isPaused, pause, resume } from '@/lib/dispatcher';
import { jsonError, readFields, testApiGuard } from '../../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST /api/test/dispatcher {"paused": true|false} (ENABLE_TEST_API=1 + X-Test-Key) → {ok, paused}
// GET → {ok, paused, …dispatcherInfo}
export async function POST(req: NextRequest) {
  const denied = testApiGuard(req);
  if (denied) return denied;
  const f = await readFields(req);
  const p = f.paused === 'true' ? true : f.paused === 'false' ? false : f.paused;
  if (typeof p !== 'boolean') return jsonError(400, 'body must be {"paused": true|false}');
  if (p) await pause();
  else await resume();
  return NextResponse.json({ ok: true, paused: await isPaused() });
}

export async function GET(req: NextRequest) {
  const denied = testApiGuard(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, ...dispatcherInfo(), paused: await isPaused() });
}
