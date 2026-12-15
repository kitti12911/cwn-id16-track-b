# Test Plan · StormEye (ข้อ 6 · แทร็ก B)

**ระบบที่ทดสอบ:** `hw/app` โหมดจำลอง (`AI_MODE=mock` · `PROBLEM=06` · `BUG_MODE=0`) + 1 Test Case ในโหมด GPU (TC-GPU-1)
**ผู้เขียน:** ทีม AI ฝั่ง Claude (บัญชีตาม `agent-team/ledger.jsonl`: `main (Claude Code ในเครื่องผู้สอบ)`) · **ผู้ตรวจไขว้:** CLI
อีกค่าย (Codex) ดู [PLAN-REVIEW.md](PLAN-REVIEW.md)
**อ้างอิง:** [REQUIREMENTS.md](../docs/REQUIREMENTS.md) · [TEST-DATA.md](../docs/TEST-DATA.md) ·
[CHARTERS.md](CHARTERS.md) · ผล: [TEST-REPORT.md](TEST-REPORT.md)

---

## 1. ขอบเขต

| ทดสอบ | ไม่ทดสอบในแผนนี้ (มีหลักฐานแยก) |
| --- | --- |
| กติกา R1–R4 · G1–G12 ที่ค่าขอบ · หน้าเว็บและ `data-testid` · สิทธิ์ · รายงาน · CSV · telemetry · กระจายงานและ Failover ของโหมดจำลอง · `BUG_MODE=1` · เส้นทางเว็บ → NGINX → GPU 1 รอบ (TC-GPU-1) | ความแม่นของโมเดล (`COMPARE.md` · `predictions.jsonl`) · ความจุ Serving (`summary.json` · `SERVING.md`) · Failover บน GPU (`failover_timeline.json`) · หลักฐานเครื่อง (`evidence-live`) |

## 2. สภาพแวดล้อม

| เรื่อง | ค่า |
| --- | --- |
| เปิดระบบ | `cd hw/app && cp .env.example .env && docker compose up -d --build` · เว็บ `http://127.0.0.1:3430` |
| เครื่องมือ | Playwright (Chromium) · สคริปต์ใน `hw/test/e2e/` · `playwright-cli` สำหรับสำรวจ (D1) |
| ข้อมูล | ไฟล์จาก `gen-fixtures.ts` ตาม [TEST-DATA.md](../docs/TEST-DATA.md) · เริ่มทุก TC ด้วย `POST /api/test/reset` |
| หลักฐาน | วิดีโอ Playwright → GIF `hw/evidence/gif/TC-<รหัส>.gif` (10 fps · กว้าง 960 px · ≤ 3 MB · ≤ 20 วินาที) · TC ที่เตรียมข้อมูลนาน อัดเฉพาะช่วงตรวจผล (ขั้นเตรียมทำผ่าน API ก่อนเริ่มอัด) |

## 3. Entry Criteria

1. `/api/health` ตอบ 200 ภายใน 600 วินาทีหลัง 3 คำสั่ง
2. unit test ของเว็บ (`vitest`) ผ่านทั้งหมด
3. `STUDENT_TAG` ใน `.env.example` เป็น `hw-16b-r4hadj` (หลัง T0)

---

## 4. Test Case (47 ข้อ)

ระดับ: **H** = ตรงกับข้อขั้นต่ำของโจทย์หรือหมวด V · **M** = อื่น ๆ · ทุก TC ใช้บัญชี `staff1` ส่งงานและ `reviewer1`
ตรวจผล ยกเว้นระบุ

### 4.1 Test Case ขั้นต่ำของโจทย์ (หัวข้อ 9 ของ 06_stormeye.md · ครบ 19 ข้อ)

