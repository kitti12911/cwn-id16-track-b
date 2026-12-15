# PLAN · StormEye (ข้อ 6 · แทร็ก B)

**โจทย์ของทีม:** สร้าง `hw/app/` ของ StormEye ครบตาม [DESIGN.md](../docs/DESIGN.md): เว็บ Next.js + PostgreSQL Outbox + Dispatcher (พอร์ต 3430) · โหมดจำลอง `nginx` + `mock-ai-0/1` · ชุด AI บนเครื่องเช่า (LoRA Qwen3-VL-2B · vLLM `8001` / `8002` · NGINX · eval · loadgen · failover) · Live Training Dashboard · ชุดทดสอบ Playwright  
**ป้ายเครื่อง:** `hw-16b-r4hadj` · **วางแผนเมื่อ:** 2026-12-15 17:00 (`dagplan.py plan`, โควตาจริงจาก `team.py quota`) · **MAX_AGENTS:** 4 · **บัญชี:** `yolo1` · `yolo2` · `cyolo1` (Claude 2 บัญชี + Codex 1 บัญชี)

## 1. โควตาของแต่ละบัญชี

| บัญชี | CLI | ใช้ไป 5 ชม. | ใช้ไปสัปดาห์ | สัปดาห์รีเซ็ตในอีก (ชม.) | slot | ที่มา |
| --- | --- | --- | --- | --- | --- | --- |
| `yolo1` | Claude | 36% | 8% | 152.0 | 4 | `team.py quota` (real) |
| `yolo2` | Claude | 36% | 8% | 152.0 | 4 | `team.py quota` (real) |
| `cyolo1` | Codex | 0% | 0% | 167.7 | 3 | `cyolo.py quota` (real) |

## 2. DAG

![DAG](dag.png)

**สายวิกฤต:** B01 → B02 → B05 → B12 · 9.6M tok

## 3. บล็อก (12 บล็อก · 4 สกิล · `review` 2 บล็อก) · ตรงกับ [blocks.json](blocks.json)

| บล็อก | สกิล | ชื่อ | ขนาด · M tok | depends_on | บัญชี (บทบาท) | เริ่ม–จบ (นาที) |
| --- | --- | --- | --- | --- | --- | --- |
| B01 | `cyolo` | Skeleton: copy shared base, set problem env | S · 0.6 | – | cyolo1 (do) | 0.0–7.5 |
| B02 | `review` | Adapter 06 rules audit + unit tests | L · 3 | B01 | yolo2 (do), cyolo1 (check) | 15.0–16.7 |
| B03 | `yolo` | BUG_MODE=1: exactly the 3 secret bugs | M · 1.5 | B01 | yolo1 (do) | 7.5–14.4 |
| B04 | `cyolo` | Test fixtures for every TEST-DATA file | M · 1.5 | B01 | cyolo1 (do) | 7.5–26.2 |
| B05 | `yolo` | Playwright e2e: minimum TCs (TEST-PLAN 4.1) | L · 3 | B02, B04 | yolo1 (do) | 26.2–40.0 |
| B06 | `yolo` | Playwright e2e: rule TCs (TEST-PLAN 4.2) | L · 3 | B03, B04 | yolo2 (do) | 35.2–49.0 |
| B07 | `debate` | Decide training settings for the 60-min window | S · 0.6 | B01 | yolo1 (claude), cyolo1 (codex), yolo2 (judge) | 26.2–35.2 |
| B08 | `yolo` | Box runbook script (recorder first, all phases) | M · 1.5 | B07 | yolo1 (do) | 35.2–42.1 |
| B09 | `cyolo` | Serving + load config check for this problem | M · 1.5 | B01 | cyolo1 (do) | 7.5–26.2 |
| B10 | `cyolo` | App README: fresh clone runs with 3 commands | S · 0.6 | B01 | cyolo1 (do) | 7.5–15.0 |
| B11 | `review` | Security + evidence rules review | M · 1.5 | B08, B09 | yolo1 (do), cyolo1 (check) | 42.1–42.9 |
| B12 | `yolo` | Integrate + test: compose up, all suites green | L · 3 | B02, B03, B04, B05, B06, B07, B08, B09, B10, B11 | yolo2 (do) | 49.0–62.8 |

สกิลที่ใช้: `cyolo` (Codex) · `yolo` (Claude) · `review` (Claude ทำ + Codex ตรวจไขว้ต่างค่าย) · `debate` (Claude vs Codex + ผู้ตัดสิน) · และ `dag-planner` + `agent-team` เป็นตัววางแผนและรันทีม

## 4. Gantt แผน

![Gantt แผน](gantt-plan.png)

เวลารวมตามแผน ≈ **62.8 นาที** · agent พร้อมกันสูงสุด 4

