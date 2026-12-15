// Playwright e2e of TEST-PLAN §4 (StormEye · mock mode): min.spec.ts (4.1) · rules.spec.ts (4.2).
// Stack: `cd app && cp .env.example .env && docker compose up -d --build` · fixtures:
// `node --experimental-strip-types tests/e2e/gen-fixtures.ts` · run: `npx playwright test -c tests/e2e/playwright.config.ts`.
// One shared database (POST /api/test/reset before every test) → one worker, file order. Video of every test
// (960 × 540 webm) → evidence/gif/TC-*.gif with `node dashboard/tc_gifs.mjs --results tests/e2e/test-results/results.json`.

import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: process.env.PW_JSON || '../evidence/results.json' }]],
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3430',
    extraHTTPHeaders: { 'X-Test-Key': process.env.TEST_KEY || 'hw-test-key' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: { mode: 'on', size: { width: 960, height: 540 } },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
