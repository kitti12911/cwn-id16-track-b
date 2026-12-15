# D1 · D4 · D5 · คำตอบของ AI (ข้อ 16b)

## D1 · สำรวจ (`yolo1`) · คำตอบสุดท้ายของ agent ทุกตัวอักษร

I've filled every row of `test/EXPLORATION.md` and the summary table, and set the date to 15 ธ.ค. 2569. Only that file was edited. 26 of 27 rows match their expected result; one doesn't.

**The mismatch (F-1, CH-4 row 6):** when `staff2` opens `/batch/1` (a U1 batch) directly, the page shows "ไม่พบหน้า" with HTTP 404, and `/api/batch/1` also returns 404. The expected result was 403 or a redirect to `/login`. No data leaks: there's no `batch-summary` or `batch-top` on the page. The code returns 404 on purpose for another unit's batch, so I suggest updating TC-G12-1 to accept 404 rather than changing the app.

**Extra finding on a row that matched (F-2, CH-2):** the G6 "queue full" error message says "ลองใหม่ใน N วินาที" twice. The API message already includes it, and `app/web/app/submit/SubmitForm.tsx:30` adds it again. The number and the `Retry-After` header are correct (60 and 180). Low severity, wording only.

**Other things that held up:**
- **Two tabs at P = 199:** I fired both sends at the same clock time. One was accepted and the other got 429 with `Retry-After: 60`.
- **Stopping `mock-ai-1` mid-batch:** all 30 items came back `OK` with no `ERROR`. One request failed over from 8002 to 8001 in NGINX, and 8002 showed `down` within 4 seconds. After restarting it, it went back to `up` and received 3 of the next 10 items.
- **NGINX log:** all 3,823 lines have 9 fields ending in `hw-16b-r4hadj`, and all 70 `data-request-id` values on `/results` appear in the log.

**Housekeeping:**
- `mock-ai-1` is running again and all 5 containers are up.
- All playwright-cli sessions are closed. They needed a config pointing to the installed Chromium, because the default Chrome isn't installed. That config and the test images are in `/tmp/d1-16b/`.
- The database was reset several times and now holds leftover test data.
- I didn't fill the `{{COMMIT}}` placeholder in the header because you only asked for the date; the current commit is `3e82ffe`.
- No screenshots were saved to `test/evidence/exploration/`, since only EXPLORATION.md was in scope.
- The changes to `test/TEST-REPORT.md` and the deleted `.gitkeep` were already there before I started.

rows filled 27/27, mismatches 1

## D4 · Playwright

ผลรายข้อและ GIF: [test/TEST-REPORT.md](../../test/TEST-REPORT.md) · ผลดิบ [test/evidence/results.json](../../test/evidence/results.json) · [run.log](../../test/evidence/run.log)

