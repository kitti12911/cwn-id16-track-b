import { requirePage } from '@/lib/auth';
import { bangkokToday } from '@/lib/time';
import { getReport, reportDate } from '@/app/api/_lib/data';
import { ReportView } from './ReportView';

// /report (reviewer only · G12) · report-date (input type=date, default today Asia/Bangkok) · report-row (one per unit,
// statuses after override · G9 · G10) · report-export-csv (G11, GET /api/report/csv?date=)
export default async function ReportPage({ searchParams }: { searchParams: { date?: string } }) {
  requirePage('report');
  const date = reportDate(searchParams.date) ?? bangkokToday();
  const report = await getReport(date);
  return (
    <>
      <h1>รายงานรายวัน</h1>
      <ReportView initial={report} />
    </>
  );
}
