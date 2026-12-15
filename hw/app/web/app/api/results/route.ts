import { NextResponse, type NextRequest } from 'next/server';
import { requireApi } from '@/lib/auth';
import { listResults } from '../_lib/data';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/results[?unit=U1] → {rows: ResultRow[]} newest first, no paging. Submitter: own unit only; reviewer: all
// units; admin: 403 (G12). Fields map to result-row data-* (item, unit, urgent, status, originalStatus, seq, attempts,
// upstream, requestId); canOverride drives the override-open button.
export async function GET(req: NextRequest) {
  const a = requireApi(req, 'results');
  if (a.response) return a.response;
  const unit = req.nextUrl.searchParams.get('unit') ?? undefined;
  const rows = await listResults(a.session, { unit });
  return NextResponse.json({ ok: true, rows }, { headers: { 'Cache-Control': 'no-store' } });
}
