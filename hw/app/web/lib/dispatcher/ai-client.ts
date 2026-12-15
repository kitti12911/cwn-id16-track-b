// One AI call per attempt (SPEC section 4): Dispatcher → NGINX → upstream, same in mock and GPU mode.
// Track A: POST /v1/detect multipart `file` · Track B: POST /v1/chat/completions (OpenAI / vLLM), images as data URL.
// Every request: Authorization: Bearer <AI_API_KEY> + X-Item-Name: encodeURIComponent(name).
// X-Request-Id / X-Upstream are returned exactly as received (null when the response had none).

import type { Problem, TrackBRaw } from '../../problems/types';
import { getEnv } from '../env';
import { ATTEMPT_TIMEOUT_MS, sniffImageType } from '../rules';

export interface AiItem {
  kind: 'image' | 'text';
  itemName: string;
  text: string | null;
  fileName: string | null;
  fileMime: string | null;
  fileBytes: Uint8Array | null;
}

export interface AiResult {
  /** HTTP status, 0 when no complete response (network error, the 60 s timeout, or the body broke after the headers) */
  status: number;
  elapsedMs: number;
  requestId: string | null;
  upstream: string | null;
  /** raw stored for the item (track A: the JSON body · track B: {text, logprobs, completion_tokens}); null if unusable */
  raw: unknown;
  error: string | null;
}

function mimeOf(item: AiItem): string {
  const sniff = item.fileBytes ? sniffImageType(item.fileBytes) : null;
  if (sniff === 'png') return 'image/png';
  if (sniff === 'jpeg') return 'image/jpeg';
  return item.fileMime || 'application/octet-stream';
}

/** Track B request body (SPEC section 4); exported for tests. */
export function chatBody(problem: Problem, item: AiItem): Record<string, unknown> {
  let user: unknown;
  if (item.kind === 'image') {
    const b64 = Buffer.from(item.fileBytes ?? new Uint8Array()).toString('base64');
    user = [
      { type: 'image_url', image_url: { url: `data:${mimeOf(item)};base64,${b64}` } },
      { type: 'text', text: problem.userPrompt ?? '' },
    ];
  } else {
    user = item.text ?? '';
  }
  const messages: unknown[] = [];
  if (problem.systemPrompt) messages.push({ role: 'system', content: problem.systemPrompt });
  messages.push({ role: 'user', content: user });
  return {
    model: problem.modelName ?? 'trained',
    messages,
    temperature: 0,
    max_tokens: problem.maxTokens ?? 256,
    logprobs: true,
    top_logprobs: 1,
  };
}

/** OpenAI / vLLM chat completion → the stored raw; null when the body has no choices[0].message. */
export function chatRaw(body: unknown): TrackBRaw | null {
  const b = body as {
    choices?: { message?: { content?: unknown }; logprobs?: { content?: { token?: unknown; logprob?: unknown }[] | null } | null }[];
    usage?: { completion_tokens?: unknown };
  } | null;
  const choice = b?.choices?.[0];
  if (!choice?.message) return null;
  const text = typeof choice.message.content === 'string' ? choice.message.content : '';
  const logprobs = (choice.logprobs?.content ?? [])
    .filter((t) => typeof t?.token === 'string' && typeof t?.logprob === 'number')
    .map((t) => ({ token: t.token as string, logprob: t.logprob as number }));
  const ct = b?.usage?.completion_tokens;
  return { text, logprobs, completion_tokens: typeof ct === 'number' ? ct : logprobs.length };
}

export async function callAi(problem: Problem, item: AiItem, timeoutMs = ATTEMPT_TIMEOUT_MS): Promise<AiResult> {
  const env = getEnv();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.AI_API_KEY}`,
    'X-Item-Name': encodeURIComponent(item.itemName),
  };
  let url: string;
  let body: BodyInit;
  if (problem.track === 'A') {
    url = `${env.AI_BASE_URL}/v1/detect`;
    const form = new FormData();
    const bytes = Uint8Array.from(item.fileBytes ?? []); // own ArrayBuffer (BlobPart typing)
    const blob = new Blob([bytes], { type: mimeOf(item) });
    form.append('file', blob, item.fileName || item.itemName);
    body = form;
  } else {
    url = `${env.AI_BASE_URL}/v1/chat/completions`;
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(chatBody(problem, item));
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  let status = 0;
  let requestId: string | null = null;
  let upstream: string | null = null;
  try {
    const res = await fetch(url, { method: 'POST', headers, body, signal: ctrl.signal, cache: 'no-store' });
    status = res.status;
    requestId = res.headers.get('x-request-id');
    upstream = res.headers.get('x-upstream');
    const textBody = await res.text(); // still under the same timeout
    const elapsedMs = Date.now() - t0;
    if (status !== 200) {
      return { status, elapsedMs, requestId, upstream, raw: null, error: `HTTP ${status}: ${textBody.slice(0, 200)}` };
    }
    let json: unknown = null;
    try {
      json = JSON.parse(textBody);
    } catch {
      return { status, elapsedMs, requestId, upstream, raw: null, error: 'response is not JSON' };
    }
    const raw = problem.track === 'A' ? json : chatRaw(json);
    return { status, elapsedMs, requestId, upstream, raw, error: raw === null ? 'response has no choices' : null };
  } catch (err) {
    // no complete response: the request failed, the timeout fired, or the body broke after the headers (even after
    // HTTP 200). status 0 = a failed attempt (G5 retry) and a failed request for telemetry (never up, no count).
    const elapsedMs = Date.now() - t0;
    const timedOut = ctrl.signal.aborted;
    const msg = (err as Error).message;
    return {
      status: 0,
      elapsedMs,
      requestId,
      upstream,
      raw: null,
      error: timedOut
        ? `timeout after ${timeoutMs} ms`
        : status
          ? `response body failed after HTTP ${status}: ${msg}`
          : `request failed: ${msg}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
