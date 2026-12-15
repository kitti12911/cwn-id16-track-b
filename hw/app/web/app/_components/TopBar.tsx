import { can, getSession } from '@/lib/auth';
import { getEnv } from '@/lib/env';
import { getProblem } from '@/problems';

// Navigation for the signed-in role (G12: only the pages the role may open). Plain <a>, no prefetch.
export function TopBar() {
  const s = getSession();
  let title = 'HW';
  try {
    const p = getProblem(getEnv().PROBLEM);
    title = `${p.id} ${p.name}`;
  } catch {
    // unknown PROBLEM: keep the plain title, the API reports the error
  }
  const links: [string, string][] = [];
  if (s) {
    if (can(s.role, 'submit')) links.push(['/submit', 'ส่งงาน']);
    if (can(s.role, 'results')) links.push(['/results', 'ผล']);
    if (can(s.role, 'report')) links.push(['/report', 'รายงานรายวัน']);
    if (can(s.role, 'telemetry')) links.push(['/telemetry', 'สถานะระบบ']);
  }
  return (
    <header className="topbar">
      <span className="brand">{title}</span>
      <nav>
        {links.map(([href, label]) => (
          <a key={href} href={href}>
            {label}
          </a>
        ))}
      </nav>
      {s ? (
        <form method="post" action="/api/auth/logout" className="row">
          <span className="who">
            {s.username} ({s.role}
            {s.unit ? ` · ${s.unit}` : ''})
          </span>
          <button type="submit" className="linkbtn">
            ออกจากระบบ
          </button>
        </form>
      ) : (
        <a href="/login">เข้าสู่ระบบ</a>
      )}
    </header>
  );
}