| รหัส | ทดสอบ | ข้อมูล | ผลที่คาด | Req | ระดับ | V |
| --- | --- | --- | --- | --- | --- | --- |
| TC-R1-1 | `p_pct` = 39 (ต่ำกว่าเส้น 40) | `p39.png` | `WARN` (จาก R2) | R1 · R2 · G7 · FR-05 · FR-06 | H | V2 |
| TC-R1-2 | `p_pct` = 40 | `p40.png` | `WARN` | R1 | H | V2 |
| TC-R1-3 | `p_pct` = 41 | `p41.png` | `WARN` | R1 | H | V2 |
| TC-R1-4 | `p_pct` = 69 (ต่ำกว่าเส้น 70) | `p69.png` | `WARN` | R1 | H | V2 |
| TC-R1-5 | `p_pct` = 70 | `p70.png` | `ALERT` | R1 | H | V2 |
| TC-R1-6 | `p_pct` = 71 | `p71.png` | `ALERT` | R1 | H | V2 |
| TC-R2-1 | `p_pct` = 34 | `p34.png` | `OK` | R2 · FR-06 | H | V3 |
| TC-R2-2 | `p_pct` = 35 | `p35.png` | `WARN` | R2 | H | V3 |
| TC-R2-3 | `p_pct` = 36 | `p36.png` | `WARN` | R2 | H | V3 |
| TC-R3-1 | เมฆ 59 แถวจาก 100 | `p10_white59.png` (PNG 100 × 100) | `OK` | R3 · FR-06 | H | V4 |
| TC-R3-2 | เมฆ 60 แถว (W × 100 = 60 × P) | `p10_white60.png` | `OK` | R3 | H | V4 |
| TC-R3-3 | เมฆ 61 แถว | `p10_white61.png` | `INVALID` | R3 | H | V4 |
| TC-R4-1 | ด้านสั้น 99 | `p10_99x128.png` | `INVALID` | R4 · FR-06 | H | V5 |
| TC-R4-2 | ด้านสั้น 100 | `p10_100x128.png` | `OK` | R4 | H | V5 |
| TC-R4-3 | ด้านสั้น 101 | `p10_101x128.png` | `OK` | R4 | H | V5 |
| TC-PRI-1 | `p90` (ALERT) + เมฆ 61 แถว | `p90_white61.png` | `INVALID` (G7) | G7 · R3 · FR-06 | H | V6 |
| TC-PRI-2 | `p90` (ALERT) + 99 × 128 | `p90_99x128.png` | `INVALID` (G7) | G7 · R4 · FR-06 | H | V6 |
| TC-SUM-1 | หน้าสรุปชุดงาน | ชุดเดียว `p10.png` · `p45.png` · `p72.png` · `p90.png` → เปิด `/batch/<id>` | `batch-summary`: `OK` 1 · `WARN` 1 · `ALERT` 2 · สรุป `สรุปจำลอง p90` → `p72` → `p45` ตามลำดับ | FR-08 | H | — |
| TC-MOCK-1 | ชื่อไฟล์ไม่ตรงรูปแบบ | `house.png` (เทา 128 × 128) | `OK` (ค่าตั้งต้น `p10`) | FR-14 | H | V1 |

วิธีตรวจของกลุ่มนี้: ส่งภาพ 1 ไฟล์ต่อชุด (ยกเว้น TC-SUM-1) → รอ `result-row` ที่ `data-item` ตรงชื่อไฟล์ได้สถานะสุดท้าย
→ ตรวจ `data-status` และ `data-original-status` · ตรวจ `label` และ `p_pct` ที่แสดงในแถวด้วย (FR-07)

### 4.2 Test Case ของกติกากลางและระบบ (27 ข้อ)

