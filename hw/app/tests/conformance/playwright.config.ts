// Conformance tests that mirror the teacher's V1–V17 (ref/brief.md "สิ่งที่ชุดทดสอบของผู้สอนตรวจ") against the
// mock-mode stack: `cd app && cp .env.example .env && docker compose up -d --build`, then here:
//   npm ci && npx playwright install chromium && npx playwright test
// PROBLEM (07 · 02 · 04 …) is read from the environment, else from app/.env, else 07.
// The tests share one database (reset per test), so they run one at a time in file order.
// Video of every test (brief D4: a GIF per Test Case): 960 × 540 webm per browser context in test-results/, turned
// into evidence/gif/TC-*.gif by `node ../../dashboard/tc_gifs.mjs` (10 fps · 960 px · ≤ 20 s · ≤ 3 MB).
// PW_VIDEO=off turns it off.

import { defineConfig } from '@playwright/test';
import { dotEnv } from './helpers';

if (!process.env.PROBLEM && dotEnv().PROBLEM) process.env.PROBLEM = dotEnv().PROBLEM;

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3430',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: process.env.PW_VIDEO === 'off' ? 'off' : { mode: 'on', size: { width: 960, height: 540 } },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
