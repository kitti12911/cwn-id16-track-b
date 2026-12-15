// mock-ai (SPEC section 4): one Node server that speaks the same AI contract as the GPU side.
// Track A: POST /v1/detect (multipart field `file`). Track B: POST /v1/chat/completions (normal + SSE stream).
// The answer comes from problem.mockRaw(itemName, text) of the adapter picked by PROBLEM; nothing problem-specific here.
//
// Env: PROBLEM (adapter) · MOCK_TRACK (optional override, A|B) · MOCK_INDEX (0|1, picks the port) · PORT (optional
// override) · MOCK_DELAY_MS (default 200) · MOCK_PEER (host:port of the other mock, for the shared fail2 count).
//
// poison / fail2 (brief "โหมดจำลอง"): item name or text containing `poison` → 500 always; `fail2` → 500 on the first 2
// requests for that exact item, 200 on the 3rd. NGINX spreads the 3 attempts over mock-ai-0 and mock-ai-1, so the
// count is the sum of both mocks: each mock asks its peer for the peer's count (GET /_mock/fail2?key=…). A peer that
// is down counts as 0.

import http from 'node:http';
import { getProblem } from '../web/problems/index';
import type { TrackBRaw } from '../web/problems/types';

const problem = getProblem(process.env.PROBLEM ?? '07');
const track: 'A' | 'B' = process.env.MOCK_TRACK === 'A' || process.env.MOCK_TRACK === 'B' ? process.env.MOCK_TRACK : problem.track;
const index = process.env.MOCK_INDEX === '1' ? 1 : 0;
const PORTS = { A: [8101, 8201], B: [8001, 8002] } as const;
const port = Number(process.env.PORT) || PORTS[track][index];
const peer = process.env.MOCK_PEER ?? `mock-ai-${1 - index}:${PORTS[track][1 - index]}`;
const delayMs = Math.max(0, Number(process.env.MOCK_DELAY_MS ?? 200) || 0);
const MAX_BODY = 64 * 1024 * 1024;

const fail2Counts = new Map<string, number>();

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': data.length });
  res.end(data);
}

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function headerItemName(req: http.IncomingMessage): string | null {
  const v = req.headers['x-item-name'];
  const s = Array.isArray(v) ? v[0] : v;
  if (s === undefined) return null;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** multipart/form-data: the part named `name` → its filename (null if the part is missing) */
function multipartFile(body: Buffer, contentType: string, name: string): { filename: string; size: number } | null {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) return null;
  const delim = Buffer.from(`--${(m[1] ?? m[2]).trim()}`);
  let pos = body.indexOf(delim);
  while (pos !== -1) {
    const headStart = pos + delim.length + 2; // skip CRLF after the boundary
    const headEnd = body.indexOf('\r\n\r\n', headStart);
    if (headEnd === -1) return null;
    const head = body.subarray(headStart, headEnd).toString('utf8');
    const next = body.indexOf(delim, headEnd + 4);
    const disp = /content-disposition:[^\r\n]*/i.exec(head)?.[0] ?? '';
    const partName = /\bname="([^"]*)"/i.exec(disp)?.[1];
    if (partName === name) {
      const fn = /\bfilename\*=(?:UTF-8'')?([^;\r\n]+)/i.exec(disp);
      const filename = fn ? decodeURIComponent(fn[1].trim()) : (/\bfilename="([^"]*)"/i.exec(disp)?.[1] ?? '');
      const end = next === -1 ? body.length : next - 2;
      return { filename, size: Math.max(0, end - (headEnd + 4)) };
    }
    pos = next;
  }
  return null;
}

/** text of the last user message: string content, or null when it is a content array (image problems) */
function userText(payload: Record<string, unknown>): string | null {
  const msgs = Array.isArray(payload.messages) ? (payload.messages as { role?: unknown; content?: unknown }[]) : [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]?.role !== 'user') continue;
    return typeof msgs[i].content === 'string' ? (msgs[i].content as string) : null;
  }
  return null;
}

function peerCount(key: string): Promise<number> {
  return new Promise((resolve) => {
    const [host, p] = peer.split(':');
    const req = http.get(
      { host, port: Number(p), path: `/_mock/fail2?key=${encodeURIComponent(key)}`, timeout: 500 },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(Number(JSON.parse(data).count) || 0);
          } catch {
            resolve(0);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(0));
  });
}

/** 500 for poison always, for fail2 on the first 2 requests of the item (counted over both mocks) */
async function injectedFailure(name: string, text: string | null): Promise<string | null> {
  const hay = `${name}\n${text ?? ''}`.toLowerCase();
  if (hay.includes('poison')) return 'poison';
  if (!hay.includes('fail2')) return null;
  const key = `${name}\n${text ?? ''}`;
  const seen = (fail2Counts.get(key) ?? 0) + (await peerCount(key));
  fail2Counts.set(key, (fail2Counts.get(key) ?? 0) + 1);
  return seen < 2 ? `fail2 attempt ${seen + 1}` : null;
}

