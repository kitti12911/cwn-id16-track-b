# Bug Hunt · `BUG_MODE=1` (ขั้น D5)

**ขั้นตอน:** ผู้รัน (บัญชี `yolo2 (Claude Code CLI)`) ไม่เปิด `docs/BUGS-SECRET.md` ก่อนเขียนผลส่วน 1–3 ของไฟล์นี้

1. ใน `hw/app/.env` ตั้ง `BUG_MODE=1` แล้ว `docker compose up -d --build web`
2. รัน Test Case ทั้งหมดของ [TEST-PLAN.md](TEST-PLAN.md) หัวข้อ 4.1–4.2 (ยกเว้น TC-GPU-1) ด้วย `npx playwright test
   --reporter=list,json`
3. เก็บผลดิบใน `test/evidence/bughunt/`: `results.json` (Playwright JSON) · `run.log` · GIF ของข้อที่ไม่ผ่าน
4. คืน `BUG_MODE=0` แล้วรันซ้ำเพื่อยืนยันว่าข้อเดิมกลับมาผ่าน

## 1. ผลรัน

| เรื่อง | ค่า |
| --- | --- |
| commit | `{{COMMIT}}` |
| Test Case ที่รัน | `45` (4.1 ครบ 19 + 4.2 อีก 26 · ไม่รวม TC-BUG-1 และ TC-GPU-1) · เริ่ม 2026-12-15 15:02 UTC · 5.0 นาที · worker เดียว |
| ผ่าน / ไม่ผ่าน | `42` / `3` (flaky 0 · skipped 0) |
| ไฟล์ผล | `test/evidence/bughunt/results.json` · `test/evidence/bughunt/run.log` |
| เทียบ `BUG_MODE=0` | `test/evidence/results.json`: 46 ข้อ (45 ข้อเดียวกัน + TC-BUG-1) ผ่าน `46` / ไม่ผ่าน `0` · ทั้ง 3 ข้อด้านล่างผ่าน |

## 2. ข้อที่ไม่ผ่านเมื่อ `BUG_MODE=1` (ผ่านเมื่อ `BUG_MODE=0`)

| Test Case | กติกาที่สงสัย | ค่าขอบที่ผิด (ผลที่คาด → ผลจริง) | หลักฐาน |
| --- | --- | --- | --- |
| TC-G3-2 | G3 ชุดด่วนไม่เกิน 5 รายการ (ค่าขอบ 6 → ปฏิเสธทั้งชุด) | ติ๊กด่วน 6 ภาพ: ปฏิเสธ HTTP 400 + `submit-error` · แถวเพิ่ม 0 → **รับทั้งชุด HTTP 200** (`urgent batch of 6 accepted (HTTP 200)`) · TC-G3-1 (ด่วน 5 → รับ) ยังผ่าน | `results.json` · `run.log` (`rules.spec.ts:706`) |
| TC-G4-1 | G4 ลำดับ 4 : 1 (มีปกติรอ: ด่วนติดกัน 4 → ถัดไปต้องเป็นปกติ) | หยุด → ปกติ 10 → ด่วน 5 → ด่วน 5 → เปิด: ด่วนติดกันไม่เกิน 4 ขณะมีปกติรอ → **ด่วน 5 ติดกันที่ `data-seq` 1–5** ลำดับจริง `UUUUUNUUUUUNNNNNNNNN` (`5 urgent in a row at seq 5 while a normal waits`) · TC-G4-2 (ไม่มีปกติรอ) ยังผ่าน | `results.json` · `run.log` (`rules.spec.ts:746`) |
| TC-G6-1 | G6 เพดาน 429 (P + n ≤ 200 รับ · 201 → 429) | P + n = 201: HTTP 429 `Retry-After: 60` + `submit-error` → **รับ HTTP 200** (`P + n = 201 accepted (HTTP 200)`) · 199 และ 200 รับตามคาด (ผ่านก่อนถึงบรรทัดที่ล้ม) · TC-G6-2 (P + n = 209 → 429 `Retry-After: 120`) ยังผ่าน | `results.json` · `run.log` (`rules.spec.ts:831`) |

