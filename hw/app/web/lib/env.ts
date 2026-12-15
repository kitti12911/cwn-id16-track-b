// Typed access to the environment (SPEC section 2). Read lazily so `next build` never bakes values in.

export type AiMode = 'mock' | 'gpu';

export interface Env {
  AI_MODE: AiMode;
  PROBLEM: string;
  STUDENT_TAG: string;
  AI_BASE_URL: string;
  AI_API_KEY: string;
  ENABLE_TEST_API: boolean;
  TEST_KEY: string;
  BUG_MODE: boolean;
  MOCK_DELAY_MS: number;
  DATABASE_URL: string;
  SESSION_SECRET: string;
  GIT_COMMIT: string;
  VAST_INSTANCE_ID: string;
  DISPATCH_CONCURRENCY: number;
}

function str(name: string, fallback: string): string {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

function int(name: string, fallback: number): number {
  const n = Number.parseInt(str(name, String(fallback)), 10);
  return Number.isFinite(n) ? n : fallback;
}

function flag(name: string, fallback: boolean): boolean {
  const v = str(name, fallback ? '1' : '0').toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

export function getEnv(): Env {
  return {
    AI_MODE: str('AI_MODE', 'mock') === 'gpu' ? 'gpu' : 'mock',
    PROBLEM: str('PROBLEM', '07'), // 07 · 02 · 04 · 09 · 06 (web/problems/index.ts)
    STUDENT_TAG: str('STUDENT_TAG', 'hw-16a-mock00'),
    AI_BASE_URL: str('AI_BASE_URL', 'http://nginx:8080').replace(/\/+$/, ''),
    AI_API_KEY: str('AI_API_KEY', 'mock-key'),
    ENABLE_TEST_API: flag('ENABLE_TEST_API', false),
    TEST_KEY: str('TEST_KEY', 'hw-test-key'),
    BUG_MODE: flag('BUG_MODE', false),
    MOCK_DELAY_MS: int('MOCK_DELAY_MS', 200),
    DATABASE_URL: str('DATABASE_URL', 'postgres://hw:hw@db:5432/hw'),
    SESSION_SECRET: str('SESSION_SECRET', 'dev-only-secret'),
    GIT_COMMIT: str('GIT_COMMIT', 'dev'),
    VAST_INSTANCE_ID: str('VAST_INSTANCE_ID', ''),
    DISPATCH_CONCURRENCY: Math.max(1, int('DISPATCH_CONCURRENCY', 8)),
  };
}

/** Proxy so callers can write `env.BUG_MODE`; every access re-reads process.env (tests may change it). */
export const env: Env = new Proxy({} as Env, {
  get: (_t, key: string) => (getEnv() as unknown as Record<string, unknown>)[key],
});
