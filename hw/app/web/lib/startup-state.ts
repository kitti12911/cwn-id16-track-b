// Startup progress shared between instrumentation (writer) and /api/health (reader) via globalThis.
export type StartupState = { started: boolean; done: boolean; error: string | null };

const g = globalThis as unknown as { __hwStartup?: StartupState };

export function startupState(): StartupState {
  if (!g.__hwStartup) g.__hwStartup = { started: false, done: false, error: null };
  return g.__hwStartup;
}
