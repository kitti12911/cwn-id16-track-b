# Bug Hunt · `BUG_MODE=1` (ขั้น D5)

**ขั้นตอน:** ผู้รัน (บัญชี `{{HUNTER_ACCOUNT}}`) ไม่เปิด `docs/BUGS-SECRET.md` ก่อนเขียนผลส่วน 1–3 ของไฟล์นี้

1. ใน `hw/app/.env` ตั้ง `BUG_MODE=1` แล้ว `docker compose up -d --build web`
2. รัน Test Case ทั้งหมดของ [TEST-PLAN.md](TEST-PLAN.md) หัวข้อ 4.1–4.2 (ยกเว้น TC-GPU-1) ด้วย `npx playwright test
   --reporter=list,json`
3. เก็บผลดิบใน `test/evidence/bughunt/`: `results.json` (Playwright JSON) · `run.log` · GIF ของข้อที่ไม่ผ่าน
4. คืน `BUG_MODE=0` แล้วรันซ้ำเพื่อยืนยันว่าข้อเดิมกลับมาผ่าน

## 1. ผลรัน

| เรื่อง | ค่า |
| --- | --- |
| commit | `{{COMMIT}}` |
| Test Case ที่รัน | `TBD (run)` |
| ผ่าน / ไม่ผ่าน | `TBD (run)` / `TBD (run)` |
| ไฟล์ผล | `test/evidence/bughunt/results.json` |

## 2. ข้อที่ไม่ผ่านเมื่อ `BUG_MODE=1` (ผ่านเมื่อ `BUG_MODE=0`)

| Test Case | กติกาที่สงสัย | ค่าขอบที่ผิด (ผลที่คาด → ผลจริง) | หลักฐาน |
| --- | --- | --- | --- |
| TBD (run) | | | `test/evidence/bughunt/` |

## 3. สรุป

**จับได้ `TBD (run)` ข้อจาก 3** · Test Case ที่จับได้: `TBD (run)`

## 4. เทียบกับ BUGS-SECRET.md (เปิดหลังเขียนส่วน 1–3)

| บั๊กลับ | จับได้ไหม | Test Case ที่จับ | ถ้าจับไม่ได้: สาเหตุ · Test Case ที่ควรเพิ่ม |
| --- | --- | --- | --- |
| BUG-G3 | TBD (run) | TBD (run) | TBD (run) |
| BUG-G4 | TBD (run) | TBD (run) | TBD (run) |
| BUG-G6 | TBD (run) | TBD (run) | TBD (run) |
