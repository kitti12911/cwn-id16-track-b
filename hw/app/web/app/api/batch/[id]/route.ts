import { NextResponse, type NextRequest } from 'next/server';
import { requireApi } from '@/lib/auth';
import { getBatch } from '../../_lib/data';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/batch/<id> → {ok, batch: BatchView} (count per status + the adapter's top rows, p06 batch-summary).
// Same visibility as /api/results (G12); a batch of another unit is 404, admin 403.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = requireApi(req, 'results');
  if (a.response) return a.response;
  const batch = await getBatch(a.session, Number(params.id));
  if (!batch) return NextResponse.json({ ok: false, error: 'ไม่พบชุดงาน' }, { status: 404 });
  return NextResponse.json({ ok: true, batch }, { headers: { 'Cache-Control': 'no-store' } });
}
