// Problem registry. getProblem() picks the adapter from PROBLEM (SPEC section 2): '07' · '02' · '04' · '09' · '06'.
// Add the real problem here (one file pNN.ts + one line in PROBLEMS); nothing else in the web changes.

import { p02 } from './p02';
import { p04 } from './p04';
import { p06 } from './p06';
import { p07 } from './p07';
import { p09 } from './p09';
import type { Problem } from './types';

export type { BatchTop, BoundaryCase, ItemInfo, ItemKind, MockRaw, Problem, Status, TrackARaw, TrackBRaw } from './types';

export const PROBLEMS: Record<string, Problem> = { '07': p07, '02': p02, '04': p04, '09': p09, '06': p06 };

/** '7' · '07' · 'p07' → '07' */
export function normalizeProblemId(id: string): string {
  const digits = id.trim().replace(/^p/i, '');
  return /^\d+$/.test(digits) ? digits.padStart(2, '0') : digits;
}

export function getProblem(id: string = process.env.PROBLEM ?? '07'): Problem {
  const key = normalizeProblemId(id === '' ? '07' : id);
  const p = PROBLEMS[key];
  if (!p) throw new Error(`PROBLEM=${id}: no adapter (known: ${Object.keys(PROBLEMS).join(', ')})`);
  return p;
}
