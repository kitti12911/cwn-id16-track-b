# web/problems

Problem adapters (SPEC section 3). `types.ts` = the `Problem` interface · `index.ts` = registry, `getProblem()` from
`PROBLEM` · `p07.ts` SiteGate (A, image) · `p02.ts` VoiceOfCustomer (B, text) · `p04.ts` ShopSnap (B, image) · `p09.ts` BloodCount (A, image) ·
`p06.ts` StormEye (B, image; sets `brightMin` (R3 cloud pixels, counted by the dispatcher with `lib/pixels.ts`) and
`batchTop` (top 3 by `p_pct` on `/batch/<id>`)).
Pure code, imports only `../lib/rules` (mock-ai copies both folders). New problem: add `pNN.ts` + one line in `PROBLEMS`.
`boundaryCases` = every row of the problem file's §5 edge table + R-without-edge examples + G7 examples + TC-MOCK-1.