## 5. รอบแจกงาน

| นาทีที่ | บล็อกที่เริ่ม |
| --- | --- |
| 0.0 | B01 |
| 7.5 | B03 · B04 · B09 · B10 |
| 15.0 | B02 |
| 26.2 | B05 · B07 |
| 35.2 | B06 · B08 |
| 42.1 | B11 |
| 49.0 | B12 |

---

## 6. บล็อกที่เสี่ยงที่สุดพร้อมเหตุผล

**บล็อก:** `B02` · Adapter ข้อ 6 rules audit + unit tests (`review`)

1. **อยู่บนสายวิกฤต** B01 → B02 → B05 → B12 · ช้าเท่าไรงานทั้งหมดช้าเท่านั้น และ B05 · B12 รอบล็อกนี้
2. **จำนวนรอบไม่แน่นอน:** เป็นบล็อก `review` ผู้ตรวจ Codex ต้องตอบ APPROVED ถ้าไม่ผ่านต้องแก้อีกรอบ (สูงสุด `max_rounds`) เวลาจริงจึงอาจเป็นหลายเท่าของแผน
3. **คะแนนผูกมากที่สุด:** กติกา R1–R4 · G7–G9 · ค่าขอบทุกจุดใน TEST-DATA และผลของ Test Case เกือบทุกข้อ ขึ้นกับ adapter นี้ ถ้าผิดที่ค่าขอบ Playwright ทุกชุดจะผิดตาม
4. **ต้องตรงกัน 2 ภาษา:** กติกาเดียวกันอยู่ทั้ง TypeScript (เว็บ) และ Python (ฝั่ง GPU) ต้องให้ผลเหมือนกัน

**มาตรการ:** ใช้สกิล `review` (ผู้ทำ Claude · ผู้ตรวจ Codex ต่างค่าย) · เกณฑ์ `done` บังคับ unit test ทุกแถวค่าขอบ ทั้ง vitest และ pytest ต้องผ่าน · ตัดสินกรณีที่โจทย์ไม่ได้ระบุไว้ล่วงหน้า

## 7. What-if: บัญชีหนึ่งโควตาหมด (Codex `cyolo1`)

วิธี: รัน `dagplan.py plan` ซ้ำบน `blocks.json` เดิม โดยตั้ง headroom `--accounts yolo1:64,yolo2:64,cyolo1:0` (Codex เหลือ 0%) แล้วเทียบกับแผนหลัก · ไฟล์ผล [PLAN.whatif-codex-empty.md](PLAN.whatif-codex-empty.md)

| สถานการณ์ | บล็อกที่แจกได้ | บล็อกที่ค้าง | agent พร้อมกันสูงสุด | เวลารวม (นาที) | ผลกระทบหลัก |
| --- | --- | --- | --- | --- | --- |
| แผนหลัก | 12 | 0 | 4 | 62.8 | — |
| What-if: Codex `cyolo1` โควตาหมด | 0 | 12 | 0 | ไม่จบ | B01 เป็นบล็อก `cyolo` ไม่มีบัญชีอื่นรับ → ทุกบล็อกที่ตามมาค้างทั้งหมด |

**ผลที่ได้:** แผนนี้พึ่ง Codex ตั้งแต่บล็อกแรก ถ้า `cyolo1` หมดก่อนเริ่ม ทีมเริ่มงานไม่ได้เลย · บล็อก `review` (B02 · B11) และ `debate` (B07) ก็ต้องใช้ Codex เป็นผู้ตรวจ/ผู้ตอบต่างค่าย

**แผนรับมือ:** เปลี่ยนสกิลของ B01 · B04 · B09 · B10 จาก `cyolo` เป็น `yolo` (งานเดียวกัน Claude ทำได้) · ผู้ตรวจของ `review` ใช้บัญชี CLI ค่ายอื่นที่ยังเหลือเพื่อคงการตรวจไขว้ต่างค่าย ถ้าไม่มีเลย ให้ตรวจโดย Claude อีกบัญชีและบันทึกว่าไม่ใช่ต่างค่าย · `debate` ให้ Claude 2 บัญชีตอบ · Claude 2 บัญชีใช้ pool เดียวกัน เวลารวมจะเพิ่มเพราะ slot ลดลง

**ข้อเท็จจริงที่ทำให้ What-if นี้เกิดได้จริง:** สิทธิ์ใช้บัญชี Codex ของเราสิ้นสุดวันที่ 16 ธ.ค. 2569 ก่อนกำหนดส่ง 20 ธ.ค. จึงรันบล็อก `cyolo` · `review` · `debate` และการตรวจไขว้ D3 ให้เสร็จในวันที่ 15 ธ.ค.
