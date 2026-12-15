import { NextResponse, type NextRequest } from 'next/server';
import { requireApi } from '@/lib/auth';
import { getReport, reportDate, reportToCsv } from '../_lib/data';
import { csvResponse, jsonError } from '../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/report[?date=YYYY-MM-DD][&format=csv] — reviewer only (G12). Default date = today in Asia/Bangkok.
// JSON: {date, problem, redBelowTenths, rows:[{unit, total, ok, warn, alert, invalid, error, okRate, red, alertFlag:'red'|'none'}]}
// one row per unit (U1, U2), statuses after override (G9), red = ok_rate × 10 < redBelowTenths (G10).
// format=csv: G11 file date,unit,total,ok,warn,alert,invalid,error,ok_rate (also at /api/report/csv).
export async function GET(req: NextRequest) {
  const a = requireApi(req, 'report');
  if (a.response) return a.response;
  const date = reportDate(req.nextUrl.searchParams.get('date'));
  if (!date) return jsonError(400, 'วันที่ต้องเป็น YYYY-MM-DD');
  const report = await getReport(date);
  if ((req.nextUrl.searchParams.get('format') ?? '').toLowerCase() === 'csv') return csvResponse(report.date, reportToCsv(report));
  return NextResponse.json({ ok: true, ...report }, { headers: { 'Cache-Control': 'no-store' } });
}

