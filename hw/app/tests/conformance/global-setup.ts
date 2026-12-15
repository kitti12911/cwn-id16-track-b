// Before the tests: write the fixtures (gen-fixtures.ts) and wait up to 600 s for /api/health = 200 {"status":"ok"}.

import { request } from '@playwright/test';
import { generateFixtures } from './gen-fixtures';
import { BASE_URL, waitHealthy } from './helpers';

export default async function globalSetup(): Promise<void> {
  console.log(`[conformance] PROBLEM=${process.env.PROBLEM || '07'} fixtures → ${generateFixtures()}`);
  const ctx = await request.newContext({ baseURL: BASE_URL });
  try {
    await waitHealthy(ctx, Number(process.env.HEALTH_TIMEOUT_S || 600) * 1000);
  } finally {
    await ctx.dispose();
  }
}
