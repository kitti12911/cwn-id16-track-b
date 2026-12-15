# REPORT · StormEye (ข้อ 6) · แผนเทียบของจริง

**run:** `id16b-20261215-170049` (รันครั้งแรก 17:00 · resume 2 ครั้ง หลังแก้ blocks.json) · โฟลเดอร์ run ที่คัดลอกมา: [`hw/agent-team/`](../agent-team/) (`board.md` · `state.json` · `ledger.jsonl` · คำตอบดิบ `out/` `msgs/`)

## 1. ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | input · output | ครั้งที่รัน | รอบ (`review`) | ประวัติ | สถานะ | ไฟล์ผล |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B01 | `cyolo` | cyolo1 | cyolo1 | 7.5 | 0.7 | 9,630 | 107,879 · 1,631 | 1 | 1 รอบ | — | ok | `SKELETON.md` |
| B02 | `review` | yolo2, cyolo1 | cyolo1, yolo1 | 1.7 | 26.2 | 501,111 | 8,760,187 · 67,569 | 2 | 2 รอบ + 2 รอบ | ครั้ง 1: not_approved | ok | `ADAPTER-06-CHECK.md` |
| B03 | `yolo` | yolo1 | yolo1 | 6.9 | 2.1 | 48,310 | 717,784 · 8,890 | 1 | 1 รอบ | — | ok | `BUGMODE.md` |
| B04 | `cyolo` | cyolo1 | cyolo1 | 18.7 | 1.6 | 29,057 | 308,202 · 3,972 | 1 | 1 รอบ | — | ok | `tests/e2e/FIXTURES.md` |
| B05 | `yolo` | yolo1 | yolo1 | 13.8 | 4.3 | 89,934 | 1,416,285 · 12,814 | 1 | 1 รอบ | ครั้ง 1: รอบล็อกก่อนหน้า (blocked) | ok | `tests/e2e/min.spec.ts` |
| B06 | `yolo` | yolo2 | yolo2 | 13.8 | 9.4 | 238,711 | 5,733,478 · 63,183 | 1 | 1 รอบ | — | ok | `tests/e2e/rules.spec.ts` |
| B07 | `debate` | yolo1, cyolo1, yolo2 | cyolo1, yolo2 | 9.0 | 3.8 | 147,545 | 1,137,749 · 16,061 | 1 | 1 รอบ (2 คำตอบ + ผู้ตัดสิน) | — | ok | `decisions/train-settings.md` |
| B08 | `yolo` | yolo1 | yolo2 | 6.9 | 9.6 | 116,691 | 1,698,770 · 22,797 | 2 | 1 รอบ | ครั้ง 1: error | ok | `ai/box/RUNBOOK-16b.md` |
| B09 | `cyolo` | cyolo1 | cyolo1 | 18.7 | 3.6 | 60,916 | 2,070,219 · 5,252 | 1 | 1 รอบ | — | ok | `SERVING-CHECK.md` |
| B10 | `cyolo` | cyolo1 | cyolo1 | 7.5 | 0.8 | 22,094 | 195,330 · 1,559 | 1 | 1 รอบ | — | ok | `README.md` |
| B11 | `review` | yolo1, cyolo1 | cyolo1, yolo1, yolo2 | 0.8 | 23.2 | 685,289 | 13,148,267 · 124,987 | 2 | 2 รอบ + 2 รอบ | ครั้ง 1: blocked; ครั้ง 2: not_approved | ok | `SECURITY-CHECK.md` |
| B12 | `yolo` | yolo2 | yolo2 | 13.8 | 31.9 | 442 | 104,752 · 106 | 1 | 1 รอบ | ครั้ง 1–2: รอบล็อกก่อนหน้า (blocked) | ok | `TEST.md` |