| รหัส | ทดสอบ | ขั้นตอนและข้อมูล | ผลที่คาด | Req | ระดับ | V |
| --- | --- | --- | --- | --- | --- | --- |
| TC-SYS-1 | เปิดระบบ · health · build-stamp | clone ใหม่ → 3 คำสั่ง → `GET /api/health` → เปิดทุกหน้า | 200 `{"status":"ok"}` ≤ 600 วินาที · ทุกหน้ามี `build-stamp` ที่มี `hw-16b-r4hadj` · `mock` · commit · เวลา UTC | FR-13 · NFR-04 | H | V1 |
| TC-AUTH-1 | ล็อกอิน 4 บัญชี · รหัสผิด | ล็อกอิน `staff1` `staff2` `reviewer1` `admin1` · แล้ว `staff1` + `wrong-pass` | เข้าได้ 4 บัญชี · รหัสผิดแสดง `login-error` ไม่มีเซสชัน | FR-01 · G12 | H | V1 |
| TC-UI-1 | หน้าเดียว ≥ 300 แถว · วันที่รายงาน | ส่ง 10 ชุด × 30 ภาพ · `reviewer1` เปิด `/results` และ `/report` | 300 `result-row` ในหน้าเดียว แถวบนสุดเป็นชุดล่าสุด · `report-date` = วันนี้ Asia/Bangkok | FR-03 · FR-07 · FR-10 | M | — |
| TC-G1-1 | ชุด 30 รับ | ชุดปกติ 30 ภาพ | รับ 30 แถว สถานะสุดท้ายครบ ≤ 60 วินาที | G1 · FR-02 · FR-03 · NFR-04 | H | V7 |
| TC-G1-2 | ชุด 31 และ 0 ปฏิเสธ | ชุด 31 ภาพ · กดส่งโดยไม่เลือกไฟล์ | ทั้ง 2 กรณี `submit-error` · แถวเพิ่ม 0 | G1 · FR-02 | H | V7 |
| TC-G2-1 | ภาพ 5 MB พอดีรับ | `house_max5mb.png` (5,242,880 ไบต์) | รับ · ได้ `OK` | G2 · FR-02 | H | V7 |
| TC-G2-2 | เกิน 1 ไบต์ · ผิดชนิด ปฏิเสธทั้งชุด | (ก) `house_over5mb.png` + ภาพปกติ 2 (ข) `p10_fake.png` (ข้อความ) + ภาพปกติ 2 | ปฏิเสธทั้งชุดทั้ง 2 กรณี · แถวเพิ่ม 0 | G2 · FR-02 | H | V7 |
| TC-G3-1 | ชุดด่วน 5 รับ | ติ๊ก `submit-urgent` · 5 ภาพ | รับ · ทุกแถว `data-urgent="true"` | G3 · FR-02 | H | V8 |
| TC-G3-2 | ชุดด่วน 6 ปฏิเสธ | ติ๊กด่วน · 6 ภาพ | `submit-error` · แถวเพิ่ม 0 | G3 · FR-02 | H | V8 |
| TC-G4-1 | ด่วน 4 : ปกติ 1 | หยุด Dispatcher → ปกติ 10 → ด่วน 5 → ด่วน 5 → เปิด | `data-seq` 1–20 ครบ · ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ · ด่วนทุกตัวก่อนปกติตัวที่ 3 · ลำดับตาม TEST-DATA | G4 · FR-04 | H | V9 |
| TC-G4-2 | ไม่มีปกติรอ → ด่วนติดกันได้ | หยุด → ด่วน 5 + ด่วน 5 → เปิด | `data-seq` 1–10 เป็นด่วนทั้งหมด | G4 · FR-04 | M | — |
| TC-G5-1 | ล้มเหลว 2 ครั้งแล้วสำเร็จ | `p10_ok.png` + `p10_fail2.png` | `fail2` → `OK` `data-attempts` 3 · `ok` → `data-attempts` 1 | G5 · FR-04 · FR-14 | H | V10 |
| TC-G5-2 | ล้มเหลว 3 ครั้ง → `ERROR` | `p10_poison.png` + ภาพปกติ 2 · แล้วส่ง `poison` ซ้ำ | `poison` → `ERROR` `data-attempts` 3 · อีก 2 ภาพได้ผลครบ · ส่งซ้ำได้เป็นรายการใหม่ | G5 · FR-04 | H | V10 |
| TC-G6-1 | เพดาน 200 · 201 → 429 | หยุด → สะสมปกติให้ P + n = 199 → 200 → 201 | 199 และ 200 รับ · 201 → HTTP 429 `Retry-After: 60` · `submit-error` · แถวเพิ่ม 0 · `telemetry-pending` = 200 | G6 · FR-02 · FR-11 | H | V11 |
| TC-G6-2 | คิวเต็มแต่ด่วนยังรับ · ช่วง `Retry-After` | หยุด dispatcher (pause) → สะสมคิวปกติให้ `telemetry-pending` = 200 → ชุดด่วน 5 → ชุดปกติ 9 ทาง API · teardown: resume + reset | ด่วนรับ 5 แถว · ชุด 9 ได้ 429 `Retry-After: 120` | G6 · FR-02 | H | V11 |
| TC-G8-1 | เหตุผล 9 · 10 · 11 ตัวอักษร | ภาพ `WARN` · `reviewer1` แก้เป็น `OK` 3 ครั้งตาม TEST-DATA | 9 → `override-error` ยัง `WARN` · 10 · 11 → `OK` · `data-original-status` = `WARN` | G8 · FR-09 | H | V12 |
| TC-G8-2 | ผู้ส่งงานแก้ผลไม่ได้ | `staff1` เปิด `/results` · เรียก `POST /api/override` | ไม่มี `override-open` · API 403 | G8 · G12 · FR-09 · FR-12 | H | V12 |
| TC-G9-1 | อัตราปกติ · ไม่นับ `INVALID`/`ERROR` · `NA` · ตามการแก้ผล | U1: 2 OK + 3 WARN + 2 INVALID + 1 ERROR · U2: 1 INVALID + 1 ERROR · แก้ WARN → OK 1 ภาพ | U1 `total` 8 · 2 / 5 = 40.0 `red` → 3 / 5 = 60.0 `none` หลังแก้ · U2 `NA` `none` | G9 · FR-10 | H | V13 |
| TC-G9-2 | ปัดครึ่งขึ้นที่จุดกึ่งกลาง | U1: 197 OK + 203 WARN (ส่งเป็นชุดละ ≤ 200 ให้ผ่าน G6) | 197 / 400 = 49.25% → `data-ok-rate` **49.3** (ไม่ใช่ 49.2 แบบปัดคู่) · `red` | G9 · G10 · FR-10 | H | V13 |
| TC-G10-1 | ต่ำกว่าเกณฑ์ 0.1 | U1: 167 OK + 168 WARN | `data-ok-rate` 49.9 · `data-alert="red"` | G10 · FR-10 | H | V13 |
| TC-G10-2 | เท่ากับเกณฑ์ | U1: 1 OK + 1 WARN | 50.0 · `none` | G10 | H | V13 |
| TC-G10-3 | สูงกว่าเกณฑ์ 0.1 | U1: 168 OK + 167 WARN | 50.1 · `none` | G10 | H | V13 |
| TC-G11-1 | CSV | ข้อมูลของ TC-G9-1 → `report-export-csv` | หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · ค่าตรงกับ `report-row` ทุกช่อง | G11 · FR-10 | H | V13 |
| TC-G12-1 | สิทธิ์ 3 บทบาท | `staff1` และ `staff2` ส่งคนละ 1 ภาพ · เปิดทุกหน้าโดยตรงด้วยทั้ง 4 บัญชี | `staff2` ไม่เห็นแถวและหน้าชุดงานของ `U1` · `staff1` เปิด `/telemetry` ไม่ได้ · `admin1` ส่งงาน แก้ผล `/report` ไม่ได้ · `reviewer1` เห็น 2 หน่วย | G12 · FR-12 | H | V14 |
| TC-LB-1 | กระจายงาน 2 upstream | ชุดปกติ 30 ภาพ · `admin1` เปิด `/telemetry` | `upstream-row` 2 แถว `data-count` > 0 · `logs/nginx_access.log` มี 2 upstream และช่องสุดท้าย = `STUDENT_TAG` | FR-11 · FR-14 | H | V15 |
| TC-FO-1 | Failover โหมดจำลอง | `docker compose stop mock-ai-1` → ชุด 20 ภาพ → รอจนครบ 20 สถานะสุดท้าย → ที่วินาทีที่ ≥ 31 หลังหยุด ส่งอีก 1 ภาพ (ให้ `mock-ai-2` มีคำตอบใน 30 วินาทีล่าสุด) → เปิด `/telemetry` · GIF บันทึกเฉพาะช่วงตรวจผล ≤ 20 วินาที | 21 รายการสถานะสุดท้ายไม่มี `ERROR` · `mock-ai-1` เป็น `down` (ไม่มีคำตอบใน 30 วินาทีล่าสุดขณะที่ `mock-ai-2` มี) · `mock-ai-2` เป็น `up` | FR-11 · NFR-03 | H | V16 |
| TC-BUG-1 | `BUG_MODE=1` ถูกจับได้ | เปิดเว็บด้วย `BUG_MODE=1` → รัน TC ทั้งหมดของหัวข้อ 4.1–4.2 (ยกเว้น TC-GPU-1 และ TC-BUG-1 เอง) ด้วย runner เดียวกับ D4 · GIF ≤ 20 วินาทีของสรุปผล runner | ไม่ผ่าน ≥ 3 กติกาในกลุ่ม R1–R4 · G3–G6 | FR-15 | H | V17 |
| TC-GPU-1 | เว็บ → NGINX → 2 GPU (ระยะ C1) | โหมด GPU · ส่ง 10 รายการแรกของ `ORDER` ผ่าน `/submit` | สถานะครบ 10 · `data-request-id` ทั้ง 10 พบใน `results/serving/nginx_access.log` · upstream มีทั้ง `127.0.0.1:8001` และ `127.0.0.1:8002` · `build-stamp` แสดง `gpu` และ instance id | FR-16 · NFR-05 | H | — |

