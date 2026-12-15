import { NextResponse, type NextRequest } from 'next/server';
import { requireApi } from '@/lib/auth';
import { overrideItem } from '../_lib/data';
import { jsonError, readFields } from '../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST /api/override {itemId (or id), status: OK|WARN|ALERT|INVALID, reason} — reviewer only (G8 · G12).
// 200 {ok, id, status, originalStatus, previousStatus} · 400 reason < 10 characters (code points after trim) or bad
// status · 403 not a reviewer · 404 no such item · 409 item not final yet. Errors go to override-error.
export async function POST(req: NextRequest) {
  const a = requireApi(req, 'override');
  if (a.response) return a.response;
  const f = await readFields(req);
  const r = await overrideItem(a.session, { itemId: f.itemId ?? f.id, status: f.status, reason: f.reason });
  if (!r.ok) return jsonError(r.http, r.error);
  return NextResponse.json(r);
}