## D5 · Bug Hunt (`yolo2`) · คำตอบสุดท้ายของ agent ทุกตัวอักษร





  1) [chromium] › rules.spec.ts:703:5 › TC-G3-2 urgent batch of 6 rejected · submit-error · 0 rows ─

    Error: urgent batch of 6 accepted (HTTP 200)

    expect(received).toBe(expected) // Object.is equality

    Expected: false
    Received: true

      704 |   const page = await rec(browser, 'staff1');
      705 |   const r = await submitUI(page, fxs(names('p10_u', 1, 6, 1)), true);
    > 706 |   expect(r.accepted, `urgent batch of 6 accepted (HTTP ${r.status})`).toBe(false);
          |                                                                       ^
      707 |   expect(r.status).toBe(400);
      708 |   expect(r.error, 'submit-error').not.toBe('');
      709 |   expect((await resultRows(page)).length, 'rows after the rejected urgent batch').toBe(0);
        at /workspace/plans/repo-16b/hw/test/e2e/rules.spec.ts:706:71

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    test-results/rules-TC-G3-2-urgent-batch-07066-ted-·-submit-error-·-0-rows-chromium/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: test-results/rules-TC-G3-2-urgent-batch-07066-ted-·-submit-error-·-0-rows-chromium/error-context.md

    attachment #3: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/rules-TC-G3-2-urgent-batch-07066-ted-·-submit-error-·-0-rows-chromium/trace.zip
    Usage:

        npx playwright show-trace test-results/rules-TC-G3-2-urgent-batch-07066-ted-·-submit-error-·-0-rows-chromium/trace.zip

    ────────────────────────────────────────────────────────────────────────────────────────────────

  2) [chromium] › rules.spec.ts:712:5 › TC-G4-1 urgent 4 : normal 1 by data-seq (paused → normal 10 → urgent 5 → urgent 5 → resume) 

    Error: 5 urgent in a row at seq 5 while a normal waits: UUUUUNUUUUUNNNNNNNNN

    expect(received).toBe(expected) // Object.is equality

    Expected: false
    Received: true

      744 |     run = r.urgent === 'true' ? run + 1 : 0;
      745 |     const normalWaiting = order.some((x) => x.urgent !== 'true' && Number(x.seq) > Number(r.seq));
    > 746 |     expect(run > 4 && normalWaiting, `${run} urgent in a row at seq ${r.seq} while a normal waits: ${pattern}`).toBe(false);
          |                                                                                                                 ^
      747 |   }
      748 |   const normals = order.filter((r) => r.urgent !== 'true');
      749 |   const lastUrgent = Math.max(...order.filter((r) => r.urgent === 'true').map((r) => Number(r.seq)));
        at /workspace/plans/repo-16b/hw/test/e2e/rules.spec.ts:746:113

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    test-results/rules-TC-G4-1-urgent-4-nor-77479-gent-5-→-urgent-5-→-resume--chromium/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: test-results/rules-TC-G4-1-urgent-4-nor-77479-gent-5-→-urgent-5-→-resume--chromium/error-context.md

    attachment #3: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/rules-TC-G4-1-urgent-4-nor-77479-gent-5-→-urgent-5-→-resume--chromium/trace.zip
    Usage:

        npx playwright show-trace test-results/rules-TC-G4-1-urgent-4-nor-77479-gent-5-→-urgent-5-→-resume--chromium/trace.zip

    ────────────────────────────────────────────────────────────────────────────────────────────────

  3) [chromium] › rules.spec.ts:817:5 › TC-G6-1 queue cap: P + n = 199 and 200 accepted · 201 → 429 Retry-After 60 · telemetry-pending 200 

    Error: P + n = 201 accepted (HTTP 200)

    expect(received).toBe(expected) // Object.is equality

    Expected: false
    Received: true

      829 |     await page.goto('/submit');
      830 |     const r201 = await submitUI(page, [fx('p10_21.png')]); // P + n = 201
    > 831 |     expect(r201.accepted, `P + n = 201 accepted (HTTP ${r201.status})`).toBe(false);
          |                                                                         ^
      832 |     expect(r201.status, 'HTTP of P + n = 201').toBe(429);
      833 |     expect(r201.retryAfter, 'Retry-After').toBe('60');
      834 |     expect(r201.error, 'submit-error').not.toBe('');
        at /workspace/plans/repo-16b/hw/test/e2e/rules.spec.ts:831:73

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    test-results/rules-TC-G6-1-queue-cap-P--0d80b--60-·-telemetry-pending-200-chromium/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: test-results/rules-TC-G6-1-queue-cap-P--0d80b--60-·-telemetry-pending-200-chromium/error-context.md

    attachment #3: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/rules-TC-G6-1-queue-cap-P--0d80b--60-·-telemetry-pending-200-chromium/trace.zip
    Usage:

        npx playwright show-trace test-results/rules-TC-G6-1-queue-cap-P--0d80b--60-·-telemetry-pending-200-chromium/trace.zip

    ────────────────────────────────────────────────────────────────────────────────────────────────

    [chromium] › rules.spec.ts:703:5 › TC-G3-2 urgent batch of 6 rejected · submit-error · 0 rows ──
    [chromium] › rules.spec.ts:712:5 › TC-G4-1 urgent 4 : normal 1 by data-seq (paused → normal 10 → urgent 5 → urgent 5 → resume) 
    [chromium] › rules.spec.ts:817:5 › TC-G6-1 queue cap: P + n = 199 and 200 accepted · 201 → 429 Retry-After 60 · telemetry-pending 200 
I filled in `test/BUG-HUNT.md`, and it was the only file I edited. I wrote sections 1–3 and saved them before opening `docs/BUGS-SECRET.md`.

**Run with BUG_MODE=1** (`bughunt/results.json` and `run.log`): 45 Test Cases, 42 passed, 3 failed, none flaky or skipped. With BUG_MODE=0 (`evidence/results.json`), all 46 passed (the same 45 plus TC-BUG-1), so all three failures appear only when BUG_MODE=1.

| Test Case | Rule | Expected → actual |
| --- | --- | --- |
| TC-G3-2 | G3 | An urgent batch of 6 should be rejected → it was accepted with HTTP 200 |
| TC-G4-1 | G4 | No more than 4 urgent in a row while a normal item waits → 5 in a row at `data-seq` 1–5 (`UUUUUNUUUUUNNNNNNNNN`) |
| TC-G6-1 | G6 | P + n = 201 should get 429 with `Retry-After: 60` → it was accepted with HTTP 200 |

**Compared with BUGS-SECRET.md:** all three secret bugs match the failures exactly: `urgentBatchMax` 5→6, `urgentRunMax` 4→5 (the real order matches the one the file describes), and `queueCapAccept` 200→201. Every secret bug was caught, so no Test Case needs to be added. There were also no failures beyond these three.

**Things to know:**
- I left `{{COMMIT}}` in section 1 unfilled. `TEST-REPORT.md` still has the same placeholder, and the working tree is not clean (`SubmitForm.tsx` is modified), so HEAD `3e82ffe` doesn't exactly match the code that was tested.
- In section 3 I added a note that FR-15 in `REQUIREMENTS.md` already names G3 · G4 · G6. The hunt wasn't fully blind about which rules were broken, though it was about the exact boundary values.
- `BUGS-SECRET.md` item 3 still says `TBD (run)`. I didn't change it because you limited edits to `BUG-HUNT.md`.

caught 3/3: TC-G3-2 · TC-G4-1 · TC-G6-1

