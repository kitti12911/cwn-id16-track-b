import { NextResponse, type NextRequest } from 'next/server';
import { resetAll } from '@/lib/dispatcher';
import { testApiGuard } from '../../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST /api/test/reset (ENABLE_TEST_API=1 + X-Test-Key): clear items, results, overrides (reports) and telemetry,
// keep users, dispatcher running, data-seq back to 0. dispatcher.resetAll() = hw_reset() under the pick lock + epoch.
export async function POST(req: NextRequest) {
  const denied = testApiGuard(req);
  if (denied) return denied;
  await resetAll();
  return NextResponse.json({ ok: true, paused: false });
}