async function detect(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const body = await readBody(req);
  const file = multipartFile(body, req.headers['content-type'] ?? '', 'file');
  if (!file) return sendJson(res, 400, { error: 'multipart field "file" is required' });
  const name = headerItemName(req) ?? file.filename;
  await sleep(delayMs);
  const fail = await injectedFailure(name, null);
  if (fail) return sendJson(res, 500, { error: `mock: ${fail}` });
  sendJson(res, 200, problem.mockRaw(name, null));
}

const lpEntry = (t: { token: string; logprob: number }) => {
  const bytes = [...Buffer.from(t.token, 'utf8')];
  return { token: t.token, logprob: t.logprob, bytes, top_logprobs: [{ token: t.token, logprob: t.logprob, bytes }] };
};

async function chat(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse((await readBody(req)).toString('utf8'));
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.messages)) throw new Error('messages');
  } catch {
    return sendJson(res, 400, { error: { message: 'body must be JSON with a messages array', type: 'BadRequestError' } });
  }
  const text = userText(payload);
  const name = headerItemName(req) ?? '';
  await sleep(delayMs);
  const fail = await injectedFailure(name, text);
  if (fail) return sendJson(res, 500, { error: { message: `mock: ${fail}`, type: 'InternalServerError' } });

  const raw = problem.mockRaw(name, text) as TrackBRaw;
  const model = typeof payload.model === 'string' ? payload.model : (problem.modelName ?? 'trained');
  const id = `chatcmpl-mock-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const created = Math.floor(Date.now() / 1000);
  const promptTokens = Math.max(1, Math.ceil(JSON.stringify(payload.messages).length / 4));
  const usage = {
    prompt_tokens: promptTokens,
    completion_tokens: raw.completion_tokens,
    total_tokens: promptTokens + raw.completion_tokens,
  };

  if (payload.stream !== true) {
    return sendJson(res, 200, {
      id,
      object: 'chat.completion',
      created,
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: raw.text },
          logprobs: { content: raw.logprobs.map(lpEntry) },
          finish_reason: 'stop',
        },
      ],
      usage,
    });
  }

  const includeUsage = (payload.stream_options as { include_usage?: unknown } | undefined)?.include_usage === true;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const chunk = (choices: unknown[], extra: Record<string, unknown> = {}) =>
    send({ id, object: 'chat.completion.chunk', created, model, choices, ...extra });
  chunk([{ index: 0, delta: { role: 'assistant', content: '' }, logprobs: null, finish_reason: null }]);
  for (const t of raw.logprobs) {
    chunk([{ index: 0, delta: { content: t.token }, logprobs: { content: [lpEntry(t)] }, finish_reason: null }]);
  }
  chunk([{ index: 0, delta: {}, logprobs: null, finish_reason: 'stop' }]);
  if (includeUsage) chunk([], { usage });
  res.end('data: [DONE]\n\n');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://mock');
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { status: 'ok', problem: problem.id, track, port });
    }
    if (req.method === 'GET' && url.pathname === '/_mock/fail2') {
      return sendJson(res, 200, { count: fail2Counts.get(url.searchParams.get('key') ?? '') ?? 0 });
    }
    if (req.method === 'POST' && url.pathname === '/_mock/reset') {
      fail2Counts.clear();
      return sendJson(res, 200, { ok: true });
    }
    if (track === 'A' && req.method === 'POST' && url.pathname === '/v1/detect') return await detect(req, res);
    if (track === 'B' && req.method === 'GET' && url.pathname === '/v1/models') {
      const ids = ['trained', 'baseline', ...(problem.modelName ? [problem.modelName] : [])];
      return sendJson(res, 200, { object: 'list', data: [...new Set(ids)].map((id) => ({ id, object: 'model' })) });
    }
    if (track === 'B' && req.method === 'POST' && url.pathname === '/v1/chat/completions') return await chat(req, res);
    sendJson(res, 404, { error: `no route ${req.method} ${url.pathname} (track ${track})` });
  } catch (e) {
    if (!res.headersSent) sendJson(res, 500, { error: `mock: ${(e as Error).message}` });
    else res.destroy();
  }
});

server.keepAliveTimeout = 65_000;
server.listen(port, '0.0.0.0', () => {
  console.log(`mock-ai problem=${problem.id} track=${track} index=${index} port=${port} peer=${peer} delay=${delayMs}ms`);
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
