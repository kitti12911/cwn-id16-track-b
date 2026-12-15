// Small helpers shared by the API routes (the `_lib` folder is private: Next.js never routes it).
import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { getEnv } from '@/lib/env';

export function jsonError(status: number, error: string, extra: Record<string, unknown> = {}, headers?: HeadersInit) {
  return NextResponse.json({ ok: false, error, ...extra }, { status, headers });
}

/** 'on' · 'true' · '1' · 'yes' · true → true (HTML checkbox, JSON boolean, query string) */
export function truthy(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1;
  if (typeof v !== 'string') return false;
  return ['on', 'true', '1', 'yes'].includes(v.trim().toLowerCase());
}

export function isForm(req: Request): boolean {
  const ct = req.headers.get('content-type') ?? '';
  return ct.startsWith('multipart/form-data') || ct.startsWith('application/x-www-form-urlencoded');
}

/**
 * JSON or form body as a flat object; {} when the body is empty or unreadable. A body that looks like JSON is read
 * as JSON whatever the content-type says (curl -d '{"paused":true}' sends application/x-www-form-urlencoded).
 */
export async function readFields(req: Request): Promise<Record<string, unknown>> {
  try {
    if ((req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
      const fd = await req.formData();
      const out: Record<string, unknown> = {};
      for (const [k, v] of fd.entries()) if (typeof v === 'string') out[k] = v;
      return out;
    }
    const text = (await req.text()).trim();
    if (!text) return {};
    if (text.startsWith('{')) {
      const v: unknown = JSON.parse(text);
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    }
    return Object.fromEntries(new URLSearchParams(text));
  } catch {
    return {};
  }
}

/** browser form post (not fetch): answer with a redirect instead of JSON */
export function wantsRedirect(req: Request): boolean {
  return isForm(req) && (req.headers.get('accept') ?? '').includes('text/html');
}

/** 303 with a relative Location (req.url may carry the container's host name, not the one the browser used) */
export function redirectTo(_req: NextRequest | Request, path: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/**
 * Test API guard (brief "API สำหรับทดสอบ"): 404 unless ENABLE_TEST_API=1, 403 unless header X-Test-Key = TEST_KEY.
 * Returns null when the call may go on.
 */
export function testApiGuard(req: Request): NextResponse | null {
  const env = getEnv();
  if (!env.ENABLE_TEST_API) return jsonError(404, 'test API disabled');
  const got = Buffer.from(req.headers.get('x-test-key') ?? '');
  const want = Buffer.from(env.TEST_KEY);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return jsonError(403, 'bad X-Test-Key');
  return null;
}

/** G11 CSV download */
export function csvResponse(date: string, csv: string): NextResponse {
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="report-${date}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
