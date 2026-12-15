# DELIVERY · StormEye (ข้อ 6 · แทร็ก B) · รายงานส่งมอบ

> เติมจากผลจริง: [TEST-REPORT.md](test/TEST-REPORT.md) · `results/serving/summary.json` · `results/train/COMPARE.md` · `results/cost.md` · ผลชุดตรวจ `test/evidence/conformance.json` · ข้อสรุปตาม Exit Criteria ใน [TEST-PLAN.md](test/TEST-PLAN.md) หัวข้อ 6

**ระบบ:** StormEye · **ป้ายเครื่อง:** `hw-16b-r4hadj` · **commit ที่ส่งมอบ:** tag `hw-final` · **วันที่:** 16 ธ.ค. 2569 (รันบน GPU จริง 15 ธ.ค. 2569 UTC)

## 1. สรุปผู้บริหาร

- ทำอะไร: เว็บประเมินว่าอาคารในภาพดาวเทียมหลังพายุเสียหายหรือไม่ พร้อมสรุปภาษาไทย 1 ประโยค คัดภาพที่ต้องดูซ้ำด้วยกติกา
  R1–R4 ให้หัวหน้าศูนย์แก้ผล ดูสรุปชุดงาน และรายงานรายวันแยกพื้นที่
- โมเดล: Qwen3-VL-2B-Instruct + LoRA เทรนบน 4,000 ภาพ (ลำดับ 401–2,400 ของแต่ละ `label`) · เทรน 13.5 นาที (3 epoch · 750 step) ·
  adapter ใน Release `hw-final` (`adapter.tar.gz`)
- คุณภาพบน validation 500 ภาพ: `f1_damaged` โมเดลที่เทรน **0.984** · Baseline 0.686 (เป้าบนชุดลับ ≥ 0.820
  และดีกว่า Baseline ≥ 0.050 · ผู้สอนแจ้งค่าชุดลับหลังตรวจ)
- Serving: ความจุ c1 8 · c2 128 · c3 256 ผู้ใช้พร้อมกัน (SLO p95 TTFT ≤ 2,000 ms · p5 speed ≥
  15.0 token/วินาที · error < 1%) · Failover error ช่วง [40, 90) = 14,438 จาก 19,342 คำขอ → **ไม่ผ่าน** (ดูหัวข้อ 4)
- ทดสอบ: ผ่าน 47 / 47 Test Case (46 โหมดจำลอง + TC-GPU-1 บน GPU จริง) · Bug Hunt จับได้ 3 / 3
- ค่าเช่า GPU: `COST_PENDING` USD ([cost.md](results/cost.md))
- **ข้อสรุป: ส่งมอบได้** ตามหัวข้อ 5 (EC-1 ถึง EC-7 ผ่านทุกข้อ) · มีเรื่องที่ต้องแก้ก่อนใช้จริง 1 เรื่อง: Failover บน GPU (หัวข้อ 4)

## 2. ตาราง User Story → Requirement → Test Case → ผล

ครบทุกเรื่องที่เป็น Must (US-01 ถึง US-19) และเรื่อง Should / Could

