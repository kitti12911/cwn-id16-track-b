import { NextResponse, type NextRequest } from 'next/server';
import { requireApi } from '@/lib/auth';
import { kick } from '@/lib/dispatcher';
import { submitBatch, type SubmitFile } from '../_lib/data';
import { isForm, jsonError, truthy } from '../_lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST /api/submit (submitter only, own unit · G12)
//   multipart/form-data: files = image files (field "files", also "file"), or text = textarea (one text per line,
//   field "text") · urgent = on|true|1 (checkbox)
//   JSON: {"texts": ["…", …]} or {"text": "line1\nline2"} · "urgent": true|false
// 200 {ok:true, batchId, count, urgent, items:[{id, item}]} — every item saved QUEUED in one transaction.
// 400 {ok:false, rule:'G1'|'G2'|'G3', error} · 429 {ok:false, rule:'G6', error, retryAfter} + header Retry-After.
// A rejected batch saves no row (brief: "ไม่บันทึกรายการใดในชุดนั้น"). 401 not signed in · 403 reviewer / admin.
export async function POST(req: NextRequest) {
  const a = requireApi(req, 'submit');
  if (a.response) return a.response;

  let urgent = false;
  let files: SubmitFile[] = [];
  let texts: string[] | undefined;
  let text: string | undefined;
  try {
    if (isForm(req)) {
      const fd = await req.formData();
      urgent = fd.getAll('urgent').some(truthy);
      const blobs = [...fd.getAll('files'), ...fd.getAll('file')].filter((v): v is File => typeof v !== 'string');
      // a file input with nothing chosen still posts one empty part (name "", 0 bytes): that is not an item
      const chosen = blobs.filter((f) => !(f.name === '' && f.size === 0));
      files = await Promise.all(chosen.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const t = [...fd.getAll('text'), ...fd.getAll('texts')].filter((v): v is string => typeof v === 'string');
      if (t.length) text = t.join('\n');
    } else {
      const body: unknown = await req.json();
      if (!body || typeof body !== 'object') return jsonError(400, 'bad request body', { rule: 'G1' });
      const b = body as Record<string, unknown>;
      urgent = truthy(b.urgent);
      if (Array.isArray(b.texts)) texts = b.texts.map((x) => String(x));
      if (typeof b.text === 'string') text = b.text;
    }
  } catch {
    return jsonError(400, 'อ่านข้อมูลที่ส่งมาไม่ได้', { rule: 'G1' });
  }

  const r = await submitBatch(a.session, { urgent, files, texts, text });
  if (!r.ok) {
    const headers = r.retryAfter !== undefined ? { 'Retry-After': String(r.retryAfter) } : undefined;
    return jsonError(r.http, r.error, { rule: r.rule, retryAfter: r.retryAfter }, headers);
  }
  kick();
  return NextResponse.json(r);
}
