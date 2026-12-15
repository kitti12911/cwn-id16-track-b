# BUGMODE · block B03 · StormEye (06)

`web/lib/rules/bugs.ts` holds exactly the 3 bugs of `repo-16b/hw/docs/BUGS-SECRET.md`; it was already right in the
copied base (code identical to the secret table), so it was **not changed**. Callers pass `bug = env.BUG_MODE`;
`bugs.ts` never reads the environment. The p06 R-rules ignore `bug` (no 4th bug).

| Bug | Function | BUG_MODE=0 | BUG_MODE=1 | Wrong only at | Neighbours still right |
| --- | --- | --- | --- | --- | --- |
| BUG-G3 | `urgentBatchMax` | 5 | 6 | urgent batch of 6 accepted | 5 accept · 7 reject G3 |
| BUG-G4 | `urgentRunMax` | 4 | 5 | 5th urgent in a row while a normal waits | run 3 → urgent · run 5 → normal · no normal waiting → urgent |
| BUG-G6 | `queueCapAccept` | 200 | 201 | normal batch with P + n = 201 accepted (no 429) | 200 accept · 202 → 429 `Retry-After: 60` |

Used by: `checkBatchSize` (G3), `nextPickGroup` → dispatcher `pickNext` (G4), `checkQueueCap` / `validateBatch` (G6)
in `web/lib/rules/index.ts`. The G3 error text still says "ไม่เกิน 5" in both modes (no hint of the bug).

## Proof

New `web/tests/unit/bugs.test.ts` (19 tests): for each bug, BUG_MODE=0 exact at edge and both neighbours, BUG_MODE=1
wrong at the edge only; G4 `data-seq` patterns (0: `UUUUNUUUUN…`, 1: `UUUUUNUUUUUN…`); `validateBatch` with
`p10_u1..u6.png` and at P + n = 201; Retry-After 208/209/217 unchanged; every p06 boundary case gives the same
status with bug true/false.

```
npx vitest run tests/unit/bugs.test.ts tests/unit/rules.test.ts   →  2 files, 90 tests passed
npx tsc --noEmit                                                   →  0 errors
```