TC-GPU-1 ใช้วิดีโอเดียวกับ `evidence/gif/gpu-e2e.gif` และบันทึกสำเนาเป็น `TC-GPU-1.gif`

---

## 5. Traceability

### 5.1 FR → Test Case (ทุก FR มี ≥ 1 ข้อ)

| FR | Test Case |
| --- | --- |
| FR-01 เข้าสู่ระบบ | TC-AUTH-1 |
| FR-02 ส่งภาพเป็นชุด | TC-G1-1 · TC-G1-2 · TC-G2-1 · TC-G2-2 · TC-G3-1 · TC-G3-2 · TC-G6-1 · TC-G6-2 |
| FR-03 Outbox | TC-G1-1 · TC-UI-1 · TC-G4-1 |
| FR-04 Dispatcher | TC-G4-1 · TC-G4-2 · TC-G5-1 · TC-G5-2 |
| FR-05 แปลงคำตอบของโมเดล | TC-R1-1 ถึง TC-R1-6 · TC-R2-1 ถึง TC-R2-3 · TC-SUM-1 |
| FR-06 สถานะจากภาพจริง | TC-R3-1 ถึง TC-R3-3 · TC-R4-1 ถึง TC-R4-3 · TC-PRI-1 · TC-PRI-2 |
| FR-07 `/results` | TC-UI-1 · TC-R1-1 (ตรวจ `label` และ `p_pct` ในแถว) |
| FR-08 `/batch/<id>` | TC-SUM-1 · TC-G12-1 |
| FR-09 แก้ผล | TC-G8-1 · TC-G8-2 |
| FR-10 รายงานและ CSV | TC-G9-1 · TC-G9-2 · TC-G10-1 · TC-G10-2 · TC-G10-3 · TC-G11-1 · TC-UI-1 |
| FR-11 `/telemetry` | TC-G6-1 · TC-LB-1 · TC-FO-1 |
| FR-12 สิทธิ์ | TC-G12-1 · TC-G8-2 · TC-AUTH-1 |
| FR-13 build-stamp · health | TC-SYS-1 |
| FR-14 โหมดจำลอง · API ทดสอบ | TC-MOCK-1 · TC-G5-1 · TC-LB-1 |
| FR-15 `BUG_MODE` | TC-BUG-1 |
| FR-16 โมเดลบน 2 GPU | TC-GPU-1 |