## 3. สรุป

**จับได้ `3` ข้อจาก 3** · Test Case ที่จับได้: `TC-G3-2` (G3) · `TC-G4-1` (G4) · `TC-G6-1` (G6)

- กติกาที่ผิดเมื่อ `BUG_MODE=1`: **G3 · G4 · G6** ทั้ง 3 ข้อเป็นการเลื่อนค่าขอบไป 1 หน่วยที่เส้นบน (ด่วน 6 รับ · ด่วนติดกัน 5 · P + n = 201 รับ)
  ส่วนค่าในเส้น (ด่วน 5 · ไม่มีปกติรอ · P + n ≤ 200 · 209) ยังถูก
- R1–R4 · G1 · G2 · G5 · G7–G12 ผ่านครบทุกข้อ → ไม่พบบั๊กในกติกาอื่น · ผ่าน TC-BUG-1 (V17: ไม่ผ่าน ≥ 3 กติกาในกลุ่ม R1–R4 · G3–G6) และ EC-4 (3 / 3)
- ข้อสรุปนี้มาจากผลรันเท่านั้น (หมายเหตุ: FR-15 ใน REQUIREMENTS.md ระบุชื่อกติกา G3 · G4 · G6 ไว้แล้ว แต่ไม่ระบุค่าขอบที่ผิด)

## 4. เทียบกับ BUGS-SECRET.md (เปิดหลังเขียนส่วน 1–3)

| บั๊กลับ | จับได้ไหม | Test Case ที่จับ | ถ้าจับไม่ได้: สาเหตุ · Test Case ที่ควรเพิ่ม |
| --- | --- | --- | --- |
| BUG-G3 | จับได้ | TC-G3-2 | — · ตรงกับบั๊กลับ: `urgentBatchMax` 5 → 6 · ด่วน 6 ภาพถูกรับ HTTP 200 (ด่วน 5 ยังรับใน TC-G3-1) |
| BUG-G4 | จับได้ | TC-G4-1 | — · ตรงกับบั๊กลับ: `urgentRunMax` 4 → 5 · ลำดับจริง `UUUUUNUUUUUNNNNNNNNN` = ด่วน 1–5 · ปกติ 6 · ด่วน 7–11 · ปกติ 12 ตามที่ BUGS-SECRET ระบุ (TC-G4-2 ยังผ่าน) |
| BUG-G6 | จับได้ | TC-G6-1 | — · ตรงกับบั๊กลับ: `queueCapAccept` 200 → 201 · P + n = 201 ถูกรับ HTTP 200 (199 · 200 รับ · TC-G6-2 ที่ 209 ยังได้ 429) |

**ผลเทียบ:** บั๊กลับ 3 ข้อ (G3 · G4 · G6) = กติกาที่สรุปในส่วน 3 ครบทั้ง 3 ข้อ · ไม่มีบั๊กที่จับไม่ได้ จึงไม่ต้องเพิ่ม Test Case ·
ไม่มีข้อที่ไม่ผ่านเกินจากบั๊กลับ (ไม่ผ่าน 3 = บั๊ก 3 · อีก 42 ข้อผ่านเหมือน `BUG_MODE=0`)

caught 3/3: TC-G3-2 · TC-G4-1 · TC-G6-1

## 5. ขั้น 4 · คืน `BUG_MODE=0` แล้วรันซ้ำ (ยืนยัน)

รันชุดเดียวกันทั้งหมดหลัง Bug Hunt ด้วย `BUG_MODE=0` เมื่อ 2026-12-15 15:24 UTC: ผ่าน **46** ไม่ผ่าน **0** (รวม TC-G3-2 · TC-G4-1 · TC-G6-1 ที่กลับมาผ่าน) · ผลดิบ [test/evidence/results.json](evidence/results.json) · [run.log](evidence/run.log) · รายข้อใน [TEST-REPORT.md](TEST-REPORT.md)
