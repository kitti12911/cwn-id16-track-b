// B05 round 3 (review finding 2): HTTP 200 headers followed by a broken body is a FAILED attempt (G5 retry) and a
// failed request for telemetry (not up, no count).

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getProblem } from '../../problems';
import { isAttemptSuccess } from '../rules';
import { callAi, type AiItem } from './ai-client';
import { recordAttempt } from './telemetry';

let server: http.Server;
const oldBase = process.env.AI_BASE_URL;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Length': '500',
      'X-Request-Id': 'req-1',
      'X-Upstream': '127.0.0.1:8101',
    });
    res.write('{"choices":[{"message":');
    setTimeout(() => res.socket?.destroy(), 20); // body cut after the headers
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.AI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (oldBase === undefined) delete process.env.AI_BASE_URL;
  else process.env.AI_BASE_URL = oldBase;
  await new Promise((r) => server.close(r));
});

const item: AiItem = { kind: 'text', itemName: '1', text: 'hello', fileName: null, fileMime: null, fileBytes: null };

describe('callAi: body read fails after HTTP 200', () => {
  it('is a failed attempt with the headers kept, and telemetry records it as failed', async () => {
    const res = await callAi(getProblem('02'), item, 5000);
    expect(res.status).toBe(0);
    expect(res.raw).toBeNull();
    expect(res.error).toMatch(/body failed after HTTP 200/);
    expect(res.requestId).toBe('req-1');
    expect(res.upstream).toBe('127.0.0.1:8101');
    const ok = isAttemptSuccess(res.status, res.elapsedMs);
    expect(ok).toBe(false); // → G5 retries (attempt 1 → 2), not a stored success

    const calls: unknown[][] = [];
    const client = { query: async (_t: string, p: unknown[]) => (calls.push(p), { rows: [], rowCount: 1 }) };
    await recordAttempt(res.upstream, res.status, ok, client as never);
    expect(calls).toEqual([['127.0.0.1:8101', 0, false, 0]]); // count +0, last_ok false → state down
  });
});
