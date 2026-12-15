import { getEnv } from '@/lib/env';
import { utcStamp } from '@/lib/time';
import { StampClock } from './StampClock';

/** short commit sha for the stamp: a long hex sha is cut to 7, anything else (e.g. `dev`) is shown as is */
function shortCommit(c: string): string {
  return /^[0-9a-f]{8,}$/i.test(c) ? c.slice(0, 7) : c;
}

// build-stamp (brief "หน้าเว็บและ data-testid", every page, bottom):
// STUDENT_TAG · AI_MODE · short commit · [Vast.ai instance id in gpu mode] · server UTC time
export function BuildStamp() {
  const env = getEnv();
  const parts = [env.STUDENT_TAG, env.AI_MODE, shortCommit(env.GIT_COMMIT)];
  if (env.AI_MODE === 'gpu') parts.push(`vast ${env.VAST_INSTANCE_ID || '-'}`);
  const now = new Date();
  return (
    <footer className="stamp" data-testid="build-stamp">
      {parts.join(' · ')} · <StampClock serverMs={now.getTime()} initial={utcStamp(now)} />
    </footer>
  );
}
