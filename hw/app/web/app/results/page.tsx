import { requirePage } from '@/lib/auth';
import { OVERRIDE_STATUSES } from '@/lib/rules';
import { listResults } from '@/app/api/_lib/data';
import { ResultsTable } from './ResultsTable';

// /results · one result-row per visible item (G12), every row on one page (no paging), newest first, refreshed every
// 2 s from GET /api/results. override-open (reviewer only) opens the dialog: override-status · override-reason ·
// override-submit · override-error (G8, POST /api/override).
export default async function ResultsPage() {
  const s = requirePage('results');
  const rows = await listResults(s);
  return (
    <>
      <h1>ผล {s.role === 'submitter' ? `· หน่วยงาน ${s.unit}` : '· ทุกหน่วยงาน'}</h1>
      <ResultsTable initialRows={rows} statuses={[...OVERRIDE_STATUSES]} />
    </>
  );
}
