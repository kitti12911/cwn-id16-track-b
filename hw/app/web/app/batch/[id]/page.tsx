import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/auth';
import { getBatch } from '@/app/api/_lib/data';
import { BatchSummary } from './BatchSummary';

// /batch/<id> · batch detail page (06 §4): data-testid="batch-summary" = count per status (after override) and, when
// the adapter has batchTop, the summary of the top items (p06: top 3 by p_pct, ties by data-seq). Refreshes every 2 s.
export default async function BatchPage({ params }: { params: { id: string } }) {
  const s = requirePage('results');
  const batch = await getBatch(s, Number(params.id));
  if (!batch) notFound();
  return (
    <>
      <h1>
        ชุดงาน #{batch.id} · {batch.unit}
        {batch.urgent ? ' · ด่วน' : ''}
      </h1>
      <BatchSummary initial={batch} />
    </>
  );
}