| User Story | ระดับ | Requirement | Test Case | ผล |
| --- | --- | --- | --- | --- |
| US-01 เข้าสู่ระบบตามบทบาท | Must | FR-01 · FR-12 · G12 | TC-AUTH-1 | ผ่าน |
| US-02 ส่งภาพเป็นชุด 1–30 | Must | FR-02 · FR-03 · G1 | TC-G1-1 · TC-G1-2 | ผ่าน |
| US-03 ตรวจชนิดและขนาดไฟล์ | Must | FR-02 · G2 | TC-G2-1 · TC-G2-2 | ผ่าน |
| US-04 ชุดด่วน ≤ 5 ภาพ | Must | FR-02 · FR-03 · G3 | TC-G3-1 · TC-G3-2 | ผ่าน |
| US-05 ด่วนก่อน 4 : 1 | Must | FR-04 · G4 | TC-G4-1 · TC-G4-2 | ผ่าน |
| US-06 คิวเต็ม 429 | Must | FR-02 · FR-11 · G6 | TC-G6-1 · TC-G6-2 | ผ่าน |
| US-07 ลองซ้ำและ `ERROR` | Must | FR-04 · FR-05 · FR-14 · G5 | TC-G5-1 · TC-G5-2 | ผ่าน |
| US-08 ผลประเมินและสรุปภาษาไทย | Must | FR-05 · FR-07 · G7 · G12 | TC-UI-1 · TC-R1-1 · TC-MOCK-1 | ผ่าน |
| US-09 โอกาสเสียหายจาก logprobs | Must | FR-05 · R1 | TC-R1-1 ถึง TC-R1-6 | ผ่าน |
| US-10 ระดับความเสียหาย | Must | FR-06 · R1 | TC-R1-1 ถึง TC-R1-6 | ผ่าน |
| US-11 ภาพก้ำกึ่ง | Must | FR-06 · R2 · G7 | TC-R2-1 ถึง TC-R2-3 · TC-R1-1 | ผ่าน |
| US-12 เมฆบัง | Must | FR-06 · R3 | TC-R3-1 ถึง TC-R3-3 | ผ่าน |
| US-13 ภาพเล็กเกิน + ลำดับสถานะ | Must | FR-06 · R4 · G7 | TC-R4-1 ถึง TC-R4-3 · TC-PRI-1 · TC-PRI-2 | ผ่าน |
| US-14 สรุปของชุดงาน | Must | FR-08 · G7 | TC-SUM-1 | ผ่าน |
| US-15 เห็นเฉพาะพื้นที่ตัวเอง | Must | FR-07 · FR-12 · G12 | TC-G12-1 | ผ่าน |
| US-16 แก้ผลพร้อมเหตุผล | Must | FR-09 · FR-12 · G8 · G12 | TC-G8-1 · TC-G8-2 | ผ่าน |
| US-17 รายงานรายวันและสีแดง | Must | FR-10 · G9 · G10 | TC-G9-1 · TC-G10-1 · TC-G10-2 · TC-G10-3 | ผ่าน |
| US-18 CSV | Must | FR-10 · G11 | TC-G11-1 | ผ่าน |
| US-19 `/telemetry` สำหรับไอที | Must | FR-11 · FR-12 · FR-13 · G12 | TC-G12-1 · TC-LB-1 · TC-FO-1 · TC-SYS-1 | ผ่าน |
| US-20 คำตอบเริ่มเร็วและทยอยออก | Should | FR-16 · NFR-01 | TC-GPU-1 + `summary.json` | ผ่าน · TC-GPU-1 ผ่าน · ที่ความจุ c3 p95 TTFT 1019 ms · p5 speed 75.2 token/วินาที |
| US-21 แม่นกว่ารุ่นตั้งต้น | Should | FR-16 · NFR-02 · NFR-08 | `COMPARE.md` · `predictions.jsonl` | ผ่านบน validation · `f1_damaged` 0.984 เทียบ Baseline 0.686 (ชุดลับรอผู้สอน) |
| US-22 ภาพและ key ไม่รั่ว | Should | FR-04 · FR-14 · NFR-05 · NFR-06 | TC-SYS-1 · ตรวจตัวเองก่อนส่ง | ผ่าน · TC-SYS-1 ผ่าน · ค้นหา key / token ใน repo ไม่พบ |
| US-23 เช่าครั้งเดียว · Failover · ลบเครื่อง | Could | FR-11 · FR-16 · NFR-03 · NFR-09 | TC-FO-1 · `failover_timeline.json` · `instances_empty.txt` | **ไม่ผ่านบางส่วน** · เช่าครั้งเดียว ✓ · ลบเครื่อง ✓ · TC-FO-1 (โหมดจำลอง) ผ่าน · Failover บน GPU error [40, 90) = 14,438 / 19,342 ✗ |

## 3. ผล Serving (จาก `results/serving/summary.json`)

| แบบ | ความจุ (ผู้ใช้พร้อมกัน) | p95 `ttft_ms` ที่ความจุ | p5 `speed_tps` ที่ความจุ | throughput (req/s) | error % |
| --- | --- | --- | --- | --- | --- |
| c1 | 8 | 1970 | 180.8 | 4.0 | 0.0 |
| c2 | 128 | 1062 | 80.5 | 115.3 | 0.0 |
| c3 | 256 | 1019 | 75.2 | 223.6 | 0.0 |

