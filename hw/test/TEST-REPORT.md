# Test Report · StormEye (ข้อ 6)

**รอบที่รัน:** 2026-12-15 15:24 UTC · 10.3 นาที · Playwright 46 ข้อ (โหมดจำลอง) · **commit:** `63da701` · **โหมด:** `AI_MODE=mock` · `PROBLEM=06` · `BUG_MODE=0` (TC-GPU-1
รันในโหมด GPU ระยะ C1)
**คำสั่ง:** `cd hw/test/e2e && npx playwright test --reporter=list,json` · ผลดิบ `test/evidence/results.json`  
**แผน:** [TEST-PLAN.md](TEST-PLAN.md) · GIF ทุกข้อใน `hw/evidence/gif/` (10 fps · กว้าง 960 px · ≤ 3 MB · ≤ 20 วินาที)

## 1. สรุป

| เรื่อง | ค่า |
| --- | --- |
| Test Case ทั้งหมด | 47 |
| ผ่าน | 47 (46 โหมดจำลอง + TC-GPU-1 โหมด GPU) |
| ไม่ผ่าน | 0 (เว็บผิด 0 · แผนผิด 0 · สคริปต์ผิด 0) · รอ 0 |
| Test Case ขั้นต่ำของโจทย์ (EC-1) | 19 / 19 |
| ขนาด GIF รวม (EC-6) | TC 47 ไฟล์ 37.4 MB · รวม `gpu-*.gif` 45.8 MB (เพดาน 90 MB · ทุกไฟล์ < 3 MB) |

สาเหตุของข้อที่ไม่ผ่าน: **เว็บผิด** = เว็บทำต่างจาก Requirement · **แผนผิด** = ผลที่คาดใน Test Plan ผิด · **สคริปต์ผิด**
= สคริปต์ Playwright ผิดหรือไม่เสถียร

## 2. ผลรายข้อ

