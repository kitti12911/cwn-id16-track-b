# BUGS-SECRET · `BUG_MODE=1` · StormEye (ข้อ 6)

> **เอกสารลับของระยะ D5 (Bug Hunt) และ V17** · ผู้รันชุดทดสอบในระยะ D5 ต้องรันและสรุปผลใน
> [BUG-HUNT.md](../test/BUG-HUNT.md) ก่อนเปิดไฟล์นี้ · หน้าเว็บ ล็อก และข้อความตอบกลับของ API ไม่มีคำใบ้ของบั๊ก

**กติกาที่เลือก:** 3 ข้อจากกลุ่มที่โจทย์อนุญาต (R1–R4 และ G3–G6) ทุกข้อผิด **ที่ค่าขอบพอดี** ค่าอื่นยังถูก
จึงไม่ทำให้ระบบพังในงานปกติ (V1 ยังผ่าน)
**ตำแหน่ง:** `hw/app/web/lib/rules/bugs.ts` เป็นที่เดียวที่ค่าเปลี่ยน · ผู้เรียกส่ง `bug = (BUG_MODE === '1')` เข้ามาเอง
· `BUG_MODE=0` (ค่าใน `.env.example`) ทุกกติกาถูกตามโจทย์

## ตาราง 3 บั๊ก

| # | กติกา | ฟังก์ชันใน `bugs.ts` | ปกติ (`BUG_MODE=0`) | ผิด (`BUG_MODE=1`) | ค่าขอบที่ผิด · ตัวอย่าง | ค่าข้างเคียงที่ยังถูก | Test Case ที่ควรจับได้ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| BUG-G3 | **G3** ขนาดชุดด่วน | `urgentBatchMax` | ชุดด่วนรับได้ ≤ 5 | รับได้ ≤ 6 | **ชุดด่วน 6 ภาพ** (`p10_u1..u6.png`) ควรถูกปฏิเสธใน `submit-error` แต่ระบบรับเข้าคิว 6 แถว | 5 ภาพ → รับ (ถูก) · 7 ภาพ → ปฏิเสธ (ถูก) | TC-G3-2 · V8 |
| BUG-G4 | **G4** ด่วนติดกันขณะมีปกติรอ | `urgentRunMax` | ด่วนติดกัน ≤ 4 แล้วต้องเป็นปกติ | ด่วนติดกัน ≤ 5 | **ด่วนตัวที่ 5 ติดกัน** ขณะมีปกติรอ: ลำดับ `data-seq` กลายเป็น ด่วน 1–5 · ปกติ 6 · ด่วน 7–11 · ปกติ 12 … แทน 1–4 · 5 · 6–9 · 10 | ด่วนติดกัน 3 และ 4 → ยังถูก · ไม่มีปกติรอ → ยังหยิบด่วนต่อได้ (ถูก) | TC-G4-1 · V9 |
| BUG-G6 | **G6** เพดานคิว 429 | `queueCapAccept` | ชุดปกติรับเมื่อ P + n ≤ 200 | รับเมื่อ P + n ≤ 201 | **P + n = 201** ควรได้ HTTP 429 `Retry-After: 60` แต่ระบบรับ (HTTP 200) | P + n = 200 → รับ (ถูก) · P + n = 202 → 429 `Retry-After: 60` (ถูก) | TC-G6-1 · V11 |

## โค้ดจริง (`web/lib/rules/bugs.ts`)

```ts
/** G3: largest urgent batch accepted. */
export function urgentBatchMax(bug: boolean): number {
  return bug ? 6 : 5;
}

/** G4: most urgent picks in a row while a normal item is QUEUED. */
export function urgentRunMax(bug: boolean): number {
  return bug ? 5 : 4;
}

/** G6: largest P + n accepted for a normal batch. */
export function queueCapAccept(bug: boolean): number {
  return bug ? 201 : 200;
}
```

## ตรวจว่าตรงเกณฑ์ A4 · V17 · D5

1. 3 กติกาอยู่ในกลุ่มที่อนุญาต: G3 · G4 · G6 (กลุ่ม G3–G6)
2. ทุกบั๊กเป็น off-by-one ที่ค่าขอบพอดี 1 จุด จุดต่ำกว่าและสูงกว่ายังถูก
3. ชุดทดสอบของเรา (`hw/app/tests/conformance`) ตอนสร้าง kit รัน `BUG_MODE=1` แล้วไม่ผ่าน G3 · G4 · G6 ครบ 3 ข้อ
   (ผลรันจริงกับเว็บของ repository นี้: `TBD (run)` ใน `test/evidence/bughunt/`)
4. หน้า `/submit` ไม่ฝังตัวเลขเพดานฝั่ง client · API เป็นผู้ตัดสิน บั๊กจึงเห็นผ่าน UI จริงตอนรัน Playwright