### 5.2 BR → Test Case (ครบ 16 ข้อ)

| BR | Test Case |
| --- | --- |
| G1 | TC-G1-1 · TC-G1-2 |
| G2 | TC-G2-1 · TC-G2-2 |
| G3 | TC-G3-1 · TC-G3-2 |
| G4 | TC-G4-1 · TC-G4-2 |
| G5 | TC-G5-1 · TC-G5-2 |
| G6 | TC-G6-1 · TC-G6-2 |
| G7 | TC-PRI-1 · TC-PRI-2 · TC-R1-1 |
| G8 | TC-G8-1 · TC-G8-2 |
| G9 | TC-G9-1 · TC-G9-2 |
| G10 | TC-G10-1 · TC-G10-2 · TC-G10-3 |
| G11 | TC-G11-1 |
| G12 | TC-G12-1 · TC-AUTH-1 · TC-G8-2 |
| R1 | TC-R1-1 ถึง TC-R1-6 |
| R2 | TC-R2-1 ถึง TC-R2-3 |
| R3 | TC-R3-1 ถึง TC-R3-3 · TC-PRI-1 |
| R4 | TC-R4-1 ถึง TC-R4-3 · TC-PRI-2 |

---

## 6. Exit Criteria (ตัวเลข)

| รหัส | เงื่อนไข | วัดจาก |
| --- | --- | --- |
| EC-1 | Test Case ขั้นต่ำของโจทย์ผ่าน **19 / 19** | TEST-REPORT ส่วน 4.1 |
| EC-2 | Test Case โหมดจำลองทั้งหมดผ่าน **≥ 95%** (≥ 44 จาก 46) และข้อที่ไม่ผ่านไม่มีสาเหตุ "เว็บผิด" ระดับ H | TEST-REPORT |
| EC-3 | ชุดตรวจ V1–V17 ของเรา (`hw/app/tests/conformance`) ผ่าน **17 / 17** | ผล Playwright JSON |
| EC-4 | `BUG_MODE=1` จับได้ **3 / 3** กติกา (ขั้นต่ำที่ยอมรับ ≥ 3 กติกาไม่ผ่านตาม V17) | BUG-HUNT.md |
| EC-5 | TC-GPU-1: สถานะครบ **10 / 10** และ `request_id` พบในล็อก **10 / 10** | `results/deploy/E2E.md` |
| EC-6 | GIF ครบ **47 / 47** ไฟล์ · ไฟล์ละ ≤ 3 MB และ ≤ 20 วินาที · รวม GIF ทั้งหมด (รวมฉาก GPU) ≤ 90 MB | นับชื่อไฟล์ตามรายการ TC · ขนาดต่อไฟล์จาก `stat` · ความยาวต่อไฟล์จาก `ffprobe` · ขนาดรวมจาก `du` |
| EC-7 | ข้อที่รุนแรงสูงจาก PLAN-REVIEW ได้รับการแก้ **100%** ก่อนเริ่ม D4 | PLAN-REVIEW.md |

