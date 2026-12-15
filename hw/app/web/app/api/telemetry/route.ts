import { NextResponse, type NextRequest } from 'next/server';
import { requireApi } from '@/lib/auth';
import { dispatcherInfo, getTelemetry, isPaused } from '@/lib/dispatcher';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/telemetry — admin only (G12). {pending (telemetry-pending = normal QUEUED + PROCESSING),
// upstreams:[{upstream, count, state:'up'|'down', lastOk, lastStatus, lastAt, lastOkAt}], dispatcher}
export async function GET(req: NextRequest) {
  const a = requireApi(req, 'telemetry');
  if (a.response) return a.response;
  const [t, paused] = await Promise.all([getTelemetry(), isPaused()]);
  return NextResponse.json({ ok: true, ...t, dispatcher: { ...dispatcherInfo(), paused } }, { headers: { 'Cache-Control': 'no-store' } });
}
