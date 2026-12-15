import { type NextRequest } from 'next/server';
import { requireApi } from '@/lib/auth';
import { getReport, reportDate, reportToCsv } from '../../_lib/data';
import { csvResponse, jsonError } from '../../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/report/csv[?date=YYYY-MM-DD] — the G11 CSV download (report-export-csv), reviewer only.
export async function GET(req: NextRequest) {
  const a = requireApi(req, 'report');
  if (a.response) return a.response;
  const date = reportDate(req.nextUrl.searchParams.get('date'));
  if (!date) return jsonError(400, 'วันที่ต้องเป็น YYYY-MM-DD');
  return csvResponse(date, reportToCsv(await getReport(date)));
}