ส่งมอบได้เมื่อผ่าน EC-1 ถึง EC-7 ทุกข้อ · ข้อสรุปอยู่ใน [DELIVERY.md](../DELIVERY.md)

## 7. ความเสี่ยงของการทดสอบ

| ความเสี่ยง | ทางลด |
| --- | --- |
| TC ที่ต้องเตรียมข้อมูลมาก (TC-G6-1 · TC-G10-1 · TC-G10-3 · TC-UI-1) ทำให้ GIF ยาวเกิน 20 วินาที | เตรียมข้อมูลผ่าน API ก่อนเริ่มอัด แล้วอัดเฉพาะช่วงตรวจผลบนหน้าเว็บ |
| รายการค้างจาก TC ก่อนหน้าทำให้ `data-seq` หรือ P ผิด | `POST /api/test/reset` ก่อนทุก TC และรันแบบ worker เดียว |
| วันที่ของรายงานเปลี่ยนตอนเที่ยงคืนเวลาไทย | ไม่รันกลุ่ม G9–G11 ช่วง 23:55–00:05 Asia/Bangkok |
| TC-FO-1 ทิ้ง `mock-ai-1` หยุดไว้ | `docker compose start mock-ai-1` ในขั้น teardown ของ TC |
| ตัวถอดรหัสภาพของเว็บให้ค่าพิกเซลต่างจาก Pillow (ชุดวัดผลลับเป็น JPG) | unit test เทียบ W ของภาพ JPG ตัวอย่างกับค่าจาก Pillow · สำรวจใน CH-5 |
| TC-G10-1 / TC-G10-3 ต้องส่ง 335 ไฟล์ ชนเพดาน G6 | ส่งผ่าน API ทีละ 30 ไฟล์และรอคิวลดก่อนชุดถัดไป |