| รหัส | ทดสอบ | ผลที่คาด | ผลจริง | ผ่าน/ไม่ผ่าน | สาเหตุ (ถ้าไม่ผ่าน) | GIF |
| --- | --- | --- | --- | --- | --- | --- |
| TC-R1-1 | `p_pct` = 39 (ต่ำกว่าเส้น 40) | `WARN` (จาก R2) | ตรงตามที่คาด | ผ่าน | — | [TC-R1-1.gif](../evidence/gif/TC-R1-1.gif) |
| TC-R1-2 | `p_pct` = 40 | `WARN` | ตรงตามที่คาด | ผ่าน | — | [TC-R1-2.gif](../evidence/gif/TC-R1-2.gif) |
| TC-R1-3 | `p_pct` = 41 | `WARN` | ตรงตามที่คาด | ผ่าน | — | [TC-R1-3.gif](../evidence/gif/TC-R1-3.gif) |
| TC-R1-4 | `p_pct` = 69 (ต่ำกว่าเส้น 70) | `WARN` | ตรงตามที่คาด | ผ่าน | — | [TC-R1-4.gif](../evidence/gif/TC-R1-4.gif) |
| TC-R1-5 | `p_pct` = 70 | `ALERT` | ตรงตามที่คาด | ผ่าน | — | [TC-R1-5.gif](../evidence/gif/TC-R1-5.gif) |
| TC-R1-6 | `p_pct` = 71 | `ALERT` | ตรงตามที่คาด | ผ่าน | — | [TC-R1-6.gif](../evidence/gif/TC-R1-6.gif) |
| TC-R2-1 | `p_pct` = 34 | `OK` | ตรงตามที่คาด | ผ่าน | — | [TC-R2-1.gif](../evidence/gif/TC-R2-1.gif) |
| TC-R2-2 | `p_pct` = 35 | `WARN` | ตรงตามที่คาด | ผ่าน | — | [TC-R2-2.gif](../evidence/gif/TC-R2-2.gif) |
| TC-R2-3 | `p_pct` = 36 | `WARN` | ตรงตามที่คาด | ผ่าน | — | [TC-R2-3.gif](../evidence/gif/TC-R2-3.gif) |
| TC-R3-1 | เมฆ 59 แถวจาก 100 | `OK` | ตรงตามที่คาด | ผ่าน | — | [TC-R3-1.gif](../evidence/gif/TC-R3-1.gif) |
| TC-R3-2 | เมฆ 60 แถว (W × 100 = 60 × P) | `OK` | ตรงตามที่คาด | ผ่าน | — | [TC-R3-2.gif](../evidence/gif/TC-R3-2.gif) |
| TC-R3-3 | เมฆ 61 แถว | `INVALID` | ตรงตามที่คาด | ผ่าน | — | [TC-R3-3.gif](../evidence/gif/TC-R3-3.gif) |
| TC-R4-1 | ด้านสั้น 99 | `INVALID` | ตรงตามที่คาด | ผ่าน | — | [TC-R4-1.gif](../evidence/gif/TC-R4-1.gif) |
| TC-R4-2 | ด้านสั้น 100 | `OK` | ตรงตามที่คาด | ผ่าน | — | [TC-R4-2.gif](../evidence/gif/TC-R4-2.gif) |
| TC-R4-3 | ด้านสั้น 101 | `OK` | ตรงตามที่คาด | ผ่าน | — | [TC-R4-3.gif](../evidence/gif/TC-R4-3.gif) |
| TC-PRI-1 | `p90` (ALERT) + เมฆ 61 แถว | `INVALID` (G7) | ตรงตามที่คาด | ผ่าน | — | [TC-PRI-1.gif](../evidence/gif/TC-PRI-1.gif) |
| TC-PRI-2 | `p90` (ALERT) + 99 × 128 | `INVALID` (G7) | ตรงตามที่คาด | ผ่าน | — | [TC-PRI-2.gif](../evidence/gif/TC-PRI-2.gif) |
| TC-SUM-1 | หน้าสรุปชุดงาน | `batch-summary`: `OK` 1 · `WARN` 1 · `ALERT` 2 · สรุป `สรุปจำลอง p90` → `p72` → `p45` ตามลำดับ | ตรงตามที่คาด | ผ่าน | — | [TC-SUM-1.gif](../evidence/gif/TC-SUM-1.gif) |
| TC-MOCK-1 | ชื่อไฟล์ไม่ตรงรูปแบบ | `OK` (ค่าตั้งต้น `p10`) | ตรงตามที่คาด | ผ่าน | — | [TC-MOCK-1.gif](../evidence/gif/TC-MOCK-1.gif) |
| TC-SYS-1 | เปิดระบบ · health · build-stamp | 200 `{"status":"ok"}` ≤ 600 วินาที · ทุกหน้ามี `build-stamp` ที่มี `hw-16b-r4hadj` · `mock` · commit · เวลา UTC | ตรงตามที่คาด | ผ่าน | — | [TC-SYS-1.gif](../evidence/gif/TC-SYS-1.gif) |
| TC-AUTH-1 | ล็อกอิน 4 บัญชี · รหัสผิด | เข้าได้ 4 บัญชี · รหัสผิดแสดง `login-error` ไม่มีเซสชัน | ตรงตามที่คาด | ผ่าน | — | [TC-AUTH-1.gif](../evidence/gif/TC-AUTH-1.gif) |
| TC-UI-1 | หน้าเดียว ≥ 300 แถว · วันที่รายงาน | 300 `result-row` ในหน้าเดียว แถวบนสุดเป็นชุดล่าสุด · `report-date` = วันนี้ Asia/Bangkok | ตรงตามที่คาด | ผ่าน | — | [TC-UI-1.gif](../evidence/gif/TC-UI-1.gif) |
| TC-G1-1 | ชุด 30 รับ | รับ 30 แถว สถานะสุดท้ายครบ ≤ 60 วินาที | ตรงตามที่คาด | ผ่าน | — | [TC-G1-1.gif](../evidence/gif/TC-G1-1.gif) |
| TC-G1-2 | ชุด 31 และ 0 ปฏิเสธ | ทั้ง 2 กรณี `submit-error` · แถวเพิ่ม 0 | ตรงตามที่คาด | ผ่าน | — | [TC-G1-2.gif](../evidence/gif/TC-G1-2.gif) |
| TC-G2-1 | ภาพ 5 MB พอดีรับ | รับ · ได้ `OK` | ตรงตามที่คาด | ผ่าน | — | [TC-G2-1.gif](../evidence/gif/TC-G2-1.gif) |
| TC-G2-2 | เกิน 1 ไบต์ · ผิดชนิด ปฏิเสธทั้งชุด | ปฏิเสธทั้งชุดทั้ง 2 กรณี · แถวเพิ่ม 0 | ตรงตามที่คาด | ผ่าน | — | [TC-G2-2.gif](../evidence/gif/TC-G2-2.gif) |
| TC-G3-1 | ชุดด่วน 5 รับ | รับ · ทุกแถว `data-urgent="true"` | ตรงตามที่คาด | ผ่าน | — | [TC-G3-1.gif](../evidence/gif/TC-G3-1.gif) |
| TC-G3-2 | ชุดด่วน 6 ปฏิเสธ | `submit-error` · แถวเพิ่ม 0 | ตรงตามที่คาด | ผ่าน | — | [TC-G3-2.gif](../evidence/gif/TC-G3-2.gif) |
| TC-G4-1 | ด่วน 4 : ปกติ 1 | `data-seq` 1–20 ครบ · ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ · ด่วนทุกตัวก่อนปกติตัวที่ 3 · ลำดับตาม TEST-DATA | ตรงตามที่คาด | ผ่าน | — | [TC-G4-1.gif](../evidence/gif/TC-G4-1.gif) |
| TC-G4-2 | ไม่มีปกติรอ → ด่วนติดกันได้ | `data-seq` 1–10 เป็นด่วนทั้งหมด | ตรงตามที่คาด | ผ่าน | — | [TC-G4-2.gif](../evidence/gif/TC-G4-2.gif) |
| TC-G5-1 | ล้มเหลว 2 ครั้งแล้วสำเร็จ | `fail2` → `OK` `data-attempts` 3 · `ok` → `data-attempts` 1 | ตรงตามที่คาด | ผ่าน | — | [TC-G5-1.gif](../evidence/gif/TC-G5-1.gif) |
| TC-G5-2 | ล้มเหลว 3 ครั้ง → `ERROR` | `poison` → `ERROR` `data-attempts` 3 · อีก 2 ภาพได้ผลครบ · ส่งซ้ำได้เป็นรายการใหม่ | ตรงตามที่คาด | ผ่าน | — | [TC-G5-2.gif](../evidence/gif/TC-G5-2.gif) |
| TC-G6-1 | เพดาน 200 · 201 → 429 | 199 และ 200 รับ · 201 → HTTP 429 `Retry-After: 60` · `submit-error` · แถวเพิ่ม 0 · `telemetry-pending` = 200 | ตรงตามที่คาด | ผ่าน | — | [TC-G6-1.gif](../evidence/gif/TC-G6-1.gif) |
| TC-G6-2 | คิวเต็มแต่ด่วนยังรับ · ช่วง `Retry-After` | ด่วนรับ 5 แถว · ชุด 9 ได้ 429 `Retry-After: 120` | ตรงตามที่คาด | ผ่าน | — | [TC-G6-2.gif](../evidence/gif/TC-G6-2.gif) |
| TC-G8-1 | เหตุผล 9 · 10 · 11 ตัวอักษร | 9 → `override-error` ยัง `WARN` · 10 · 11 → `OK` · `data-original-status` = `WARN` | ตรงตามที่คาด | ผ่าน | — | [TC-G8-1.gif](../evidence/gif/TC-G8-1.gif) |
| TC-G8-2 | ผู้ส่งงานแก้ผลไม่ได้ | ไม่มี `override-open` · API 403 | ตรงตามที่คาด | ผ่าน | — | [TC-G8-2.gif](../evidence/gif/TC-G8-2.gif) |
| TC-G9-1 | อัตราปกติ · ไม่นับ `INVALID`/`ERROR` · `NA` · ตามการแก้ผล | U1 `total` 7 · 40.0 `red` → 60.0 `none` หลังแก้ · U2 `NA` `none` | ตรงตามที่คาด | ผ่าน | — | [TC-G9-1.gif](../evidence/gif/TC-G9-1.gif) |
| TC-G9-2 | ปัดครึ่งขึ้นที่จุดกึ่งกลาง | 197 / 400 = 49.25% → `data-ok-rate` **49.3** (ไม่ใช่ 49.2 แบบปัดคู่) · `red` | ตรงตามที่คาด | ผ่าน | — | [TC-G9-2.gif](../evidence/gif/TC-G9-2.gif) |
| TC-G10-1 | ต่ำกว่าเกณฑ์ 0.1 | `data-ok-rate` 49.9 · `data-alert="red"` | ตรงตามที่คาด | ผ่าน | — | [TC-G10-1.gif](../evidence/gif/TC-G10-1.gif) |
| TC-G10-2 | เท่ากับเกณฑ์ | 50.0 · `none` | ตรงตามที่คาด | ผ่าน | — | [TC-G10-2.gif](../evidence/gif/TC-G10-2.gif) |
| TC-G10-3 | สูงกว่าเกณฑ์ 0.1 | 50.1 · `none` | ตรงตามที่คาด | ผ่าน | — | [TC-G10-3.gif](../evidence/gif/TC-G10-3.gif) |
| TC-G11-1 | CSV | หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · ค่าตรงกับ `report-row` ทุกช่อง | ตรงตามที่คาด | ผ่าน | — | [TC-G11-1.gif](../evidence/gif/TC-G11-1.gif) |
| TC-G12-1 | สิทธิ์ 3 บทบาท | `staff2` ไม่เห็นแถวและหน้าชุดงานของ `U1` · `staff1` เปิด `/telemetry` ไม่ได้ · `admin1` ส่งงาน แก้ผล `/report` ไม่ได้ · `reviewer1` เห็น 2 หน่วย | ตรงตามที่คาด | ผ่าน | — | [TC-G12-1.gif](../evidence/gif/TC-G12-1.gif) |
| TC-LB-1 | กระจายงาน 2 upstream | `upstream-row` 2 แถว `data-count` > 0 · `logs/nginx_access.log` มี 2 upstream และช่องสุดท้าย = `STUDENT_TAG` | ตรงตามที่คาด | ผ่าน | — | [TC-LB-1.gif](../evidence/gif/TC-LB-1.gif) |
| TC-FO-1 | Failover โหมดจำลอง | 20 รายการสถานะสุดท้ายไม่มี `ERROR` · `mock-ai-1` เป็น `down` | ตรงตามที่คาด | ผ่าน | — | [TC-FO-1.gif](../evidence/gif/TC-FO-1.gif) |
| TC-BUG-1 | `BUG_MODE=1` ถูกจับได้ | ไม่ผ่าน ≥ 3 กติกาในกลุ่ม R1–R4 · G3–G6 | ตรงตามที่คาด | ผ่าน | — | [TC-BUG-1.gif](../evidence/gif/TC-BUG-1.gif) |
| TC-GPU-1 | เว็บ → NGINX → 2 GPU (ระยะ C1) | สถานะครบ 10 · `data-request-id` ทั้ง 10 พบใน `results/serving/nginx_access.log` · upstream มีทั้ง `127.0.0.1:8001` และ `127.0.0.1:8002` · `build-stamp` แสดง `gpu` และ instance id | สถานะครบ 10 / 10 · `request_id` พบใน `nginx_access.log` 10 / 10 · ทั้ง 2 กลุ่ม GPU · `build-stamp` `gpu` · `vast 66063203` (รัน 2026-12-15 18:42 UTC) | ผ่าน | — | [TC-GPU-1.gif](../evidence/gif/TC-GPU-1.gif) |

## 3. ข้อที่ไม่ผ่านและการแก้

| รหัส | สาเหตุ | รายละเอียด | การแก้ · commit | ผลรันซ้ำ |
| --- | --- | --- | --- | --- |
| — | ผ่านทุกข้อ | ทุก Test Case ที่รันในโหมดจำลองผ่านในรอบแรก ไม่มีข้อที่ต้องจัดเป็น เว็บผิด / แผนผิด / สคริปต์ผิด · TC-GPU-1 รันในระยะ C1 บนเครื่องจริง 2026-12-15 18:42 UTC ผ่านรอบแรก ([E2E.md](../results/deploy/E2E.md) · GIF เดียวกับ `gpu-e2e.gif`) | — | — |
