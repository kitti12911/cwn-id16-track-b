import { NextResponse, type NextRequest } from 'next/server';
import { can, homePath, requireApi } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/auth/me → 200 {username, role, unit, home, can:{submit,results,override,report,telemetry}} · 401
export async function GET(req: NextRequest) {
  const a = requireApi(req);
  if (a.response) return a.response;
  const s = a.session;
  return NextResponse.json({
    ok: true,
    username: s.username,
    role: s.role,
    unit: s.unit,
    home: homePath(s.role),
    can: Object.fromEntries((['submit', 'results', 'override', 'report', 'telemetry'] as const).map((x) => [x, can(s.role, x)])),
  });
}