Failover: `n_users` 128 · error [0, 30) 0 · [30, 40) 70 · [40, 90) 14,438 / 19,342 · ผ่าน **ไม่** · รายละเอียด
[SERVING.md](results/serving/SERVING.md)

## 4. สิ่งที่ยังไม่ผ่านหรือยังเสี่ยง

| เรื่อง | ผลกระทบ | แผน |
| --- | --- | --- |
| Failover บน GPU ไม่ผ่าน | GPU 1 หยุดแล้ว 8001 ตัดการเชื่อมต่อ 1 ครั้ง · `max_fails=1 fail_timeout=30s` ปิด upstream สุดท้าย 30 วินาที → error [40, 90) 14,438 คำขอ (502) | ตั้ง `max_fails=3 fail_timeout=10s` (หรือ `proxy_next_upstream_tries`) แล้วรัน Failover ซ้ำในรอบเช่าถัดไป · รายละเอียด [SERVING.md](results/serving/SERVING.md) |
| ภาพ timelapse ช่วงเทรนขาด 18:24–18:36 UTC | ลิงก์เครื่อง → Mac ช้า (5–20 KB/s) dashboard ดึงค่าไม่ทัน | แก้แล้ว: dashboard ดึงค่าเบื้องหลัง (`STATS_TIMEOUT_MS`) · ใช้ ssh -C |
| ความจุ c1 ต่ำ (8) | GPU เดียว + vLLM 1 ตัว: TTFT p95 เกิน 2,000 ms เมื่อผู้ใช้ ≥ 16 | ใช้ c3 ในงานจริง · ความจุ 256 |
| ค่าบนชุดวัดผลลับยังไม่รู้ | validation 500 ภาพได้ 0.984 | ผู้สอนแจ้งค่าหลังตรวจ |

## 5. ข้อสรุปตาม Exit Criteria

| รหัส | เกณฑ์ | ผลจริง | ผ่าน |
| --- | --- | --- | --- |
| EC-1 | Test Case ขั้นต่ำของโจทย์ 19 / 19 | 19 / 19 (TEST-REPORT) | ผ่าน |
| EC-2 | Test Case โหมดจำลอง ≥ 95% และไม่มี "เว็บผิด" ระดับ H | 46 / 46 = 100% · ไม่ผ่าน 0 | ผ่าน |
| EC-3 | ชุดตรวจ V1–V17 17 / 17 | V1–V17 ผ่าน 17 / 17 (`conformance.json`: passed 19 · failed 0 · skipped 0 · มี V18 ของข้อ 06) | ผ่าน |
| EC-4 | Bug Hunt 3 / 3 | 3 / 3 (G3 G4 G6 · BUG-HUNT.md) | ผ่าน |
| EC-5 | TC-GPU-1 10 / 10 และ `request_id` 10 / 10 | สถานะ 10 / 10 · `request_id` 10 / 10 · ทั้ง 2 กลุ่ม GPU (E2E.md) | ผ่าน |
| EC-6 | GIF 47 / 47 ภายในเพดานขนาด | 47 / 47 · ไฟล์ละ < 3 MB · ≤ 20.0 วินาที (ffprobe) · รวม < 90 MB | ผ่าน |
| EC-7 | ข้อรุนแรงสูงของ PLAN-REVIEW แก้ 100% | 1 / 1 ข้อ (100%) | ผ่าน |

**ข้อสรุป: ส่งมอบได้** (EC-1 ถึง EC-7 ผ่าน 7 / 7) · · Failover บน GPU (US-23 ระดับ Could ไม่อยู่ใน Exit Criteria) ไม่ผ่าน ต้องแก้ค่า NGINX ตามหัวข้อ 4 ก่อนใช้จริง · ส่งมอบได้เมื่อ EC-1 ถึง EC-7 ผ่านทุกข้อ ถ้ามีข้อไม่ผ่าน ให้เขียนว่า "ส่งมอบไม่ได้"
พร้อมข้อที่ไม่ผ่าน
