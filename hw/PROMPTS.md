# PROMPTS · StormEye (ข้อ 6 · แทร็ก B)

พรอมต์ทุกขั้นที่ใช้จริง เรียงตามรหัสขั้นในเกณฑ์คะแนน · คำตอบของ AI แต่ละขั้นเก็บใน
[`results/answers/`](results/answers/) ชื่อไฟล์ `<รหัสขั้น>-<เรื่อง>.md`

| รหัส | ขั้น | CLI · บัญชี | วันที่ | คำตอบ |
| --- | --- | --- | --- | --- |
| A1–A4 | ร่างเอกสารระยะ A | Claude Code · `main (Claude Code ในเครื่องผู้สอบ)` | 12 ธ.ค. 2569 (ร่าง) · `TBD (run)` (หลัง T0) | `results/answers/A-docs.md` |
| B1–B2 | วางแผน `dag-planner` | Claude Code · Opus 5.5 | 15 ธ.ค. 2569 | `results/answers/B1-plan.md` |
| B3 | รันทีม `agent-team` | Claude Code CLI · `yolo1` `yolo2` + Codex CLI · `cyolo1` | 15 ธ.ค. 2569 · run `id16b-20261215-170049` | `agent-team/ledger.jsonl` |
| M1–M4 | เทรนและวิเคราะห์ | `TBD (run)` | `TBD (run)` | `results/answers/M-train.md` |
| C1–C5 | Deploy และวัดผล | `TBD (run)` | `TBD (run)` | `results/answers/C-serve.md` |
| D1–D2 | Charter · Test Plan | Claude Code · `main (Claude Code ในเครื่องผู้สอบ)` | 12 ธ.ค. 2569 (ร่าง) | `results/answers/D-test-docs.md` |
| D3 | ตรวจไขว้ Test Plan | Codex CLI · `cyolo1` | 15 ธ.ค. 2569 · run `r20261215-164614-pnb` | `results/answers/D3-plan-review.md` |
| D4–D5 | Playwright · Bug Hunt | `TBD (run)` | `TBD (run)` | `results/answers/D4-tests.md` |
| E1–E3 | ปิดงาน · DELIVERY | `TBD (run)` | `TBD (run)` | `results/answers/E-close.md` |

---

## A1–A4 · ร่างเอกสารระยะ A (ก่อน T0 · ข้อยังไม่ประกาศ จึงร่างจากโจทย์ที่ได้)

```text
Draft the written deliverables for two homework repositories. Precise technical writer + QA lead; graded by
the teacher against a rubric, so every rubric item must be met exactly.
Read: the brief 05_Final_Homework/README.md (repo layout, phases A1-A4, D, root files, rubric tables),
problems/09_bloodcount.md (Track A, repo cwn-id16-track-a) and problems/06_stormeye.md (Track B, repo cwn-id16-track-b).
Section 1.1 of each is the customer interview: every user story / requirement must quote the interview line
it comes from. Use the teacher's worked examples (example/A_sitefleet, example/B_beandoctor) for shape, but
follow the README where they differ. Describe our kit (hw/app: SPEC.md, problem adapters p09/p06, rules,
BUG_MODE bugs G3/G4/G6, data-testids, conformance tests V1-V17).
Write: docs/USER-STORIES (>= 15, Must/Should/Could, quote), REQUIREMENTS (FR, 16 BR with 3 edge values each,
NFR >= 6 with the SLO and quality targets, user story -> requirement table), DESIGN (4 Mermaid diagrams,
Dispatcher <-> NGINX API contract, Outbox/Dispatcher for G3-G6, the 5 parts of the web spec), TEST-DATA,
BUGS-SECRET. Anything that depends on T0 (nonce, tag, hidden set, real numbers, commit SHAs) is a placeholder.
```

## D1–D2 · ร่าง Charter และ Test Plan

```text
Same task, phase D part: CHARTERS (>= 4), EXPLORATION (expected result written before the found result),
TEST-PLAN with >= 30 Test Cases named TC-..., including all 19 minimum Test Cases of problem 06 section 9,
a traceability table where every FR and BR has a Test Case, and numeric exit criteria. Templates for
PLAN-REVIEW, TEST-REPORT (one row per Test Case + GIF link) and BUG-HUNT. Result cells stay "TBD (run)".
```

## B1–B2 · วางแผน

ผู้ทำ: Claude Code (Opus 5.5) ในเครื่องเรา · 15 ธ.ค. 2569 · พรอมต์ที่สั่ง:

```text
Phase B for repo-16b: split the build of hw/app into 10-14 blocks for dag-planner + agent-team.
Use >= 4 skills (yolo = Claude, cyolo = Codex, review = Claude does + Codex checks, debate = Claude vs Codex
+ judge) and >= 1 review block. Start from the shared base app, cover: adapter rules audit, BUG_MODE bugs,
fixtures, Playwright TCs of TEST-PLAN 4.1 and 4.2, training settings, the GPU-box runbook (recorder first),
serving check, README, security review, and a last exclusive integrate + test block.
Each block: id, title, size, depends_on, skill, difficulty, output, done (checkable), detail.
Then: dagplan.py dag / plan (real quota) / what-if with cyolo1 at 100% / export.
```

blocks.json ทำโดยสคริปต์ `make_blocks_16x.py` (เก็บในเครื่อง) · คำสั่งที่รัน:
`dagplan.py dag id16b` → `dagplan.py plan id16b --max-agents 4 --accounts yolo1,yolo2,cyolo1` → `dagplan.py plan id16b --max-agents 4 --accounts yolo1:64,yolo2:64,cyolo1:0` (what-if · ค่าคือ headroom %) →
`dagplan.py export id16b` · ผล: [plan/PLAN.md](plan/PLAN.md) · คำตอบ: `results/answers/B1-plan.md`

## B3 · รันทีม

พรอมต์ของแต่ละบล็อก = `goal` + `detail` + `done` ใน [plan/blocks.json](plan/blocks.json) (agent-team ประกอบให้
ทุกตัวอักษร) · คำสั่ง: `team.py run /workspace/plans/id16b/graph.json` (run `id16b-20261215-170049`)
แล้ว `team.py run --resume id16b-20261215-170049 graph.json` หลังแก้ blocks.json (รายละเอียดการแก้:
[plan/REPORT.md](plan/REPORT.md) ข้อ 3) · คำตอบดิบของทุกบล็อก: [agent-team/](agent-team/) (`ledger.jsonl` ·
`board.md` · `out/` · `msgs/`)

## M1–M4 · เทรน

```text
TBD (run)
```

## C1–C5 · Deploy และวัดผล

```text
TBD (run)
```

## D3 · ตรวจไขว้ Test Plan

พรอมต์อยู่ใน [test/PLAN-REVIEW.md](test/PLAN-REVIEW.md) (ส่งข้อความเดียวกันทุกตัวอักษร)

## D4–D5 · Playwright และ Bug Hunt

```text
TBD (run)
```

## E1–E3 · ปิดงาน

```text
TBD (run)
```
