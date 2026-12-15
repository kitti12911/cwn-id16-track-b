# StormEye mock fixtures

Run from the app root: `node --experimental-strip-types tests/e2e/gen-fixtures.ts`. Requires Node 22 and the web dependencies (`npm ci --prefix web`) for JPEG encoding. Files are generated in `tests/e2e/fixtures-out/`, which is ignored by Git. Generation replaces that directory. PNGs are real RGB images, gray 128×128 unless specified. `p` is the mock score; image pixels determine cloud and short-side rules independently.

| File(s) | Expected status or submission result | TC |
| --- | --- | --- |
| `p39.png`, `p40.png`, `p41.png`, `p69.png` | WARN | TC-R1-1–4 |
| `p70.png`, `p71.png` | ALERT | TC-R1-5–6 |
| `p34.png` | OK | TC-R2-1 |
| `p35.png`, `p36.png` | WARN | TC-R2-2–3 |
| `p10_white59.png`, `p10_white60.png` | OK; 59/60 white rows of 100 | TC-R3-1–2 |
| `p10_white61.png` | INVALID; 61 white rows of 100 | TC-R3-3 |
| `p10_99x128.png` | INVALID | TC-R4-1 |
| `p10_100x128.png`, `p10_101x128.png` | OK | TC-R4-2–3 |
| `p90_white61.png`, `p90_99x128.png` | INVALID despite score 90 | TC-PRI-1–2 |
| `p10.png`, `p45.png`, `p72.png`, `p90.png` | OK, WARN, ALERT, ALERT; summary order 90, 72, 45 | TC-SUM-1 |
| `house.png` | OK; default score 10 | TC-MOCK-1 |
| `p65.png`, `p66.png`, `p0.png` | WARN, WARN, OK | supplemental R1/R2 |
| `p10_white.jpg` | INVALID; all-white 128×128 JPEG | supplemental R3 JPEG |
| `p80_a.png`–`p80_d.png` | ALERT; summary ties ordered by sequence | supplemental summary |
| `p10_01.png`–`p10_30.png` | OK, 30 accepted | TC-G1-1 |
| `p10_01.png`–`p10_31.png` | 31 rejected as a batch | TC-G1-2 |
| `house_max5mb.png` | OK; 5,242,880 bytes | TC-G2-1 |
| `house_over5mb.png`, `p10_fake.png` | batch rejected; 5,242,881 bytes / non-image text | TC-G2-2 |
| `p10_u1.png`–`p10_u5.png` | OK, urgent batch accepted | TC-G3-1 |
| `p10_u1.png`–`p10_u6.png` | urgent batch rejected | TC-G3-2 |
| `p10_n01.png`–`p10_n10.png`, `p10_u01.png`–`p10_u10.png` | OK; pick order follows 4 urgent : 1 normal while both wait | TC-G4-1–2 |
| `p10_ok.png`, `p10_fail2.png` | OK after 1, 3 attempts respectively | TC-G5-1 |
| `p10_poison.png`, `p10_a.png`, `p10_b.png` | ERROR after 3 attempts, OK, OK | TC-G5-2 |
| `p10_01.png`–`p10_30.png`, `p10_u1.png`–`p10_u5.png` | OK if accepted; normal queue limit 200, urgent bypasses limit | TC-G6-1–2 |
| `p45.png` | WARN before reviewer override | TC-G8-1–2 |
| `p10.png`, `p45.png`, `p10_99x128_x1.png`, `p10_99x128_x2.png`, `p10_poison.png` | OK, WARN, INVALID, INVALID, ERROR | TC-G9-1, TC-G11-1 |
| `p10_report001.png`–`p10_report168.png`, `p45_report001.png`–`p45_report168.png` | OK / WARN; select 167:168, 1:1, or 168:167 | TC-G10-1–3 |
| `p10.png` | OK | TC-G12-1 |
| `p10_b1_01.png`–`p10_b10_30.png` | OK; 10 batches of 30 | TC-UI-1 |
| `p10_lb01.png`–`p10_lb30.png` | OK | TC-LB-1 |
| `p10_fo01.png`–`p10_fo20.png` | OK with one mock stopped | TC-FO-1 |

For G6 reuse the numbered files across batches; each submission creates distinct rows. Zero-file, authentication, system, bug-mode and GPU cases require actions or real hidden inputs, rather than additional synthetic files. Model malformed-response cases require a stubbed response, not an image filename. Expected statuses assume normal `BUG_MODE=0` and successful processing unless otherwise specified.
