# Plan Review · ตรวจไขว้ Test Plan ด้วย CLI อีกค่าย (ขั้น D3)

| เรื่อง | ค่า |
| --- | --- |
| เอกสารที่ตรวจ | [TEST-PLAN.md](TEST-PLAN.md) รุ่นที่ส่งตรวจ sha256 `d5ad4b29b8dad2b8…` (ก่อนแก้) · commit `3e82ffe` (commit แรกที่มีไฟล์นี้ เป็นฉบับแก้ตามผลตรวจแล้ว) |
| ผู้เขียน Test Plan | Claude Code · บัญชี Claude ของผู้สอบ (แอป Claude Code บนเครื่อง · Opus 5.5) (ค่าย Anthropic) |
| ผู้ตรวจ | Codex CLI · บัญชี `cyolo1` (ค่าย OpenAI) · โมเดล `gpt-6.1-terra` effort `xhigh` |
| หลักฐานว่าต่างค่าย | บรรทัดใน `hw/agent-team/ledger.jsonl`: run `r20261215-164614-pnb` node `d3_review_16b` (`"account": "cyolo1", "cli": "codex"`) · สำเนาใน `hw/agent-team/d3-review/` (บัญชีและ CLI ของผู้เขียนกับผู้ตรวจ) |
| วันที่ | 15 ธันวาคม 2569 16:46–16:47 (UTC+7) |

## พรอมต์ที่ส่งให้ผู้ตรวจ

```text
You review a Test Plan written by another AI. Files: hw/test/TEST-PLAN.md, hw/docs/REQUIREMENTS.md,
hw/docs/TEST-DATA.md, and the problem file 06_stormeye.md (sections 5 and 9) plus the brief's
G1-G12 table and V1-V17 table. Problem file: /workspace/plans/cwn-base/app/ref/problems/06_stormeye.md · brief:
/workspace/plans/cwn-base/app/ref/brief.md (teacher's README, 15 Dec version). Read only: do not edit any file. Check:
1. every minimum Test Case of section 9 is present with the exact input and expected status;
2. every FR and every BR (G1-G12, R1-R4) has at least one Test Case;
3. every expected result matches the problem file and the brief (boundary values, Retry-After, ok_rate rounding);
4. exit criteria are numeric and measurable;
5. steps are runnable in mock mode and each Test Case can produce a GIF of at most 20 s.
Reply as a table: id | severity (high/medium/low) | Test Case or section | problem | fix.
High = a wrong expected result, a missing required Test Case, or a FR/BR with no Test Case.
```

## ผลการตรวจ

| # | ความรุนแรง | ส่วนที่เกี่ยว | ปัญหาที่ผู้ตรวจพบ | การแก้ (commit) | สถานะ |
| --- | --- | --- | --- | --- | --- |
| D3-01 | สูง | TC-G9-1 · TEST-DATA | 2 OK + 2 WARN = 50.0 ไม่ใช่ 40.0 และไม่แดง | เปลี่ยนเป็น 2 OK + 3 WARN (`total` 8): 40.0 `red` → 60.0 `none` | แก้แล้ว |
| D3-02 | กลาง | G9 ปัดเศษ | ไม่มีกรณีกึ่งกลาง | เพิ่ม TC-G9-2: 197 OK + 203 WARN → 49.3 `red` | แก้แล้ว |
| D3-03 | กลาง | TC-G6-2 | ไม่หยุด dispatcher ก่อนเติมคิว 200 | หยุด dispatcher → `telemetry-pending` = 200 → ด่วน 5 → ปกติ 9 · teardown resume + reset | แก้แล้ว |
| D3-04 | กลาง | TC-FO-1 | หยุด 10 วินาทีไม่รับประกัน `down` | ส่งอีก 1 ภาพที่วินาทีที่ ≥ 31 หลังหยุด แล้วตรวจ `down` / `up` | แก้แล้ว |
| D3-05 | กลาง | TC-BUG-1 | รันตัวเองซ้ำ | ยกเว้น TC-BUG-1 เอง · ใช้ runner ของ D4 | แก้แล้ว |
| D3-06 | กลาง | สภาพแวดล้อม · TC-SYS-1 · TC-GPU-1 | ข้อยกเว้นของ reset และวิธีบันทึก ≤ 20 วินาที | บันทึก GIF เฉพาะช่วงตรวจผล · รายละเอียดคำสั่งอยู่ในชุดทดสอบ D4 | ทำในขั้น D4 |
| D3-07 | กลาง | EC-6 · EC-5 | `du` วัดความยาวไม่ได้ | `ffprobe` วัดความยาว · `stat` ต่อไฟล์ · TC-GPU-1 ตรวจ 2 upstream อยู่แล้ว | แก้แล้ว |
| D3-08 | กลาง | ตาราง FR | FR-05 (JSON เสีย · label ผิด) และ FR-08 (ลำดับเมื่อเท่ากัน) ครอบคลุมบางส่วน | ครอบคลุมด้วย unit test ของชุดโค้ดกลาง (vitest / pytest ของ adapter 06) · บันทึกใน TEST-REPORT ขั้น D4 | ไม่แก้ในแผน: ความรุนแรงกลาง |
| D3-09 | กลาง | ความพร้อมรัน | ยังไม่มี `hw/app` และ runner | ประกอบจาก `cwn-base/app` ในขั้น B · runner Playwright ในขั้น D4 | ทำในขั้น B / D4 |

## สรุป

- ข้อรุนแรงสูง: **1** ข้อ · แก้แล้ว **1** ข้อ (เท่ากันตาม EC-7)
- ข้อกลางและต่ำที่ไม่แก้ในแผน: เหตุผลอยู่ในคอลัมน์ "การแก้" ของแต่ละข้อ (ส่วนใหญ่ทำในขั้น D4 ตอนมีเว็บและ runner)
- คำตอบเต็มของผู้ตรวจ: `hw/results/answers/D3-plan-review.md`
