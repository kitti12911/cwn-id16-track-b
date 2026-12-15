// BUG_MODE=1 · the 3 planted bugs (SPEC section 6). Generic, so every problem gets them.
// Callers pass `bug` (env.BUG_MODE) explicitly; this file never reads the environment. With bug = false every
// value here is the exact rule from the brief.

export const PLANTED_BUGS = [
  { id: 'BUG-G3', rule: 'G3', what: 'an urgent batch of 6 is accepted (exact: max 5)' },
  { id: 'BUG-G4', rule: 'G4', what: '5 urgent picks in a row while a normal item waits (exact: max 4)' },
  { id: 'BUG-G6', rule: 'G6', what: 'reject only when P + n > 201 (exact: P + n > 200)' },
] as const;

/** G3: largest urgent batch accepted. */
export function urgentBatchMax(bug: boolean): number {
  return bug ? 6 : 5;
}

/** G4: most urgent picks in a row while a normal item is QUEUED. */
export function urgentRunMax(bug: boolean): number {
  return bug ? 5 : 4;
}

/** G6: largest P + n accepted for a normal batch. */
export function queueCapAccept(bug: boolean): number {
  return bug ? 201 : 200;
}
