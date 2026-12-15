// Server start sequence: db/migrate → db/seed → dispatcher start. Runs once per process.
// Each step is optional: the module is picked up through require.context only if the file exists, so
// the skeleton builds before the owning blocks add them. Expected exports (named or default):
//   db/migrate.ts         → migrate(): Promise<void>
//   db/seed.ts            → seed(): Promise<void>
//   lib/dispatcher/index.ts → start(): void | Promise<void>   (must return quickly; loops run in background)

type Mod = Record<string, unknown>;
type Ctx = { keys(): string[]; (id: string): Mod | Promise<Mod> };
declare const require: { context(dir: string, deep: boolean, re: RegExp): Ctx };

const dbCtx = require.context('../db', false, /^\.\/(migrate|seed)\.ts$/);
const dispatcherCtx = require.context('./dispatcher', false, /^\.\/index\.ts$/);

import { startupState, type StartupState } from './startup-state';

const g = globalThis as unknown as { __hwStartupPromise?: Promise<void> };

// Modules that import ESM-only deps (e.g. pg) are async webpack modules: ctx(key) returns a Promise.
async function load(ctx: Ctx, key: string): Promise<Mod | null> {
  return ctx.keys().includes(key) ? await ctx(key) : null;
}

function pick(mod: Mod | null, name: string): (() => unknown) | null {
  if (!mod) return null;
  const fn = mod[name] ?? mod.default;
  return typeof fn === 'function' ? (fn as () => unknown) : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry fn until it succeeds (db may still be warming up) — up to ~5 minutes. */
async function retry(label: string, fn: () => unknown): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await fn();
      console.log(`[startup] ${label} ok`);
      return;
    } catch (err) {
      if (attempt >= 150) throw err;
      console.warn(`[startup] ${label} failed (attempt ${attempt}): ${(err as Error).message}`);
      await sleep(2000);
    }
  }
}

async function run(state: StartupState): Promise<void> {
  try {
    const migrate = pick(await load(dbCtx, './migrate.ts'), 'migrate');
    if (migrate) await retry('migrate', migrate);
    const seed = pick(await load(dbCtx, './seed.ts'), 'seed');
    if (seed) await retry('seed', seed);
    const start = pick(await load(dispatcherCtx, './index.ts'), 'start');
    if (start) {
      await start();
      console.log('[startup] dispatcher started');
    }
    state.done = true;
  } catch (err) {
    state.error = (err as Error).message;
    console.error('[startup] failed', err);
  }
}

export function startOnce(): Promise<void> {
  if (!g.__hwStartupPromise) {
    const state = startupState();
    state.started = true;
    g.__hwStartupPromise = run(state);
  }
  return g.__hwStartupPromise;
}
