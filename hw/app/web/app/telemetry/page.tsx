import { requirePage } from '@/lib/auth';
import { getTelemetry, isPaused } from '@/lib/dispatcher';
import { TelemetryView } from './TelemetryView';

// /telemetry (admin only · G12) · telemetry-pending (normal items QUEUED + PROCESSING) · upstream-row
// (data-upstream = X-Upstream value · data-state up|down · data-count = 200 answers since reset), refreshed every 2 s.
export default async function TelemetryPage() {
  requirePage('telemetry');
  const [t, paused] = await Promise.all([getTelemetry(), isPaused()]);
  return (
    <>
      <h1>สถานะระบบ</h1>
      <TelemetryView initial={{ pending: t.pending, upstreams: t.upstreams, paused }} />
    </>
  );
}