- **นาทีจริง** = เวลาที่ agent ทำงานจริงรวมทุกครั้ง (ผลรวม `duration_s` ใน `ledger.jsonl` ของบล็อกนั้น · บล็อก `review` รวมเวลาผู้ทำและผู้ตรวจ) · ไม่รวมเวลารอคิว
- **ครั้งที่รัน** = จำนวนครั้งที่ team.py เริ่มบล็อกนี้ (รันแรก + resume) · **รอบ** = จำนวนรอบ ทำ → ตรวจ ของแต่ละครั้ง (จาก `ledger.jsonl` · `state.json` เก็บเฉพาะครั้งล่าสุด)
- tokens รวมทุกบล็อก (ไม่รวม cache read) = **1,949,730** = ผลรวมจาก `ledger.jsonl` (29 บรรทัด)
- เวลารวม: แผน **62.8 นาที** (wall clock ตาม Gantt แผน) · agent ทำงานจริงรวม **117.2 นาที** · wall clock ตั้งแต่เริ่มถึงจบ ดู [gantt-actual.png](gantt-actual.png) · บล็อกเสร็จ **12 / 12**
- รหัสบล็อกใน `agent-team/state.json` ตรงกับ `plan/blocks.json` ทุกตัว: **ใช่** (B01–B12)

## 2. Gantt จริง

![Gantt จริง](gantt-actual.png)

![แผนเทียบจริง](compare.png)

## 3. บล็อกที่คลาดจากแผนมากที่สุด

**บล็อก:** `B02` · นาทีแผน 1.7 → นาทีจริง 26.2 (ต่าง 24.5 นาที) · 2 ครั้ง

สาเหตุ: แผนให้ B02 (`review`) 1.7 นาที เพราะค่า k ของ `review` จาก calib เดิมต่ำมาก (0.046) แต่จริงใช้ 4 รอบ ทำ → ตรวจ ใน 2 ครั้ง: ครั้งที่ 1 ผู้ตรวจ Codex ขอให้คุม `summary_len` ≤ 2000 และให้การตัดช่องว่างของ TypeScript กับ Python ตรงกัน แล้วรอบ 2 เจอ JPEG แบบ CMYK ที่เว็บกับ Python ตัดสิน R3 ต่างกัน → ไม่ได้ APPROVED ใน 2 รอบ · ครั้งที่ 2 (หลังเราตัดสินทั้ง 3 เรื่องใน blocks.json) ผ่านในรอบที่ 2 · แต่ละรอบรัน vitest + pytest เต็มชุด ทำให้ใช้ 26 นาที

สิ่งที่แก้ระหว่างทาง (ทั้ง run): ครั้งที่ 1: B02 ไม่ได้ APPROVED ใน 2 รอบ · B08 ตายโดยไม่มี output (pattern `pgrep -f` ในสคริปต์ไปตรงกับพรอมต์ของ agent เอง) · ทั้ง 2 ข้อใช้ compose project ชื่อ `app` ชนพอร์ต 3430 กัน → แก้ blocks.json: กติการ่วม (COMPOSE_PROJECT_NAME=id16b · `flock` ล็อกพอร์ต · ห้าม kill/pkill) · ตัดสิน summary_len / ช่องว่าง / CMYK · เกณฑ์ APPROVE ที่จบได้ · timeout ยาวขึ้น · resume ครั้งที่ 1 · B11 ไม่ผ่าน 2 รอบ (K8 ไม่นับคำขอที่ไม่มี upstream ในตัวหาร · .gitignore ระดับ repo) → ตัดสินใน blocks.json · resume ครั้งที่ 2 · ทุกบล็อกผ่าน

สิ่งที่เปลี่ยนในแผนครั้งถัดไป: ใช้ค่า k ใหม่ใน `calib.json` (yolo 0.513 · review 0.427 · cyolo 0.143 · debate 0.236) ทำให้บล็อก `review` ได้เวลามากขึ้นราว 9 เท่า · เขียนการตัดสินกรณีขอบที่โจทย์ไม่ได้ระบุ (ภาพ CMYK · ช่องว่าง Unicode) และเกณฑ์ APPROVE ไว้ใน `done` ตั้งแต่แรก · ใส่กติการ่วม (พอร์ต · compose project · ห้าม kill) ตั้งแต่แผนแรก
