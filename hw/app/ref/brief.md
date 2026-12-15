# แบบทดสอบจบการศึกษา Teaching CWN · เทรนโมเดล เปิดบริการบน 2 GPU และพิสูจน์ด้วยหลักฐาน

![พนักงาน 3 คนทำงานร่วมกันที่แล็ปท็อปซึ่งแสดงหน้าสถานะงานเป็นแถบสีเขียว เหลือง แดง ด้านหลังเป็นตู้เซิร์ฟเวอร์ GPU](image/cover.jpg)
*ภาพจำลอง*

เป็น **งานรายบุคคล** · พนักงาน **1 คนส่ง 2 ข้อ: แทร็ก A 1 ข้อ และแทร็ก B 1 ข้อ** ส่งพร้อมกันภายในกำหนดส่งเดียวกัน

| | แทร็ก A | แทร็ก B |
|---|---|---|
| ข้อที่ผู้สอนสุ่มให้ | 1 ข้อจาก ข้อ 1 · 7 · 9 · 10 | 1 ข้อจาก ข้อ 2 · 3 · 4 · 5 · 6 · 8 |
| repository ที่ส่ง | `cwn-id<เลขผู้สอบ>-track-a` | `cwn-id<เลขผู้สอบ>-track-b` |
| nonce และเครื่องที่เช่า | ของข้อนี้ | ของข้อนี้ (คนละ nonce · เช่าแยกกัน) |
| คะแนนเต็ม | 100 | 100 |
| คะแนนสุดท้าย | (คะแนนข้อ A + คะแนนข้อ B) ÷ 2 · เต็ม 100 | |

- **ขั้นแรก · ลงทะเบียนเลขผู้สอบ:** เปิด Google Sheet [**CWN · ลงทะเบียนเลขผู้สอบ**](https://docs.google.com/spreadsheets/d/17ovT-dtajun3XkeLVKit5Yt95O1_aocBjfYsmFdvb3c/edit?usp=sharing) (ทุกคนที่มีลิงก์แก้ไขได้) คอลัมน์ A มีเลขผู้สอบ `1`–`77` อยู่แล้ว ให้กรอก **ชื่อ-นามสกุลของตัวเอง** ในคอลัมน์ B ของแถวที่ยังว่าง 1 แถว · เลขในคอลัมน์ A ของแถวนั้นคือ **เลขผู้สอบ** ของคุณ · ห้ามแก้หรือลบแถวของคนอื่น · **ลงชื่อภายในวันศุกร์ที่ 11 ธันวาคม 2569 ไม่เกิน 22:00 น. ใครไม่ลงถือว่าสละสิทธิ์**
- ผู้สอน **สุ่ม** ข้อของแต่ละเลขผู้สอบแยกกันทีละแทร็ก แล้วประกาศผลในวัน T0 · คนในชั้นอาจได้ข้อซ้ำกัน
- ทั้ง 2 ข้อทำครบทุกขั้นตามเอกสารนี้แยกกัน: repository · nonce · การเช่าเครื่อง · หลักฐาน · tag `hw-final` · Release · ส่งข้อใดข้อหนึ่งไม่ครบ ข้อนั้นได้คะแนนตามหลักฐานที่มี · ไม่ส่งข้อใด ข้อนั้นได้ 0 แล้วยังหารด้วย 2
- ตัวอย่างในเอกสารนี้ใช้พนักงานเลขผู้สอบ 3: repository `cwn-id3-track-a` และ `cwn-id3-track-b` · ป้ายเครื่องและชื่อ token ใช้ `3a` (แทร็ก A) และ `3b` (แทร็ก B)

> **ประกาศ 15 ธันวาคม 2569 · ของวัน T0 แจกครบแล้ว** (กำหนดส่งคงเดิม: วันอาทิตย์ที่ 20 ธันวาคม 2569 ไม่เกิน 18:00 น.)
>
> - **ชุดแจกอยู่ใน [`t0_kit/`](t0_kit/)**: `recorder.py` พร้อม sha256 และชุดวัดผลลับ (`hidden_eval/` + `manifest.csv`) ของโจทย์ทั้ง 10 ข้อ ดาวน์โหลดเฉพาะข้อที่ตัวเองได้
> - **nonce** อยู่ใน Google Sheet [CWN · ผลสุ่มข้อสอบ แทร็ก A + B](https://docs.google.com/spreadsheets/d/135jT1bPWO0A5k4Q1wVGrufOC0WMm0bj1qbFP2fq026k/edit?gid=0#gid=0) คอลัมน์ `nonce แทร็ก A` และ `nonce แทร็ก B` · ป้ายเครื่องประกอบเองตามสูตร `hw-<เลขผู้สอบ><a|b>-<6 ตัวแรกของ nonce>`
> - **ยังไม่ต้องเช่า GPU จนกว่าจะมี `recorder.py` และ `hidden_eval/` ของข้อตัวเองอยู่ในมือ** เพราะต้องเปิด recorder ก่อนเริ่มเทรน และต้องเช่าต่อเนื่องครั้งเดียว
> - **`hw_checker precheck` ยกเลิก** ไม่ต้องส่ง `PRECHECK.txt`
> - เอกสารนี้แก้ตามผลทดลองทำข้อสอบจริงของผู้สอน รายการที่แก้อยู่ใน [`t0_kit/README.md`](t0_kit/README.md) หัวข้อ "สิ่งที่แก้ใน README" ทุกข้อเป็นการผ่อนเกณฑ์หรือเพิ่มคำแนะนำ ไม่มีข้อใดเข้มขึ้น

## เป้าหมาย

1. **เทรนโมเดล** จากโมเดลสำเร็จรูปบน GPU ที่เช่า แล้ววัดว่าดีกว่าก่อนเทรนเท่าไร บนชุดวัดผลที่ไม่เคยเห็นเฉลย
2. **เปิดบริการ** โมเดลนั้นบน 1 โหนด × 2 GPU หลัง NGINX `least_conn` + Failover แล้ววัดความจุด้วย protocol ที่กำหนด
3. **สร้างเว็บ** ที่ใช้โมเดลนั้นด้วยทีม AI หลายบัญชี และ **ทดสอบ** ด้วย Playwright
4. **เก็บหลักฐาน** ให้ผู้ตรวจยืนยันทุกข้อข้างบนได้จาก GitHub โดยไม่รันโมเดล

**ผู้ตรวจไม่เช่า Vast.ai ไม่ใช้ GPU และไม่รันโมเดล** งานบน GPU ถูกตรวจจากหลักฐานใน repository เท่านั้น · หลักฐานไม่ครบ = ไม่ได้คะแนนหัวข้อนั้น ไม่มีการให้คะแนนจากคำอธิบายแทนหลักฐาน

## วิธีส่งงาน

![ขั้นตอนส่งงาน 5 ขั้นเรียงจากซ้ายไปขวา: สร้าง repository แบบ Public 2 อัน เขียน README.md ที่มีชื่อ-นามสกุลและข้อที่ทำ push งานและหลักฐาน ติด tag hw-final แล้วส่ง URL 2 อันกับรหัส commit](image/submit-steps.jpg)
*ภาพจำลอง*

1. สร้าง GitHub repository แบบ **Public** ข้อละ 1 repository: `cwn-id<เลขผู้สอบ>-track-a` (แทร็ก A) และ `cwn-id<เลขผู้สอบ>-track-b` (แทร็ก B) · ทั้ง 2 repository ต้องเป็น **Public** ตลอดจนผู้สอนประกาศผล ผู้ตรวจเปิดได้โดยไม่ต้องเชิญ · ทำขั้น 2–5 กับทั้ง 2 repository
2. เขียน `README.md` ที่ root ของ repository ให้มี **ชื่อ-นามสกุลของพนักงาน** และ **ข้อที่ทำของทั้งแทร็ก A และแทร็ก B** ตาม [README.md ของ repository ที่ส่ง](#readmemd-ของ-repository-ที่ส่ง)
3. push งานตาม [โครงของ repository ที่ส่ง](#โครงของ-repository-ที่ส่ง) ขึ้น branch `main` · หลักฐานสดขึ้น branch `evidence-live` ระหว่างเช่าเครื่อง ตาม [ระบบหลักฐาน](#ระบบหลักฐาน)
4. ติด tag `hw-final` ที่ commit ของ `main` ที่ต้องการให้ตรวจ แล้วสร้าง GitHub Release ชื่อ `hw-final` แนบไฟล์ weights เป็น asset
5. ส่ง **URL ของทั้ง 2 repository** และ **รหัส commit ของ tag `hw-final` ของแต่ละ repository** ทาง Google Form [**CWN · ส่งงานแบบทดสอบจบการศึกษา**](https://docs.google.com/forms/d/1GjNvJQKToCI5BDDTTRL-cGn6CXjO1hGlpCp4cIZkAbM/viewform) ก่อนกำหนดส่ง (กรอกเลขผู้สอบ · ชื่อ-นามสกุล · GitHub URL แทร็ก A และ B · commit ID ของ tag `hw-final` ทั้ง 2 แทร็ก)

ผู้ตรวจตรวจ 3 อย่าง: commit ของ tag `hw-final` · branch `evidence-live` · asset ของ Release `hw-final` ณ เวลากำหนดส่ง (ผู้สอนเก็บสำเนาข้อมูลของทั้ง 3 อย่างทันทีที่ถึงกำหนดส่ง การแก้หลังจากนั้นไม่ถูกนำมาคิด)

วันสำคัญ: **T0** (วันเริ่มงาน ผู้สอนประกาศผลสุ่มข้อ แจก nonce และชุดวัดผลลับของทั้ง 2 ข้อ) และ **กำหนดส่ง: วันอาทิตย์ที่ 20 ธันวาคม 2569 ไม่เกิน 18:00 น.** (ทั้ง 2 ข้อ)

### README.md ของ repository ที่ส่ง

ทั้ง 2 repository ต้องมี `README.md` ที่ root และบนสุดของไฟล์ต้องมีข้อความนี้ **เหมือนกันทั้ง 2 repository ยกเว้นบรรทัด "repository นี้"**

ตัวอย่าง: พนักงานเลขผู้สอบ 3 ได้ข้อ 7 SiteGate (แทร็ก A) และข้อ 4 ShopSnap (แทร็ก B)

**`cwn-id3-track-a/README.md`** · repository ของแทร็ก A

```text
แบบทดสอบจบการศึกษา Teaching CWN

ชื่อ-นามสกุล: <ชื่อ> <นามสกุล>
รหัสพนักงาน: <รหัสพนักงาน>
เลขผู้สอบ: 3
repository นี้: แทร็ก A ข้อ 7 SiteGate

แทร็ก A: ข้อ 7 SiteGate
github.com/<owner>/cwn-id3-track-a

แทร็ก B: ข้อ 4 ShopSnap
github.com/<owner>/cwn-id3-track-b
```

**`cwn-id3-track-b/README.md`** · repository ของแทร็ก B

```text
แบบทดสอบจบการศึกษา Teaching CWN

ชื่อ-นามสกุล: <ชื่อ> <นามสกุล>
รหัสพนักงาน: <รหัสพนักงาน>
เลขผู้สอบ: 3
repository นี้: แทร็ก B ข้อ 4 ShopSnap

แทร็ก A: ข้อ 7 SiteGate
github.com/<owner>/cwn-id3-track-a

แทร็ก B: ข้อ 4 ShopSnap
github.com/<owner>/cwn-id3-track-b
```

- **ชื่อ-นามสกุล** และ **รหัสพนักงาน** ตรงกับทะเบียนพนักงาน · ใช้ชื่อจริง ไม่ใช้ชื่อเล่นหรือชื่อบัญชี GitHub
- **แทร็ก A** และ **แทร็ก B** บอกเลขข้อและชื่อโจทย์ที่ผู้สอนสุ่มให้ พร้อมลิงก์ของ repository ข้อนั้น · ตรงกับประกาศผลสุ่มในวัน T0
- ค่าในไฟล์ตรงกับ `submission.json` (`full_name` · `employee_id` · `problem` · `track`)
- ใต้ข้อความนี้เขียนต่อได้ เช่น วิธีเปิดโหมดจำลอง 3 คำสั่ง และลิงก์ไปเอกสารใน `hw/`


### หลักฐานที่พิสูจน์ว่าทำจริง

ผู้ตรวจไม่ได้เห็นการทำงานสด จึงต้องพิสูจน์ด้วยภาพที่ Playwright จับระหว่างทำงาน · **ทำแยกกันทั้งข้อแทร็ก A และข้อแทร็ก B**

| # | ต้องพิสูจน์ว่า | Playwright จับอะไร | ไฟล์ |
|---|---|---|---|
| 1 | เช่า GPU บน Vast.ai จริง | หน้า **Instances** ของ Vast.ai ที่เห็นป้ายเครื่องของข้อนั้น และ 2 GPU กำลังทำงาน · หลังลบเครื่องอัดหน้า **Billing** และหน้า Instances ที่ว่าง | ช่อง 1 ของ timelapse · `vast_backcheck.mp4` |
| 2 | เทรนโมเดลจริงบนเครื่องนั้น | หน้า Live Training Dashboard ที่มีหน้า Vast.ai · `nvidia-smi` · กราฟ loss และตัวชี้วัดของโจทย์จาก log การเทรน **อยู่ในภาพเดียวกัน** จับ **ทุก 20 วินาที** ตลอดการเทรน แล้วรวมเป็นวิดีโอ | `timelapse/train.mp4` |
| 3 | สร้างเว็บและใช้งานได้จริง | การใช้งานเว็บจริงทุกฉาก เป็น GIF | `evidence/gif/*.gif` · `test/evidence/` |

- **เทรนได้ไม่เกิน 1 ชั่วโมงต่อข้อ** (ช่วง `train` ไม่เกิน 60 นาที จึงมีภาพไม่เกิน 180 ภาพ) · เทรนเกิน 60 นาที หรือไม่มีวิดีโอ = ไม่ได้คะแนน M2a / M2c ของข้อนั้น
- วิธีทำทีละขั้นอยู่ใน [ระบบหลักฐาน](#ระบบหลักฐาน) (ขั้นที่ 4 timelapse · ขั้นที่ 6 ฉาก GPU · ขั้นที่ 7 ปิดงาน) และระยะ D4 (GIF ของทุก Test Case)

## โจทย์ 10 ข้อ

ทุกโจทย์มีโครงเดียวกัน ต่างกันที่ข้อมูล โมเดล และกติกา

1. ผู้ส่งงานส่งรายการเข้าเว็บเป็นชุด (ภาพหรือข้อความ)
2. โมเดลที่พนักงานเทรนเองประมวลผลทีละรายการบน GPU ที่เช่า
3. เว็บแปลงผลของโมเดลเป็นสถานะ `OK` · `WARN` · `ALERT` · `INVALID` ตามกติกาของโจทย์
4. ผู้ตรวจทานดูรายการที่ต้องจัดการก่อน และแก้ผลที่โมเดลตอบผิดได้
5. เว็บสรุปเป็นรายงานรายวันของแต่ละหน่วยงาน

<table>
<tr>
<td width="50%" valign="top">
<a href="problems/01_roadcount.md"><img src="image/thumb-01.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 1 RoadCount ผนังจอแสดงภาพจากกล้องตามแยกที่มีกรอบรอบรถ"></a>
<h3><a href="problems/01_roadcount.md">ข้อ 1 · RoadCount</a></h3>
นับรถยนต์ รถบัส รถบรรทุกจากภาพกล้องตามแยก แล้วบอกว่าแยกไหนหนาแน่น
<br><br>
<b>แทร็ก A</b> · YOLO11s Fine-tune<br>
<b>Dataset:</b> <a href="https://huggingface.co/datasets/Francesco/vehicles-q0x2v"><code>Francesco/vehicles-q0x2v</code></a>
</td>
<td width="50%" valign="top">
<a href="problems/02_voice_of_customer.md"><img src="image/thumb-02.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 2 VoiceOfCustomer จอแสดงการ์ดข้อความแบ่งสีเขียว เหลือง แดง"></a>
<h3><a href="problems/02_voice_of_customer.md">ข้อ 2 · VoiceOfCustomer</a></h3>
แยกข้อความลูกค้าภาษาไทยเป็น บวก · กลาง · ลบ · คำถาม พร้อมความมั่นใจจาก logprobs
<br><br>
<b>แทร็ก B</b> · Qwen3-4B-Instruct-2507 + QLoRA<br>
<b>Dataset:</b> <a href="https://huggingface.co/datasets/pythainlp/wisesight_sentiment"><code>pythainlp/wisesight_sentiment</code></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="problems/03_invoiceflow.md"><img src="image/thumb-03.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 3 InvoiceFlow พนักงานบัญชีกับใบแจ้งหนี้และจอที่แสดงข้อมูลที่อ่านได้"></a>
<h3><a href="problems/03_invoiceflow.md">ข้อ 3 · InvoiceFlow</a></h3>
อ่านเลขที่ วันที่ และยอดเงินจากภาพใบแจ้งหนี้ แล้วตรวจว่ายอดลงตัว
<br><br>
<b>แทร็ก B</b> · Qwen3-VL-2B-Instruct + LoRA<br>
<b>Dataset:</b> <a href="https://huggingface.co/datasets/katanaml-org/invoices-donut-data-v1"><code>katanaml-org/invoices-donut-data-v1</code></a>
</td>
<td width="50%" valign="top">
<a href="problems/04_shopsnap.md"><img src="image/thumb-04.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 4 ShopSnap รูปสินค้าแฟชั่นบนจอพร้อมป้ายหมวดหมู่"></a>
<h3><a href="problems/04_shopsnap.md">ข้อ 4 · ShopSnap</a></h3>
บอกหมวดหมู่ เพศ สี ของรูปสินค้า และเขียนคำบรรยายสั้น ด้วยโมเดลตัวเดียว
<br><br>
<b>แทร็ก B</b> · Qwen3-VL-2B-Instruct + LoRA<br>
<b>Dataset:</b> <a href="https://huggingface.co/datasets/ashraq/fashion-product-images-small"><code>ashraq/fashion-product-images-small</code></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="problems/05_supporttriage.md"><img src="problems/image/05-cover.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 5 SupportTriage เจ้าหน้าที่ดูแลลูกค้า 2 คนสวมหูฟังมองจอผนังที่แสดงการ์ดข้อความ 3 คอลัมน์สีเขียว เหลือง แดง"></a>
<h3><a href="problems/05_supporttriage.md">ข้อ 5 · SupportTriage</a></h3>
จัดหมวดข้อความขอความช่วยเหลือของลูกค้า แล้วสตรีมคำตอบร่างให้เจ้าหน้าที่แบบ SSE
<br><br>
<b>แทร็ก B</b> · Qwen3-4B-Instruct-2507 + QLoRA<br>
<b>Dataset:</b> <a href="https://huggingface.co/datasets/bitext/Bitext-customer-support-llm-chatbot-training-dataset"><code>bitext/Bitext-customer-support-llm-chatbot-training-dataset</code></a>
</td>
<td width="50%" valign="top">
<a href="problems/06_stormeye.md"><img src="image/thumb-06.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 6 StormEye ภาพดาวเทียมของอาคารหลังพายุบนจอศูนย์บรรเทาสาธารณภัย"></a>
<h3><a href="problems/06_stormeye.md">ข้อ 6 · StormEye</a></h3>
ประเมินว่าอาคารในภาพดาวเทียมเสียหายหรือไม่ พร้อมสรุปภาษาไทย ด้วยโมเดลตัวเดียว
<br><br>
<b>แทร็ก B</b> · Qwen3-VL-2B-Instruct + LoRA<br>
<b>Dataset:</b> <a href="https://huggingface.co/datasets/jonathan-roberts1/Satellite-Images-of-Hurricane-Damage"><code>jonathan-roberts1/Satellite-Images-of-Hurricane-Damage</code></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="problems/07_sitegate.md"><img src="image/thumb-07.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 7 SiteGate คนงานก่อสร้างหน้าประตูไซต์พร้อมกรอบตรวจอุปกรณ์"></a>
<h3><a href="problems/07_sitegate.md">ข้อ 7 · SiteGate</a></h3>
ตรวจจับคนที่ไม่ใส่หมวกนิรภัย หน้ากาก หรือเสื้อสะท้อนแสง หน้าประตูไซต์
<br><br>
<b>แทร็ก A</b> · YOLO11s Fine-tune<br>
<b>Dataset:</b> <a href="https://universe.roboflow.com/roboflow-universe-projects/construction-site-safety"><code>construction-site-safety</code></a> รุ่น 28 (Roboflow)
</td>
<td width="50%" valign="top">
<a href="problems/08_receiptrush.md"><img src="image/thumb-08.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 8 ReceiptRush ใบเสร็จหลายใบกับจอที่แสดงรายการและยอดรวม"></a>
<h3><a href="problems/08_receiptrush.md">ข้อ 8 · ReceiptRush</a></h3>
อ่านรายการและยอดรวมจากภาพใบเสร็จ แล้วตรวจยอดกับวงเงินก่อนส่งเบิก
<br><br>
<b>แทร็ก B</b> · Qwen3-VL-2B-Instruct + LoRA<br>
<b>Dataset:</b> <a href="https://huggingface.co/datasets/naver-clova-ix/cord-v2"><code>naver-clova-ix/cord-v2</code></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="problems/09_bloodcount.md"><img src="image/thumb-09.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 9 BloodCount ภาพสเมียร์เลือดจากกล้องจุลทรรศน์พร้อมกรอบรอบเซลล์"></a>
<h3><a href="problems/09_bloodcount.md">ข้อ 9 · BloodCount</a></h3>
นับเม็ดเลือดแดง เม็ดเลือดขาว และเกล็ดเลือดจากภาพสเมียร์เลือด แล้วคัดภาพที่ต้องดูซ้ำ
<br><br>
<b>แทร็ก A</b> · YOLO11s Fine-tune<br>
<b>Dataset:</b> <a href="https://universe.roboflow.com/roboflow-100/bccd-ouzjz/dataset/2"><code>bccd-ouzjz</code></a> รุ่น 2 (Roboflow)
</td>
<td width="50%" valign="top">
<a href="problems/10_coolercheck.md"><img src="image/thumb-10.jpg" width="100%" alt="ภาพจำลองของโจทย์ข้อ 10 CoolerCheck ตู้แช่เครื่องดื่มที่มีกรอบรอบขวดแต่ละยี่ห้อ"></a>
<h3><a href="problems/10_coolercheck.md">ข้อ 10 · CoolerCheck</a></h3>
นับขวด 3 ยี่ห้อจากภาพกล้องในตู้แช่ แล้วบอกว่าตู้ไหนของใกล้หมด
<br><br>
<b>แทร็ก A</b> · YOLO11s Fine-tune<br>
<b>Dataset:</b> <a href="https://universe.roboflow.com/roboflow-100/soda-bottles/dataset/4"><code>soda-bottles</code></a> รุ่น 4 (Roboflow)
</td>
</tr>
</table>

ภาพในตารางเป็นภาพจำลอง · กดที่ภาพหรือชื่อข้อเพื่อเปิดโจทย์

| ข้อ | ไฟล์โจทย์ | แทร็ก | ตัวชี้วัดหลัก |
|---|---|---|---|
| 1 | [01_roadcount.md](problems/01_roadcount.md) | A | `status_agreement` |
| 2 | [02_voice_of_customer.md](problems/02_voice_of_customer.md) | B | `macro_f1` |
| 3 | [03_invoiceflow.md](problems/03_invoiceflow.md) | B | `acc_all` |
| 4 | [04_shopsnap.md](problems/04_shopsnap.md) | B | `acc_mean` |
| 5 | [05_supporttriage.md](problems/05_supporttriage.md) | B | `macro_f1_category` |
| 6 | [06_stormeye.md](problems/06_stormeye.md) | B | `f1_damaged` |
| 7 | [07_sitegate.md](problems/07_sitegate.md) | A | `f1_no_hardhat` |
| 8 | [08_receiptrush.md](problems/08_receiptrush.md) | B | `total_exact_pct` |
| 9 | [09_bloodcount.md](problems/09_bloodcount.md) | A | `status_agreement` |
| 10 | [10_coolercheck.md](problems/10_coolercheck.md) | A | `status_agreement` |

## ตัวอย่างการส่งงาน (ข้อตัวอย่าง 2 ข้อ ทำจริงบน GPU เช่า)

ผู้สอนทำโจทย์ใหม่ 2 ข้อที่ **ไม่อยู่ในกองสุ่ม** ให้ดูครบทุกระยะ: บทสัมภาษณ์ลูกค้า → User Story / Requirement / Design → DAG + Gantt → ทีม AI สร้างโค้ด (`dag-planner` + `agent-team`) → เช่า **2× RTX 5090** บน Vast.ai เทรนจริง → เปิดบริการ 2 GPU หลัง NGINX → วัดผลบนชุดวัดผลลับ → ทดสอบเว็บด้วย Playwright · ไฟล์ทั้งหมดอยู่ที่ [`example/`](example/)

| | ข้อตัวอย่าง A · SiteFleet (แทร็ก A) | ข้อตัวอย่าง B · BeanDoctor (แทร็ก B) |
|---|---|---|
| เรื่อง | นับรถขุด รถบรรทุกดิน รถตักล้อยาง ในไซต์ก่อสร้าง | วินิจฉัยโรคใบถั่ว + คำแนะนำภาษาไทย |
| Dataset | `Francesco/excavators-czvg9` | `AI-Lab-Makerere/beans` |
| โมเดล | YOLO11s Fine-tune | Qwen3-VL-2B + LoRA (DDP 2 GPU) |
| โจทย์ + บทสัมภาษณ์ | [PROBLEM.md](example/A_sitefleet/PROBLEM.md) (หัวข้อ 1.1) | [PROBLEM.md](example/B_beandoctor/PROBLEM.md) (หัวข้อ 1.1) |
| เอกสารระยะ A · แผนระยะ B | [docs/](example/A_sitefleet/docs/) · [plan/](example/A_sitefleet/plan/) (12 บล็อก) | [docs/](example/B_beandoctor/docs/) · [plan/](example/B_beandoctor/plan/) (12 บล็อก) |
| เทรน (ช่วง `train`) | 25 นาที · 392 epoch | 11.6 นาที (ครบ 18 epoch ก่อนเพดาน 25 นาที) |
| validation | `status_agreement` **90.3** (Baseline 11.1) | `macro_f1` **0.977** (Baseline 0.211) |
| ชุดวัดผลลับ 100 ภาพ ผ่าน NGINX 2 GPU | `status_agreement` **85.0** (Baseline 7.0) · GPU 0 / GPU 1 = 51 / 49 คำขอ | `macro_f1` **0.941** (Baseline 0.225) · GPU 0 / GPU 1 = 50 / 50 คำขอ |
| ผลเทรนและหลักฐาน | [results/](example/A_sitefleet/results/) | [results/](example/B_beandoctor/results/) |

ค่าเช่าจริงรวม 2 ข้อ: ข้อ A **$2.27** (99 นาที) · ข้อ B **$1.47** · ลบเครื่องแล้วทั้ง 2 เครื่อง ([cost.md ข้อ A](example/A_sitefleet/results/cost.md) · [cost.md ข้อ B](example/B_beandoctor/results/cost.md)) · ไฟล์ล็อกดิบขนาดใหญ่ใน `results/serving/` บีบอัดเป็น `.gz` (งานจริงบีบอัดได้เช่นกันเมื่อไฟล์เกิน 50 MB)

บทสัมภาษณ์ลูกค้าของโจทย์ 10 ข้อในกองสุ่มอยู่ในไฟล์โจทย์แต่ละข้อ หัวข้อ **1.1 บทสัมภาษณ์ลูกค้า**

## ระบบที่ต้องสร้าง

ระบบมี 2 ฝั่งที่อยู่คนละเครื่องและคุยกันด้วย HTTP โดยตรง **ไม่มีโบรกเกอร์ข้อความ**: **เครื่องเรา** (เว็บและฐานข้อมูล) กับ **เครื่องที่เช่า 1 โหนด × 2 GPU** (NGINX และโมเดล)

![แผนภาพระบบ 2 ฝั่ง ฝั่งซ้ายคือเครื่องเราที่มีเบราว์เซอร์ เว็บพอร์ต 3430 และ PostgreSQL Outbox กับ Dispatcher ฝั่งขวาคือโหนดที่เช่าซึ่งมี NGINX least_conn พอร์ต 8080 กระจายงานไป GPU 0 และ GPU 1 โดยแทร็ก A ใช้ FastAPI micro-batching และแทร็ก B ใช้ vLLM replica มีลูกศร HTTP พร้อม API key จาก Dispatcher ไป NGINX และป้าย Failover ที่ NGINX](image/system-architecture.jpg)
*ภาพจำลอง*

### ส่วนประกอบ

| ส่วน | อยู่ที่ | หน้าที่ |
|---|---|---|
| เว็บ (Next.js) | เครื่องเรา พอร์ต **3430** | หน้าจอทั้งหมด · ตรวจสิทธิ์และขนาดชุด · **แปลงผลของโมเดลเป็นสถานะ** ตามกติกา · รายงานรายวัน · หน้า `/telemetry` |
| PostgreSQL | เครื่องเรา | เก็บบัญชี รายการ ผลของโมเดล สถานะ ประวัติการแก้ผล และเป็น **คิวงาน (Outbox)** |
| Dispatcher | เครื่องเรา (ในเว็บหรือ service แยก) | หยิบรายการจาก Outbox ตามลำดับของ G4 → ส่ง HTTP ไป NGINX พร้อม `Authorization: Bearer <AI_API_KEY>` → บันทึกผล · ลองซ้ำตาม G5 |
| NGINX (รุ่น 1.18 ขึ้นไป เช่น `apt install nginx`) | เครื่องที่เช่า พอร์ต **8080** (พอร์ตเดียวที่เปิดออกอินเทอร์เน็ต) | ตรวจ API key · `least_conn` · Passive Failover · แนบ header `X-Upstream` และ `X-Request-Id` · เขียนล็อกตาม [รูปแบบล็อก NGINX](#รูปแบบล็อก-nginx) |
| โมเดลที่เทรน | เครื่องที่เช่า GPU 0 และ GPU 1 | ตามแทร็กของโจทย์ (ตารางถัดไป) |

### 2 แทร็ก

| เรื่อง | แทร็ก A (ข้อ 1 · 7 · 9 · 10) | แทร็ก B (ข้อ 2 · 3 · 4 · 5 · 6 · 8) |
|---|---|---|
| โมเดล | `yolo11s.pt` Fine-tune | `Qwen/Qwen3-VL-2B-Instruct` + LoRA หรือ `Qwen/Qwen3-4B-Instruct-2507` + LoRA/QLoRA (ตามไฟล์โจทย์) |
| เทรนบน | GPU 1 ใบ | GPU 1 ใบ หรือ 2 ใบแบบ DDP (เลือกเอง บันทึกใน `train-config.json`) |
| Serving | FastAPI + Micro-batching หลาย process ต่อ GPU | vLLM 1 replica ต่อ GPU (Data Parallelism) + Continuous Batching |
| พอร์ต upstream (ตายตัว) | GPU 0: `8101`–`8104` · GPU 1: `8201`–`8204` (ใช้ 1–4 พอร์ตต่อ GPU จำนวนเท่ากันทั้ง 2 ใบ) | GPU 0: `8001` · GPU 1: `8002` |
| NGINX | `least_conn` · `proxy_next_upstream error timeout non_idempotent` · `max_fails` และ `fail_timeout` เลือกเอง | `least_conn` · `proxy_buffering off` · `proxy_next_upstream error timeout non_idempotent` · `max_fails` และ `fail_timeout` เลือกเอง |
| ค่าเริ่มต้นที่บทเรียนใช้ (ปรับได้ ต้องรายงานค่าที่ใช้จริงใน `SERVING.md`) | 4 process ต่อ GPU · `MAX_BATCH=32` · รอ 5 ms · `max_fails=1 fail_timeout=10s` | `--max-num-seqs 256` · `--gpu-memory-utilization 0.90` · `max_fails=1 fail_timeout=30s` |
| บทเรียนอ้างอิง | [LAB 1](../03_week03/02_VastAi_Application/lab1_yolo/README.md) · [LAB 6](../03_week03/02_VastAi_Application/lab6_microbatch_lb/README.md) · [SiteSafe Inspect](../03_week03/03_Agent_Team_End_to_End/01_sitesafe_inspect/README.md) | [LAB 2](../03_week03/02_VastAi_Application/lab2_vlm/README.md) · [LAB 3](../03_week03/02_VastAi_Application/lab3_qlora/README.md) · [LAB 7](../03_week03/02_VastAi_Application/lab7_llm_serving_lb/README.md) · [ReceiptDesk](../03_week03/03_Agent_Team_End_to_End/02_receipt_desk/README.md) |

NGINX ถือว่าพอร์ต `81xx` และ `8001` เป็น **กลุ่ม GPU 0** · พอร์ต `82xx` และ `8002` เป็น **กลุ่ม GPU 1** · process ของกลุ่ม GPU 0 ต้องตั้ง `CUDA_VISIBLE_DEVICES=0` ของกลุ่ม GPU 1 ตั้ง `CUDA_VISIBLE_DEVICES=1`

### เส้นทางของงาน 1 ชุด

| ลำดับ | จาก → ถึง | ส่งอะไร |
|---|---|---|
| 1 | เบราว์เซอร์ → เว็บ | ไฟล์หรือข้อความของชุด และเครื่องหมาย "ด่วน" |
| 2 | เว็บ → PostgreSQL | 1 แถวต่อ 1 รายการ สถานะ `QUEUED` (ปฏิเสธทั้งชุดถ้าผิด G1–G3 หรือ G6) |
| 3 | Dispatcher → PostgreSQL | หยิบรายการถัดไปตาม G4 (`FOR UPDATE SKIP LOCKED`) ตั้งสถานะ `PROCESSING` |
| 4 | Dispatcher → NGINX → upstream | HTTP 1 คำขอต่อ 1 รายการ พร้อม API key · NGINX เลือก upstream ด้วย `least_conn` |
| 5 | upstream → NGINX → Dispatcher | ผลของโมเดล + header `X-Upstream` · `X-Request-Id` |
| 6 | Dispatcher → PostgreSQL | ผลของโมเดล · เว็บคิดสถานะตามกติกา R1–R4 และ G7 |
| 7 | เว็บ → เบราว์เซอร์ | สถานะของรายการ (หน้า `/results` อ่านจากฐานข้อมูล) |

```mermaid
sequenceDiagram
    actor U as ผู้ส่งงาน
    participant W as เว็บ + PostgreSQL Outbox<br>(เครื่องเรา)
    participant D as Dispatcher<br>(เครื่องเรา)
    participant N as NGINX least_conn<br>(เครื่องที่เช่า)
    participant G as โมเดลบน GPU 0 / GPU 1
    U->>W: 1 ส่งชุด
    W->>W: 2 ตรวจ G1–G3 · G6 แล้วบันทึก QUEUED (หรือปฏิเสธ / 429)
    W-->>U: รับแล้ว
    loop จนคิวว่าง
        D->>W: 3 หยิบรายการถัดไป (ด่วน 4 : ปกติ 1)
        D->>N: 4 HTTP + API key
        N->>G: least_conn
        G-->>N: ผลของโมเดล
        N-->>D: 5 ผล + X-Upstream + X-Request-Id
        D->>W: 6 บันทึกผล → คิดสถานะ R1–R4
    end
    U->>W: 7 เปิดหน้า /results
```

สิ่งที่ต้องเข้าใจก่อนออกแบบ

- **เครื่องที่เช่าเรียกกลับมาหาเครื่องเราไม่ได้** Dispatcher จึงเป็นฝ่ายเรียก NGINX เสมอ
- **กติกาคิดที่เว็บ** ฝั่ง GPU ส่งกลับเฉพาะผลของโมเดล · โค้ดกติกาเป็นชุดเดียวกันทั้งโหมดจำลองและโหมด GPU
- **ที่อยู่ของเครื่องที่เช่าเปลี่ยนทุกครั้งที่เช่า** เว็บอ่านจากไฟล์ `.env`: `AI_BASE_URL` และ `AI_API_KEY`

### ระบบมี 2 โหมด

| ส่วน | โหมดจำลอง (`AI_MODE=mock`) | โหมด GPU (`AI_MODE=gpu`) |
|---|---|---|
| เว็บ + PostgreSQL + Dispatcher | เครื่องเรา | เครื่องเรา |
| NGINX | container `nginx` บนเครื่องเรา ใช้ `least_conn` + Failover และรูปแบบล็อกเดียวกับโหมด GPU | เครื่องที่เช่า |
| upstream | container `mock-ai-0` และ `mock-ai-1` ตอบจากชื่อไฟล์หรือข้อความนำหน้าตามไฟล์โจทย์ | โมเดลที่เทรน บน GPU 0 และ GPU 1 |
| ใช้เมื่อ | พัฒนา · ทดสอบในระยะ D · ชุดทดสอบของผู้สอนใน GitHub Actions (หมวด V) | ระยะ M และ C |
| ค่าใช้จ่าย | ไม่มี | ค่าเช่า GPU |

### ลำดับของงานทั้งการบ้าน

![เส้นเวลา 6 ระยะจากซ้ายไปขวา A B M C D E แถบสีน้ำเงินคือเครื่องเราซึ่งใช้ทุกระยะ แถบสีส้มคือ GPU ที่เช่าซึ่งใช้เฉพาะระยะ M และ C เริ่มที่ธง rent และจบที่ธง destroy](image/system-lifecycle.jpg)
*ภาพจำลอง · เช่าเครื่องเมื่อเริ่มระยะ M และลบเครื่องเมื่อจบระยะ C · ระยะ D ทำหลังหรือขนานกับระยะ M–C ได้ เพราะใช้โหมดจำลอง*

### ข้อกำหนด

| ส่วน | ข้อกำหนด |
|---|---|
| เว็บ | Next.js + PostgreSQL รันด้วย `docker compose` บนเครื่องเรา · พอร์ต **3430** |
| เครื่องที่เช่า | 1 เครื่อง มี GPU รุ่นเดียวกัน **2 ใบ** VRAM ใบละ ≥ 24 GB · ป้าย (label) `hw-<เลขผู้สอบ><a|b>-<nonce6>` โดย `nonce6` = 6 ตัวแรกของ nonce ของข้อนั้น เช่น `hw-3a-k7m2qx` · เช่า 1 ครั้งต่อเนื่องตั้งแต่ระยะ M ถึงจบระยะ C |
| โมเดล | โมเดลตั้งต้นและวิธีเทรนตามไฟล์โจทย์ · เทรนบนเครื่องที่เช่าในช่วง `train` **ไม่เกิน 60 นาที** · seed ตาม [ค่าที่ได้จาก nonce](#ค่าที่ได้จาก-nonce) · ระบบต้องใช้โมเดลที่เทรนเองนี้ |
| ห้าม | ส่งรายการของชุดวัดผลลับไปยังบริการภายนอกเครื่องที่เช่า · ใช้รายการของชุดวัดผลลับหรือ split ที่ไฟล์โจทย์ห้ามในการเทรนหรือเลือก checkpoint |
| วิธีสร้าง | ทีม AI เขียนโค้ดทั้งหมด (รวมสคริปต์เทรน) ด้วยสกิล `dag-planner` และ `agent-team` · 10–14 บล็อก · ใช้ ≥ 4 สกิล · มีบล็อก `review` ≥ 1 บล็อก |

## คำที่ใช้ทั้งการบ้าน

| คำ | ความหมาย |
|---|---|
| รายการ (item) | สิ่งที่ผู้ใช้ส่งเข้าระบบ 1 ชิ้น: ภาพ 1 ไฟล์ หรือข้อความ 1 ข้อความ ตามโจทย์ |
| ชุด (batch) | รายการที่ส่งพร้อมกันในการกดส่ง 1 ครั้ง |
| หน่วยงาน (unit) | กลุ่มของผู้ส่งงาน มี 2 หน่วย: `U1` และ `U2` |
| nonce | รหัส 12 ตัวอักษร (`a–z` `0–9`) ที่ผู้สอนแจกในวัน T0 ข้อละ 1 ค่า |
| ป้ายเครื่อง (`tag`) | `hw-<เลขผู้สอบ><a|b>-<nonce6>` ใช้เป็น label ของเครื่องที่เช่า และเป็นช่อง `tag` ในทุกล็อก |
| ชุดวัดผลลับ | รายการที่ผู้สอนแจกเฉพาะ input ไม่แจกเฉลย ใช้คิดคะแนนคุณภาพ |
| `hw_checker` | สคริปต์ตรวจของผู้สอน (Python ไม่ใช้โมเดล ไม่ใช้ GPU) ตรวจรหัส K1–K15 |

| สถานะ | ความหมาย |
|---|---|
| `QUEUED` · `PROCESSING` | รออยู่ใน Outbox · Dispatcher กำลังส่งไปประมวลผล |
| `OK` | ปกติ ไม่ต้องทำอะไร |
| `WARN` | ต้องมีคนดู |
| `ALERT` | ต้องจัดการทันที |
| `INVALID` | ข้อมูลใช้ไม่ได้ ระบบตัดสินไม่ได้ |
| `ERROR` | ประมวลผลไม่สำเร็จหลังลองครบ 3 ครั้ง |

## กติกากลาง (ใช้ทุกข้อ)

แต่ละโจทย์มีกติกาเฉพาะอีก 4 ข้อ (R1–R4) ในไฟล์โจทย์

| รหัส | เรื่อง | กติกา | ค่าขอบ |
|---|---|---|---|
| G1 | ขนาดชุด | ชุดละ 1–30 รายการ | 30 → รับ · 31 → ปฏิเสธทั้งชุด · 0 → ปฏิเสธ |
| G2 | ขนาดรายการ | ภาพ: JPG หรือ PNG ไม่เกิน 5 MB · ข้อความ: 1–500 ตัวอักษร · มีรายการใดผิด ปฏิเสธทั้งชุด | 5 × 1024 × 1024 ไบต์ → รับ · มากกว่านั้น 1 ไบต์ → ปฏิเสธ · 500 ตัวอักษร → รับ · 501 → ปฏิเสธ · บรรทัดว่าง (0 ตัวอักษร) → ปฏิเสธ |
| G3 | งานด่วน | ผู้ส่งงานติ๊ก "ด่วน" ได้ทั้งชุด · ชุดด่วนมีได้ไม่เกิน 5 รายการ | 5 → รับ · 6 → ปฏิเสธทั้งชุด |
| G4 | ลำดับ 4 : 1 | Dispatcher หยิบรายการด่วนก่อนรายการปกติ · เมื่อมีรายการปกติรออยู่ หยิบรายการด่วนติดกันได้ไม่เกิน 4 รายการ รายการถัดไปต้องเป็นรายการปกติ · ในกลุ่มเดียวกันเรียงตามเวลาที่รับ · วัดจากเลขลำดับการหยิบ `data-seq` | ด่วนติดกัน 3 → ถัดไปเป็นด่วนได้ · ด่วนติดกัน 4 → ถัดไปต้องเป็นปกติ · ไม่มีปกติรอ → ด่วนติดกันกี่รายการก็ได้ |
| G5 | ลองซ้ำ 3 ครั้ง | รายการที่ประมวลผลไม่สำเร็จ (HTTP ไม่ใช่ 200 หรือเกิน 60 วินาที) ถูกส่งรวมไม่เกิน 3 ครั้ง · ไม่สำเร็จครบ 3 ครั้ง → `ERROR` ไม่มีครั้งที่ 4 · ผู้ส่งงานส่งรายการนั้นใหม่ได้ | ล้มเหลว 2 ครั้งแล้วครั้งที่ 3 สำเร็จ → ได้ผลตามปกติ · ล้มเหลว 3 ครั้ง → `ERROR` · `data-attempts` ไม่เกิน 3 |
| G6 | เพดาน 429 | P = จำนวนรายการ **ปกติ** ที่สถานะ `QUEUED` + `PROCESSING` ทั้งระบบ · ชุดปกติใหม่ขนาด n ถูกรับเมื่อ P + n ≤ 200 · เกินแล้วปฏิเสธทั้งชุดด้วย HTTP 429 พร้อม header `Retry-After` = max(60, ⌈(P + n − 200) ÷ 8⌉ × 60) วินาที · ชุดด่วนไม่ถูกนับและไม่ถูกปฏิเสธด้วยกติกานี้ | P + n = 199 → รับ · 200 → รับ · 201 → 429 และ `Retry-After: 60` |
| G7 | ลำดับสถานะ | รายการที่เข้าหลายเงื่อนไข ใช้สถานะที่สำคัญที่สุด: `INVALID` > `ALERT` > `WARN` > `OK` | — |
| G8 | การแก้ผล | ผู้ตรวจทานเท่านั้น · เหตุผลยาว ≥ 10 ตัวอักษร · เก็บสถานะเดิม ผู้แก้ และเวลา | 9 ตัวอักษร → ปฏิเสธ · 10 → รับ · 11 → รับ |
| G9 | อัตราปกติรายวัน | `OK ÷ (OK + WARN + ALERT) × 100` ปัดครึ่งขึ้นเหลือทศนิยม 1 ตำแหน่ง · ใช้สถานะหลังการแก้ผล · ไม่นับ `INVALID` และ `ERROR` · ตัวหารเป็น 0 แสดง `NA` · วันของรายการคือวันที่ส่ง ตามเวลา Asia/Bangkok | — |
| G10 | สีแดงในรายงาน | อัตราปกติ **ต่ำกว่า** เกณฑ์ของโจทย์ → แดง | ต่ำกว่าเกณฑ์ 0.1 → แดง · เท่ากับเกณฑ์ → ไม่แดง · สูงกว่า 0.1 → ไม่แดง |
| G11 | ไฟล์ CSV | ปุ่มดาวน์โหลดรายงานรายวัน คอลัมน์ตามลำดับ: `date,unit,total,ok,warn,alert,invalid,error,ok_rate` | — |
| G12 | สิทธิ์ | ผู้ส่งงาน: ส่งและดูผลของหน่วยงานตัวเอง · ผู้ตรวจทาน: ดูทุกหน่วยงาน แก้ผล ดูรายงาน · ผู้ดูแลระบบ: ดูหน้า `/telemetry` อย่างเดียว | — |

- ค่าขอบที่เป็นทศนิยมหรือร้อยละ ให้เทียบด้วยจำนวนเต็ม (0.80 เทียบเป็น 80) เพื่อไม่ให้ผลผิดจากความคลาดเคลื่อนของเลขทศนิยม
- จำนวนตัวอักษรนับเป็น Unicode code point หลังตัดช่องว่างหัวท้าย (สระและวรรณยุกต์ไทยนับเป็น 1 ตัวอักษรต่อ 1 ตัว)
- ความมั่นใจของแทร็ก B: `conf` = exp(ผลรวม `logprob` ของ token ที่ประกอบเป็นค่าของช่องคำตอบหลัก) · ช่องคำตอบหลักระบุในไฟล์โจทย์ · กติกาใช้ `conf_pct` = ⌊`conf` × 100⌋ (จำนวนเต็ม 0–100) · **ห้ามให้โมเดลพิมพ์ตัวเลขความมั่นใจเอง**

## ค่าที่ได้จาก nonce

```python
import hashlib
NONCE = "k7m2qx9d4tza"                                           # ค่าของข้อนี้ (ตัวอย่างนี้ไม่ใช่ค่าจริง)
SEED = int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)   # ใช้เป็น seed ของการเทรนและการแบ่งข้อมูล
ORDER = sorted(IDS, key=lambda i: hashlib.sha256(f"{NONCE}:{i}".encode()).hexdigest())  # IDS = คอลัมน์ id ของ manifest.csv
```

- `SEED` ใส่ในช่อง `seed` ของ `train-config.json` และใช้เป็น seed ของทุกไลบรารีที่ใช้เทรน
- `ORDER` คือลำดับรายการของชุดวัดผลลับ ใช้ทั้งตอนวัดคุณภาพและตอนยิงโหลด
- ตอนยิงโหลด ผู้ใช้จำลองคนที่ `u` (เริ่มที่ 0) ส่งคำขอครั้งที่ `j` (เริ่มที่ 0) ด้วยรายการ `ORDER[(u + j) % len(ORDER)]`

## งานที่ต้องทำ

งานทั้งหมดอยู่ใต้โฟลเดอร์ `hw/` ของ repository · พรอมต์ทุกขั้นที่ใช้จริงเก็บใน `hw/PROMPTS.md` · คำตอบของ AI แต่ละขั้นเก็บใน `hw/results/answers/` · รหัสของขั้นตรงกับรหัสใน [เกณฑ์คะแนน](#เกณฑ์คะแนน-100-คะแนน)

### ระยะ A · Requirement และ Design

| ขั้น | ทำอะไร | ไฟล์ที่ส่ง |
|---|---|---|
| A1 | อ่าน **บทสัมภาษณ์ลูกค้า** ของข้อตัวเอง (หัวข้อ 1.1 ในไฟล์โจทย์) แล้วเขียน User Story ≥ 15 เรื่อง พร้อมลำดับความสำคัญ (Must / Should / Could) และอ้างบทพูดที่เป็นที่มาของแต่ละเรื่อง | `docs/USER-STORIES.md` |
| A2 | เขียน Requirement: FR · BR (G1–G12 และ R1–R4 พร้อมค่าขอบ 3 จุดของกติกาที่มีตัวเลขทุกข้อ) · NFR ≥ 6 ข้อ (มีค่า SLO และเกณฑ์คุณภาพของโจทย์) · ตาราง User Story → Requirement | `docs/REQUIREMENTS.md` |
| A3 | ออกแบบระบบ: Mermaid 4 ภาพ (Architecture · ER · Sequence · State) · API contract ระหว่าง Dispatcher กับ NGINX · การออกแบบ Outbox และ Dispatcher ของ G3–G6 · [ข้อกำหนดของเว็บเพื่อการตรวจ](#ข้อกำหนดของเว็บเพื่อการตรวจ) | `docs/DESIGN.md` |
| A4 | ข้อมูลทดสอบของทุกค่าขอบ · โหมด `BUG_MODE=1` ที่ทำให้กติกาผิด 3 ข้อ (เลือกจาก R1–R4 และ G3–G6 ผิดที่ค่าขอบ) | `docs/TEST-DATA.md` · `docs/BUGS-SECRET.md` |

### ระยะ B · Planning และ Build

| ขั้น | ทำอะไร | ไฟล์ที่ส่ง |
|---|---|---|
| B1 | แตกงานเป็น 10–14 บล็อก ใช้ ≥ 4 สกิล มีบล็อก `review` ≥ 1 บล็อก | `plan/blocks.json` |
| B2 | วาง DAG และ Gantt · บอกบล็อกที่เสี่ยงที่สุดพร้อมเหตุผล · What-if 1 กรณี (บัญชีหนึ่งโควตาหมด) | `plan/PLAN.md` · `plan/dag.png` · `plan/gantt-plan.png` |
| B3 | ให้ทีมรันจริง · ทำรายงานแผนเทียบของจริง (เวลา · จำนวนรอบ · token ต่อบล็อก) · คัดลอกโฟลเดอร์ run ของ `agent-team` | `plan/REPORT.md` · `plan/gantt-actual.png` · `agent-team/` (`board.md` · `state.json` · `ledger.jsonl`) · `app/` |

### ระยะ M · Model Training (บนเครื่องที่เช่า)

ก่อนเริ่มระยะนี้ต้องเปิด `recorder.py` ตาม [ระบบหลักฐาน](#ระบบหลักฐาน) · ไฟล์ทั้งหมดอยู่ใน `results/train/`

| ขั้น | ทำอะไร | ช่วง (`phase`) | ไฟล์ที่ส่ง |
|---|---|---|---|
| M1 | ดาวน์โหลด Dataset · สร้าง train และ validation ตามไฟล์โจทย์ · สรุปจำนวนและการกระจาย | `setup` | `DATA-CARD.md` · `split.json` |
| M2 | เทรนไม่เกิน 60 นาที · บันทึกทุก step · จับภาพ timelapse ทุก 20 วินาที | `train` | `train-config.json` · `train-log.csv` · `val-log.csv` · `curves.png` · `model-card.json` · weights ใน Release |
| M3 | วัดบน validation ของตัวเองด้วยสูตรของโจทย์ ทั้ง Baseline และโมเดลที่เทรน | `eval` | `val_predictions.jsonl` |
| M4 | วิเคราะห์: ค่าตัวชี้วัดบน validation · รายการของชุดวัดผลลับที่ดูด้วยตาแล้วโมเดลที่เทรนตอบผิด (ไม่เกิน 10 รายการ) จัดกลุ่มตามสาเหตุ · พบ Overfitting หรือไม่ โดยอ้างตัวเลขจาก `train-log.csv` และ `val-log.csv` | — | `COMPARE.md` |

### ระยะ C · Deploy และวัดผลบน GPU จริง

| ขั้น | ทำอะไร | ช่วง (`phase`) | ไฟล์ที่ส่ง |
|---|---|---|---|
| C1 | เปิดระบบแบบที่ 3 หลัง NGINX · ต่อกับเว็บบนเครื่องเรา · ส่ง 10 รายการแรกของ `ORDER` ผ่านเว็บ | `serve` | `results/deploy/E2E.md` · `evidence/gif/gpu-e2e.gif` |
| C2 | วัดคุณภาพตาม [การวัดคุณภาพบนชุดวัดผลลับ](#การวัดคุณภาพบนชุดวัดผลลับ) | `eval` | `results/quality/baseline_predictions.jsonl` · `results/quality/predictions.jsonl` |
| C3 | วัดความจุ 3 แบบตาม [การวัด Serving](#การวัด-serving) | `load` | `results/serving/loadgen_raw.jsonl` · `nginx_access.log` · `nginx_error.log` · `nginx.conf` · `nginx_c1.conf` · `nginx_c2.conf` · `summary.json` · `evidence/gif/gpu-load.gif` |
| C4 | ทดสอบ Failover | `failover` | `results/serving/failover_timeline.json` · `evidence/gif/gpu-failover.gif` |
| C5 | สรุปผล Serving | — | `results/serving/SERVING.md` |

### ระยะ D · Verification (โหมดจำลอง)

| ขั้น | ทำอะไร | ไฟล์ที่ส่ง |
|---|---|---|
| D1 | เขียน Test Charter ≥ 4 ใบ แล้วสำรวจเว็บด้วย `playwright-cli` | `test/CHARTERS.md` · `test/EXPLORATION.md` |
| D2 | เขียน Test Plan ≥ 30 Test Case (รหัส `TC-…`) · มี Test Case ขั้นต่ำของไฟล์โจทย์ครบ · ทุก FR และ BR มี Test Case · Exit Criteria เป็นตัวเลข | `test/TEST-PLAN.md` |
| D3 | ให้ CLI อีกค่ายตรวจไขว้ Test Plan แล้วแก้ข้อที่รุนแรงสูง | `test/PLAN-REVIEW.md` |
| D4 | เขียนและรัน Playwright ทุก Test Case พร้อม GIF · แยกผลที่ไม่ผ่านเป็น เว็บผิด / แผนผิด / สคริปต์ผิด | `test/e2e/` · `test/TEST-REPORT.md` · `evidence/gif/TC-*.gif` |
| D5 | รันชุดทดสอบกับเว็บที่เปิด `BUG_MODE=1` โดยยังไม่เปิดดู `BUGS-SECRET.md` แล้วสรุปว่าจับได้กี่ข้อจาก 3 | `test/BUG-HUNT.md` · `test/evidence/bughunt/` |

### ระยะ E · ปิดงาน

| ขั้น | ทำอะไร | ช่วง (`phase`) | ไฟล์ที่ส่ง |
|---|---|---|---|
| E1 | เก็บ `vast_instance_end.json` · ลบเครื่อง · อัดวิดีโอย้อนตรวจ · export บิล · ลบ token | `teardown` | ตาม [ขั้นที่ 7 ของระบบหลักฐาน](#ขั้นที่-7--ปิดงาน) · `results/cost.md` |
| E2 | ตรวจตามรายการ [ตรวจตัวเองก่อนส่ง](#ตรวจตัวเองก่อนส่ง) แล้วแก้ข้อที่ไม่ผ่าน (`hw_checker precheck` ยกเลิก) | — | — |
| E3 | เขียนรายงานส่งมอบ: สรุปผู้บริหาร · ตาราง User Story → Requirement → Test Case → ผล · ผล Serving · สิ่งที่ยังไม่ผ่าน · ข้อสรุปว่าส่งมอบได้หรือไม่ตาม Exit Criteria | — | `DELIVERY.md` |

## การวัดคุณภาพบนชุดวัดผลลับ

ใช้เหมือนกันทุกข้อ · สูตรของตัวชี้วัดอยู่ในไฟล์โจทย์

1. วัน T0 ผู้สอนแจก `hidden_eval/` (เฉพาะ input ชื่อไฟล์คือ `id` สุ่ม) และ `hidden_eval/manifest.csv` (`id`, `sha256`) · จำนวนรายการอยู่ในไฟล์โจทย์ · commit เฉพาะ `manifest.csv` ลง `results/quality/` ไม่ commit ไฟล์ input
2. รันสคริปต์วัดผล **บนเครื่องที่เช่า** ในช่วง `eval` ส่งทุกรายการไปที่ `http://127.0.0.1:8080` (NGINX ของระบบแบบที่ 3) ตามลำดับ `ORDER` · **1 คำขอต่อ 1 รายการ** · ส่งพร้อมกัน 4 คำขอ · ห้ามเรียก upstream ตรง
3. ทำ 2 รอบ: โมเดล Baseline ของโจทย์ → `baseline_predictions.jsonl` · โมเดลที่เทรน → `predictions.jsonl` · ใช้ prompt · ขนาดภาพ · confidence threshold · `temperature = 0` ชุดเดียวกันทั้ง 2 รอบ
4. แต่ละไฟล์มี 1 บรรทัดต่อ 1 `id` ครบทุกรายการใน `manifest.csv` ไม่ซ้ำ ตาม [schema ของ predictions.jsonl](#schema-ของ-predictionsjsonl)
5. รายการที่ระบบตอบไม่สำเร็จ (HTTP ไม่ใช่ 200 · เกิน 60 วินาที · คำตอบแปลงไม่ได้) ให้บันทึกช่อง `error` และ `answer` เป็น `null` **นับเป็นตอบผิด ห้ามตัดทิ้ง ห้ามส่งซ้ำ**
6. `hw_checker` คำนวณตัวชี้วัดจากเฉลยลับ พนักงานไม่ต้องส่งคะแนน · ผู้สอนแจ้งค่าบนชุดลับกลับหลังตรวจ
7. พนักงานคำนวณตัวชี้วัดเดียวกันบน **validation ของตัวเอง** (ขั้น M3) แล้วรายงานใน `COMPARE.md`

## การวัด Serving

protocol นี้ตายตัว · ไฟล์โจทย์ระบุเฉพาะค่า SLO ของข้อนั้น · สคริปต์ยิงโหลด (`loadgen`) รัน **บนเครื่องที่เช่า** ยิงไปที่ `http://127.0.0.1:8080` เสมอ (ทุกแบบต้องผ่าน NGINX เพื่อให้มี `request_id` ในล็อก)

| เรื่อง | แทร็ก A | แทร็ก B |
|---|---|---|
| ข้อมูลที่ยิง | ภาพจาก `hidden_eval/` ตามลำดับ `ORDER` วนซ้ำ | prompt จริงของระบบกับรายการจาก `hidden_eval/` ตามลำดับ `ORDER` วนซ้ำ |
| ผู้ใช้จำลอง | closed-loop: ส่ง → รอคำตอบ → ส่งรายการถัดไปทันที · think time = **0 วินาที** | closed-loop · think time = **0 วินาที** · `stream: true` · `temperature: 0` · `max_tokens` ตามไฟล์โจทย์ · `stream_options: {"include_usage": true}` |
| ขั้นผู้ใช้พร้อมกัน N | 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256 | 1, 2, 4, 8, 16, 32, 64, 128, 256, 512 |
| ระยะเวลาต่อขั้น | warm-up 10 วินาที (ไม่นับ) + วัด 60 วินาที | เหมือนกัน |
| กติกาหยุด | รันจากขั้นแรกตามลำดับ หยุดเมื่อไม่ผ่าน SLO 2 ขั้นติดกัน หรือครบทุกขั้น | เหมือนกัน |
| timeout ต่อคำขอ | 60 วินาที | 60 วินาที (นับถึง chunk สุดท้าย) |
| error | HTTP ไม่ใช่ 200 · timeout · เชื่อมต่อไม่ได้ | HTTP ไม่ใช่ 200 · timeout · สตรีมขาดก่อน `[DONE]` · `completion_tokens` < 2 |
| ค่าที่วัดต่อคำขอ | `latency_ms` = `t_end` − `t_start` | `ttft_ms` = `t_first` − `t_start` · `speed_tps` = (`completion_tokens` − 1) ÷ max(`t_end` − `t_first`, 0.001) โดยเวลาเป็นวินาที |
| SLO ของ 1 ขั้น | p95 ของ `latency_ms` ≤ ค่าในไฟล์โจทย์ **และ** error rate < 1% | p95 ของ `ttft_ms` ≤ ค่าในไฟล์โจทย์ **และ** p5 ของ `speed_tps` ≥ ค่าในไฟล์โจทย์ **และ** error rate < 1% |
| แบบที่ 1 (`c1`) | 1 process บน GPU 0 · `MAX_BATCH=1` (ทีละรูป) | 1 replica บน GPU 0 · `--max-num-seqs 1` |
| แบบที่ 2 (`c2`) | 1 process บน GPU 0 · เปิด Micro-batching | 1 replica บน GPU 0 · Continuous Batching (`--max-num-seqs` ≥ 2) |
| แบบที่ 3 (`c3`) | หลาย process ทั้ง 2 GPU หลัง NGINX `least_conn` | 2 replica ทั้ง 2 GPU หลัง NGINX `least_conn` |

**นิยามที่ `hw_checker` ใช้** (คำนวณจาก `loadgen_raw.jsonl` เท่านั้น)

- คำขอที่นับของ 1 ขั้น = คำขอที่ `t_start` อยู่ในช่วงวัด [เริ่มขั้น + 10 วินาที, เริ่มขั้น + 70 วินาที) · คำขอที่เริ่มในช่วงวัดแต่จบหลังช่วงวัดยังนับ
- error rate = จำนวนคำขอที่นับและเป็น error ÷ จำนวนคำขอที่นับ × 100
- percentile แบบ nearest-rank บนคำขอที่นับและสำเร็จ: เรียงค่าน้อยไปมาก `xs` แล้ว `p(q) = xs[ceil(q × len(xs)) − 1]` · p95 ใช้ q = 0.95 · p5 ใช้ q = 0.05 · ตัวอย่าง: มี 20 ค่า → p95 คือค่าลำดับที่ ceil(0.95 × 20) = 19 · p5 คือค่าลำดับที่ ceil(0.05 × 20) = 1
- throughput = จำนวนคำขอที่นับและสำเร็จ ÷ 60 (คำขอต่อวินาที) · แทร็ก B เพิ่ม `tokens_per_s` = ผลรวม `completion_tokens` ของคำขอที่นับและสำเร็จ ÷ 60
- **ความจุ** ของ 1 แบบ = ค่า N สูงสุดในขั้นที่รันและผ่าน SLO · ไม่มีขั้นใดผ่าน = 0
- ถ้ารันขั้นเดียวกันของแบบเดียวกันมากกว่า 1 รอบ ต้องบันทึกทุกรอบ (`run` = 1, 2, …) และ `hw_checker` ใช้ **รอบแรก**
- ค่าที่รายงานใน `summary.json` ต้องต่างจากค่าที่ `hw_checker` คำนวณไม่เกิน 1% ของค่าที่ `hw_checker` คำนวณ (ความจุและจำนวน error ต้องเท่ากันพอดี)

**Failover** (ทำกับแบบที่ 3 หลังวัดความจุ)

| เรื่อง | ค่า |
|---|---|
| จำนวนผู้ใช้ | N_f = max(1, ⌊ความจุของแบบที่ 3 × 0.5⌋) |
| ระยะเวลา | 90 วินาที ไม่มี warm-up · วินาทีที่ 0 = เวลาเริ่มยิง |
| การหยุด | วินาทีที่ 30 (คลาดได้ ±2 วินาที) หยุด process ทั้งหมดของกลุ่ม GPU 1 (แทร็ก A พอร์ต `82xx` · แทร็ก B พอร์ต `8002`) และไม่เปิดกลับจนกว่าจะครบ 90 วินาที |
| การนับ | จำนวน error ของคำขอที่ `t_start` อยู่ในช่วง [0, 30) · [30, 40) · [40, 90) วินาที (คำขอที่เริ่มก่อนวินาทีที่ 30 แต่ยังไม่จบตอนหยุด upstream นับเป็นของช่วง [30, 40)) · แทร็ก B นับ `stream_broken` (สตรีมที่เริ่มแล้วขาดก่อน `[DONE]`) แยกอีก 1 ค่าต่อช่วง |
| ผ่านเมื่อ | error ของช่วง [40, 90) = 0 |
| หลักฐาน | `failover_timeline.json` · บรรทัดใน `nginx_error.log` ที่บอกว่าเชื่อมต่อ upstream ของกลุ่ม GPU 1 ไม่ได้ ภายใน 10 วินาทีหลังเวลาหยุด (คลาดได้ 1 วินาที เพราะ `error_log` ละเอียดถึงวินาที) · ใน `heartbeat.jsonl` หน่วยความจำที่ใช้ของ GPU 1 ลดลงภายใน 15 วินาทีหลังเวลาหยุด |

## ระบบหลักฐาน

![แผนภาพระบบหลักฐาน 5 กล่องเรียงจากซ้ายไปขวา: GPU machine ส่ง heartbeat ทุก 60 วินาทีให้ recorder.py ซึ่ง push ทุก 10 นาทีขึ้น evidence-live branch จากนั้น hw_checker K1 ถึง K15 ตรวจผ่าน GitHub Actions แล้วส่งรายงาน PASS หรือ FAIL ให้ Grader](image/evidence-system.jpg)
*ภาพจำลอง*

ล็อกเป็นข้อความที่แก้ได้ ระบบนี้จึงไม่ได้ทำให้ปลอมไม่ได้ แต่ทำให้ **การปลอมให้ผ่านทุกจุดตรวจยากและใช้เวลามากกว่าทำจริง** ด้วย 4 อย่าง: ข้อมูลที่ไม่รู้ล่วงหน้า (nonce · ชุดวัดผลลับ) · เวลาฝั่ง server ของ GitHub ที่ย้อนไม่ได้ · ความสอดคล้องข้ามไฟล์ · การเทียบข้ามงานของพนักงานทุกคน

### ของที่ผู้สอนแจกในวัน T0

แจกในโฟลเดอร์ [`t0_kit/`](t0_kit/) ของ repository นี้ (ชุดเดียวกันทุกคน แยกไฟล์ตามเลขข้อ · รายการไฟล์และ sha256 อยู่ใน [`t0_kit/README.md`](t0_kit/README.md)) · nonce ดูใน Google Sheet **CWN · ผลสุ่มข้อสอบ แทร็ก A + B** คอลัมน์ `nonce แทร็ก A` และ `nonce แทร็ก B` ในแถวเลขผู้สอบของตัวเอง

| ของ | ใช้ทำอะไร |
|---|---|
| nonce ของข้อ (12 ตัวอักษร) | ป้ายเครื่อง · seed · ช่อง `tag` ในทุกล็อก · `build-stamp` บนเว็บ |
| `hidden_eval/` + `manifest.csv` | วัดคุณภาพและยิงโหลด · ไฟล์ `t0_kit/hidden_eval/hidden_eval_p<เลขข้อ>_<ชื่อโจทย์>.zip` แตกแล้วได้โฟลเดอร์ `hidden_eval/` |
| `recorder.py` + ค่า sha256 | บันทึกหลักฐานเครื่องแบบเดียวกันทุกงาน **ห้ามแก้ไฟล์นี้** · รุ่น 1.0-rc1 · sha256 `954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a` |
| `log_format` ของ NGINX | ตาม [รูปแบบล็อก NGINX](#รูปแบบล็อก-nginx) |
| JSON schema ของ `predictions.jsonl` และ `loadgen_raw.jsonl` | ตาม [รูปแบบของไฟล์ผล](#รูปแบบของไฟล์ผล) |
| `hw_checker` โหมด `precheck` | **ยกเลิก ไม่แจก** · ไม่ต้องส่ง `evidence/PRECHECK.txt` · ใช้รายการ [ตรวจตัวเองก่อนส่ง](#ตรวจตัวเองก่อนส่ง) แทน |

### หลักฐาน 5 ชั้น

| ชั้น | พิสูจน์ว่า | เก็บที่ |
|---|---|---|
| 1 · เครื่อง | มีเครื่อง GPU 2 ใบจริง เปิดช่วงไหน ทำอะไรช่วงไหน และลบแล้ว | branch `evidence-live`: `evidence/live/` |
| 1b · timelapse | GPU ทำงานจริงและ loss เปลี่ยนตามเวลา ดูได้ใน 3 นาที | `evidence/live/timelapse/` |
| 1c · วิดีโอย้อนตรวจ | หน้า Billing และหน้า Instances ของ Vast.ai ตรงกับที่รายงาน | `evidence/live/vast_backcheck.mp4` |
| 2 · เทรน | โมเดลถูกเทรนบนเครื่องนั้นในช่วงนั้น | `results/train/` + Release `hw-final` |
| 3 · คุณภาพ | คำตอบของชุดวัดผลลับมาจากระบบจริงหลัง NGINX | `results/quality/` |
| 4 · Serving | ตัวเลขความจุและ Failover คำนวณซ้ำได้จากข้อมูลดิบ | `results/serving/` |
| 5 · เว็บ ทีม ทดสอบ | เว็บทำงานจริง ทีมหลายบัญชีทำงานจริง | `evidence/gif/` · `test/` · `plan/` · `agent-team/` |

### ขั้นที่ 1 · ก่อนเช่าเครื่อง (ทำบนเครื่องเรา)

1. สร้าง branch `evidence-live` แบบไม่มีประวัติร่วมกับ `main` แล้ว push 1 ครั้ง

```bash
git switch --orphan evidence-live
mkdir -p evidence/live && echo "hw-3a-k7m2qx" > evidence/live/TAG    # ใส่ป้ายเครื่องของข้อนี้
git add evidence/live/TAG && git commit -m "evidence-live: init" && git push -u origin evidence-live
git switch main
```

2. สร้าง **fine-grained token** ที่เขียนได้เฉพาะ repository นี้
   1. GitHub → รูปโปรไฟล์ → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
   2. **Token name:** `hw-evidence-3a` · **Expiration:** 7 วัน
   3. **Repository access:** **Only select repositories** → เลือก `cwn-id3-track-a` เพียง repository เดียว (ข้อแทร็ก B สร้าง token แยกอีกอัน)
   4. **Permissions** → **Repository permissions** → **Contents:** **Read and write** (ช่องอื่นไม่ต้องเปิด)
   5. กด **Generate token** แล้วคัดลอกค่า (ขึ้นต้น `github_pat_`) เก็บในไฟล์ `.env` ของเครื่องเราในชื่อ `GH_EVIDENCE_TOKEN` · **ห้าม commit ค่านี้**
3. ดาวน์โหลด [`t0_kit/recorder.py`](t0_kit/recorder.py) แล้วตรวจว่า `sha256sum recorder.py` ตรงกับค่าที่ผู้สอนประกาศ
4. เตรียม storage state ของ Playwright ที่ล็อกอิน Vast.ai แล้ว (ล็อกอินด้วยตัวเอง 1 ครั้ง) เก็บนอก repository · **ห้าม commit และห้ามคัดลอกขึ้นเครื่องที่เช่า**

### ขั้นที่ 2 · เปิดเครื่องและเปิด recorder (บนเครื่องที่เช่า)

1. เช่าเครื่องด้วยสกิล `vastai` ตั้ง label = ป้ายเครื่องของข้อนี้ แล้วเก็บผลของ `vastai show instance <id> --raw` เป็น `vast_instance_start.json` (ลบค่าของ key ที่เป็นความลับก่อน: `extra_env` · `jupyter_token` · `onstart` · `ssh_key`)
2. clone branch `evidence-live` และเปิด recorder เป็นงานแรกบนเครื่อง

```bash
export GH_EVIDENCE_TOKEN=github_pat_...        # พิมพ์ใน shell ไม่เขียนลงไฟล์ใน repository
git clone --branch evidence-live --single-branch \
  https://x-access-token:${GH_EVIDENCE_TOKEN}@github.com/<owner>/cwn-id3-track-a.git ~/evidence
mkdir -p ~/hw/results && echo setup > ~/hw/PHASE
nohup python3 recorder.py --nonce "$NONCE" --examinee 3a \
  --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE > ~/recorder.log 2>&1 &
```

3. วาง `vast_instance_start.json` ไว้ที่ `~/evidence/evidence/live/` recorder จะ push ให้เอง
4. ก่อนลบเครื่อง ให้ปิด recorder ด้วย `kill <pid ของ recorder>` (ไม่ใช้ `kill -9`) แล้วรอจน `~/recorder.log` ขึ้นบรรทัด `exit on signal ... final_push=ok` recorder จะเขียน heartbeat สุดท้ายและ push รอบสุดท้ายให้

**ข้อควรระวังบนเครื่องที่เช่า** (พบจากการทดลองของผู้สอนบน 2× RTX 3090 และ 2× RTX 4090)

- image ตระกูล `vastai/pytorch` ทำให้ `torch.cuda.is_available()` เป็น `False` บนการ์ด GeForce (`CUDA Error 804`) และวาง Python ไว้ที่ `/venv/main/bin` · ใช้ image `pytorch/pytorch:<รุ่น>-cuda12.x-cudnn9-runtime` แทน แล้วตรวจ `python3 -c "import torch;print(torch.cuda.is_available(), torch.cuda.device_count())"` ให้ได้ `True 2` ก่อนเริ่มช่วง `train`
- แทร็ก B: `pip install vllm` ดึง `transformers` รุ่น 5 มาด้วย โค้ดอ้างอิงของ LAB 2 และ LAB 3 ต้องแก้ 2 จุด: เปลี่ยน `warmup_ratio` เป็น `warmup_steps` และไม่ตั้ง `HF_HUB_OFFLINE=1` ตอนเทรน · process `VLLM::EngineCore` ค้างได้หลังปิด vLLM ให้ตรวจ `nvidia-smi` ว่า GPU ว่างก่อนเทรนหรือก่อนเปิดแบบถัดไป
- แทร็ก A: Ultralytics ถ้าใส่ `time=` จะไม่หยุดตาม `epochs` · checkpoint ของ Baseline (จบ epoch ที่ 3) ให้คัดลอกหลัง Ultralytics บันทึกไฟล์ของ epoch นั้นแล้ว · ติดตั้ง `libgl1 libglib2.0-0` ถ้า `import cv2` ล้ม
- ราคา `dph_total` ที่ค้นเจอยังไม่รวมค่า disk ที่ขอเพิ่ม

**สิ่งที่ recorder ทำ** (พนักงานไม่ต้องเขียนเอง)

| เรื่อง | ค่า |
|---|---|
| `heartbeat.jsonl` | 1 บรรทัดทุก **60 วินาที** · ทุก **5 วินาที** ในช่วง `eval` `load` `failover` |
| แต่ละบรรทัดมี | เวลา UTC · nonce · instance id และ label · GPU ทุกใบ (uuid · รุ่น · util % · หน่วยความจำที่ใช้ · กำลังไฟ · อุณหภูมิ) · `phase` · sha256 ของไฟล์ใต้ `--watch` และไฟล์ใน `evidence/live/` ที่เพิ่งเขียนหรือเปลี่ยน · `prev_hash` = sha256 ของบรรทัดก่อนหน้า (hash chain) |
| การอ่าน GPU | เรียก `/usr/bin/nvidia-smi` ด้วยพาธเต็ม และบันทึก sha256 ของ binary กับ `/proc/driver/nvidia/gpus/*/information` |
| การ push | commit และ push branch `evidence-live` ทุก **10 นาที** · push ไม่สำเร็จจะเก็บเข้าคิวแล้วลองใหม่ในรอบถัดไป |

**กติกาของ branch `evidence-live`**

- ตั้งแต่ heartbeat แรกจนถึง heartbeat สุดท้าย push ได้จากเครื่องที่เช่าเท่านั้น (โดย recorder) **ห้าม push จากเครื่องเรา**
- หลัง heartbeat สุดท้าย push จากเครื่องเราได้เฉพาะไฟล์ปิดงานใน [ขั้นที่ 7](#ขั้นที่-7--ปิดงาน)
- ห้าม force push · ห้ามแก้หรือลบบรรทัดใน `heartbeat.jsonl`

### ขั้นที่ 3 · เปลี่ยนช่วงงาน (`phase`)

ก่อนเริ่มงานแต่ละช่วงให้เขียนชื่อช่วงลงไฟล์ `~/hw/PHASE` เช่น `echo train > ~/hw/PHASE`

| `phase` | ใช้เมื่อ | ไฟล์ผลที่ต้องเขียนลง `~/hw/results/` ในช่วงนี้ |
|---|---|---|
| `setup` | ติดตั้ง · ดาวน์โหลดข้อมูล | `train/split.json` |
| `train` | เทรน (ไม่เกิน 60 นาที นับจากบรรทัดแรกถึงบรรทัดสุดท้ายของช่วงนี้) | `train/train-log.csv` · `train/val-log.csv` · `train/train-config.json` · `train/weights/` |
| `eval` | วัด validation และชุดวัดผลลับ (ไม่เกิน 60 นาที) | `train/val_predictions.jsonl` · `quality/baseline_predictions.jsonl` · `quality/predictions.jsonl` |
| `serve` | เปิดระบบ · ต่อเว็บ · ขั้น C1 | — |
| `load` | วัดความจุ 3 แบบ | `serving/loadgen_raw.jsonl` · `serving/nginx_access.log` · `serving/nginx_error.log` |
| `failover` | ทดสอบ Failover | `serving/failover_timeline.json` (และ 3 ไฟล์ของช่วง `load` ที่เขียนต่อ) |
| `teardown` | เก็บไฟล์กลับ · ก่อนลบเครื่อง | — |

- ไฟล์ผลต้องเขียนลง `~/hw/results/` **ขณะรัน** (NGINX ตั้ง `access_log` และ `error_log` ชี้มาที่โฟลเดอร์นี้) ห้ามสร้างทีหลังแล้วคัดลอกเข้า
- ไฟล์ใน `results/` ที่ commit ของ `hw-final` ต้องมี sha256 ตรงกับค่า **ล่าสุด** ของไฟล์นั้นใน `heartbeat.jsonl` · แก้ไฟล์หลังลบเครื่องแม้ 1 ไบต์ = ไม่ตรง
- weights ที่แนบใน Release ต้องอยู่ใน `~/hw/results/train/weights/` ก่อนเข้าช่วง `teardown` เพื่อให้ sha256 ถูกบันทึกใน heartbeat (K5) · โฟลเดอร์ `weights/` ไม่ต้อง commit

### ขั้นที่ 4 · timelapse ระหว่างเทรนและวัดผล

1. เปิด SSH tunnel จากเครื่องเราไปเครื่องที่เช่า แล้วเปิดหน้า **Live Training Dashboard** บนเครื่องเรา (ให้ทีม AI เขียน เก็บโค้ดที่ `app/dashboard/`) ขนาด 1280 × 720 มี 4 ช่อง

![ภาพร่างหน้า Live Training Dashboard พื้นหลังเข้ม แบ่ง 4 ช่อง: ซ้ายบน Vast.ai Instances มี 1 แถวแสดง 2x GPU ขวาบน nvidia-smi มีแถบการใช้งานของ GPU 0 และ GPU 1 ซ้ายล่างกราฟ Train loss ที่ลดลง ขวาล่างช่อง Eval progress มีแถบความคืบหน้า ตัวเลข 150 / 200 และ errors 0 และมีนาฬิกา UTC ที่มุมขวาบน](image/live-dashboard.jpg)
*ภาพจำลอง · ตัวเลขในภาพไม่ใช่ผลจริง*

| ช่อง | เนื้อหา | มาจาก |
|---|---|---|
| 1 ซ้ายบน | ภาพล่าสุดของหน้า Instances ของ Vast.ai ที่เห็นป้ายเครื่อง จำนวน GPU uptime และค่าเช่าต่อชั่วโมง | Playwright เปิด `https://cloud.vast.ai/instances/` ด้วย storage state ของตัวเอง **ฉีด CSS เบลออีเมล ยอดเงิน และ API key ก่อนจับทุกภาพ** |
| 2 ขวาบน | `nvidia-smi` ของ GPU ทั้ง 2 ใบ (util · หน่วยความจำ) อัปเดตทุก ≤ 5 วินาที | เครื่องที่เช่า ผ่าน tunnel |
| 3 ซ้ายล่าง | กราฟ train loss · val loss · ตัวชี้วัดบน validation | `train-log.csv` · `val-log.csv` |
| 4 ขวาล่าง | ช่วง `eval`: จำนวนรายการที่ตอบแล้ว ÷ ทั้งหมด · จำนวน error · จำนวนคำตอบต่อ upstream ของ `baseline_predictions.jsonl` และ `predictions.jsonl` | ไฟล์ผลบนเครื่องที่เช่า |
| มุมจอ | นาฬิกา UTC (วินาที) · nonce · sha แบบสั้นของ commit ล่าสุดใน `~/evidence` · `phase` ปัจจุบัน | — |

2. สคริปต์ Playwright จับภาพหน้า dashboard ทุก **20 วินาที** ตลอดช่วง `train` และช่วง `eval` เป็น JPEG quality 70 กว้าง 1280 px ตั้งชื่อ `train_0001.jpg`, `train_0002.jpg`, … และ `eval_0001.jpg`, …
3. หลังจับแต่ละภาพ ให้คัดลอกภาพนั้นขึ้นเครื่องที่เช่าทันที (ผ่าน `scp` หรือ tunnel) ไปที่ `~/evidence/evidence/live/timelapse/frames/` recorder จะบันทึก sha256 ของภาพลง heartbeat และ push ไปกับรอบถัดไป · ภาพที่ไปถึงช้ากว่า 60 วินาทีหลังเวลาในภาพถือว่าไม่อยู่ในโซ่
4. ช่วง `train` ไม่เกิน 60 นาที จึงมีไม่เกิน 180 ภาพ · ช่วง `eval` ไม่เกิน 60 นาที
5. รวมเป็นวิดีโอ 1 ภาพต่อวินาที บนเครื่องที่เช่าก่อนเข้าช่วง `teardown` แล้ววางที่ `~/evidence/evidence/live/timelapse/`

```bash
ffmpeg -framerate 1 -i frames/train_%04d.jpg -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p train.mp4
ffmpeg -framerate 1 -i frames/eval_%04d.jpg  -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p eval.mp4
```

**เพดานขนาดไฟล์** (`hw_checker` ตรวจ เกิน = หักคะแนนรูปแบบ ไม่ใช่ธงแดง)

| ไฟล์ | รูปแบบ | ขนาดภาพ | เพดานต่อไฟล์ | รวม |
|---|---|---|---|---|
| ภาพที่จับทุก 20 วินาที | JPEG quality 70 | กว้าง 1280 px | 150 KB | ≤ 30 MB |
| `train.mp4` · `eval.mp4` | MP4 H.264 · 1 fps | 1280 × 720 | 10 MB · ยาว ≤ 3 นาที | ≤ 20 MB |
| `vast_backcheck.mp4` | MP4 H.264 | 1280 × 720 | 10 MB · ยาว ≤ 60 วินาที | — |
| GIF ของ Test Case และฉาก GPU | GIF 10 fps | กว้าง 960 px | 3 MB · ยาว ≤ 20 วินาที | ≤ 90 MB |
| ทั้งโฟลเดอร์ `evidence/` (รวม 2 branch) | | | ไม่มีไฟล์ใดเกิน 25 MB | ≤ 200 MB |

ไฟล์ MP4 เกิน 10 MB ให้เพิ่ม `-crf` เป็น 32 หรือลดความกว้างเป็น 960 · timelapse ใช้ MP4 ไม่ใช้ GIF เพราะ GIF ใหญ่กว่าหลายเท่า · วิดีโอเป็นหลักฐานเสริม ไม่ใช้แทนล็อก

### ขั้นที่ 5 · วัดคุณภาพและ Serving

ทำตาม [การวัดคุณภาพบนชุดวัดผลลับ](#การวัดคุณภาพบนชุดวัดผลลับ) และ [การวัด Serving](#การวัด-serving) โดยเปลี่ยน `phase` ให้ตรงช่วง · ระหว่างช่วง `load` และ `failover` อัด GIF หน้า `/telemetry` ของเว็บบนเครื่องเรา (โหมด GPU) 2 ไฟล์

### ขั้นที่ 6 · ฉาก GPU 3 ไฟล์ (`evidence/gif/`)

| ไฟล์ | ช่วง | สิ่งที่ต้องเห็นในภาพ |
|---|---|---|
| `gpu-e2e.gif` | `serve` | ส่ง 10 รายการของขั้น C1 ผ่านเว็บจนได้สถานะ · `build-stamp` · หน้า `/telemetry` มี upstream ของทั้ง 2 กลุ่ม GPU สถานะ `up` |
| `gpu-load.gif` | `load` (แบบที่ 3) | หน้า `/telemetry` ขณะยิงโหลด ตัวนับของทั้ง 2 กลุ่ม GPU เพิ่มขึ้น |
| `gpu-failover.gif` | `failover` | หน้า `/telemetry` ช่วงวินาทีที่ 25–45: กลุ่ม GPU 1 เปลี่ยนเป็น `down` และกลุ่ม GPU 0 ยังรับงาน |

ทุกฉากต้องเห็น `build-stamp` ที่มุมล่าง: ป้ายเครื่อง · `AI_MODE` · รหัส commit แบบสั้น · instance id ของ Vast.ai · เวลา UTC ปัจจุบัน · `request_id` ของรายการในฉาก `gpu-e2e.gif` ต้องพบใน `nginx_access.log`

### ขั้นที่ 7 · ปิดงาน

ทำตามลำดับนี้

| ลำดับ | ทำอะไร | ทำที่ | ไฟล์ใน `evidence/live/` |
|---|---|---|---|
| 1 | `echo teardown > ~/hw/PHASE` · เก็บผลของ `vastai show instance <id> --raw` (ลบค่าลับ) | เครื่องที่เช่า | `vast_instance_end.json` |
| 2 | คัดลอก `~/hw/results/` กลับเครื่องเรา (ห้ามแก้ไฟล์) · รอ recorder push รอบสุดท้าย แล้วตรวจบน GitHub ว่า commit ล่าสุดของ `evidence-live` มี heartbeat ช่วง `teardown` | ทั้ง 2 เครื่อง | — |
| 3 | ลบเครื่องด้วยสกิล `vastai` แล้วเก็บผลของ `vastai show instances` พร้อมเวลา UTC บรรทัดแรก | เครื่องเรา | `instances_empty.txt` |
| 4 | **ภายใน 60 นาทีหลังลบเครื่อง** อัดวิดีโอต่อเนื่อง 1 ไฟล์ด้วย Playwright (storage state ของตัวเอง · เบลออีเมล ยอดเงินคงเหลือ และ API key): หน้า **Billing** ที่เห็นรายการของ instance ป้ายเครื่องของข้อนี้ (เวลาเริ่ม เวลาจบ ยอด) → หน้า **Instances** ที่ว่าง · มุมจอมีนาฬิกา UTC และ nonce | เครื่องเรา | `vast_backcheck.mp4` |
| 5 | export รายการค่าใช้จ่ายจากหน้า Billing เป็น CSV **หลังลบเครื่อง 1–24 ชั่วโมง** (บิลของ Vast.ai ออกช้า) | เครื่องเรา | `vast_billing.csv` |
| 6 | push ไฟล์ของลำดับ 3–5 ขึ้น `evidence-live` จากเครื่องเรา (commit ปิดงาน แก้ไฟล์อื่นไม่ได้) | เครื่องเรา | — |
| 7 | ลบ fine-grained token: GitHub → **Settings** → **Developer settings** → **Fine-grained tokens** → `hw-evidence-3a` → **Delete** | เครื่องเรา | — |
| 8 | เขียน `results/cost.md` จากแถวของ instance นี้ใน `vast_billing.csv` (GPU · disk · รับส่งข้อมูล · รวม) | เครื่องเรา | — |
| 9 | ติด tag และสร้าง Release: `git tag hw-final && git push origin main hw-final` แล้ว `gh release create hw-final <ไฟล์ weights> --title hw-final --notes "weights"` | เครื่องเรา | — |

ชื่อ asset ของ Release: แทร็ก A `best.pt` (และ `baseline.pt` เมื่อ Baseline ของโจทย์เป็น checkpoint) · แทร็ก B `adapter.tar.gz` (โฟลเดอร์ LoRA adapter)

### รูปแบบล็อก NGINX

ใช้ทั้งโหมด GPU และโหมดจำลอง · ช่องสุดท้ายเป็นป้ายเครื่องของข้อนี้ (ข้อความตายตัวใน `nginx.conf`)

```nginx
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-3a-k7m2qx';
access_log /root/hw/results/serving/nginx_access.log hw;
error_log  /root/hw/results/serving/nginx_error.log warn;
add_header X-Request-Id $request_id always;
add_header X-Upstream   $upstream_addr always;
client_max_body_size 32m;                      # ภาพ 5 MB เมื่อเข้ารหัส base64 ใหญ่กว่าค่าเริ่มต้น 1 MB ของ NGINX
```

- ผู้เรียก (Dispatcher · สคริปต์วัดผล · `loadgen`) อ่าน `X-Request-Id` และ `X-Upstream` จากคำตอบ แล้วบันทึกลงไฟล์ผลตามที่ได้รับ ไม่สร้างเอง
- ไฟล์ล็อกเป็นไฟล์เดียวต่อเนื่องตั้งแต่คำขอแรกที่ผ่าน NGINX ถึงจบช่วง `failover` ห้ามตัด ห้ามหมุนไฟล์ · เปิด NGINX ตั้งแต่ช่วง `eval` ได้ (ขั้น M3 และ C2 ยิงผ่าน NGINX ก่อนขั้น C1)
- ไฟล์ `nginx.conf` · `nginx_c1.conf` · `nginx_c2.conf` ที่ commit **ห้ามมีค่า API key จริง** ให้เก็บค่าไว้ในไฟล์แยกที่ `include` เข้ามาและไม่ commit หรือแทนค่าด้วย `<AI_API_KEY>` ก่อน commit
- `loadgen_raw.jsonl` · `nginx_access.log` · `nginx_error.log` ที่ใหญ่เกิน 50 MB ให้บีบอัดเป็น `.gz` ก่อน commit (GitHub ไม่รับไฟล์เกิน 100 MB) · sha256 ใน heartbeat ยังเป็นของไฟล์ก่อนบีบอัด
- upstream ทุกตัวต้องเป็น `127.0.0.1:<พอร์ตตามตาราง 2 แทร็ก>` · ห้ามมี upstream นอกเครื่อง

### schema ของ predictions.jsonl

ใช้กับ `baseline_predictions.jsonl` · `predictions.jsonl` · `val_predictions.jsonl` · 1 บรรทัดเป็น JSON 1 ก้อน

| ช่อง | ชนิด | ค่า |
|---|---|---|
| `tag` | string | ป้ายเครื่องของข้อนี้ |
| `id` | string | `id` จาก `manifest.csv` (ของ validation ใช้ `id` ใน `split.json`) |
| `model` | string | `baseline` หรือ `trained` |
| `request_id` | string | ค่า `X-Request-Id` 32 ตัวอักษรฐาน 16 |
| `x_upstream` | string | ค่า `X-Upstream` เช่น `127.0.0.1:8201` |
| `t_send` · `t_recv` | string | เวลา UTC รูปแบบ ISO 8601 ละเอียดถึงมิลลิวินาที เช่น `2026-12-20T08:15:30.123Z` |
| `status` | integer | รหัส HTTP (0 เมื่อเชื่อมต่อไม่ได้หรือ timeout) |
| `raw` | object | คำตอบดิบของโมเดล ตามแทร็ก (ตารางถัดไป) |
| `answer` | object หรือ `null` | คำตอบที่แปลงแล้ว ตาม schema ในไฟล์โจทย์ |
| `truth` | object | มีเฉพาะใน `val_predictions.jsonl` (เฉลยจาก Dataset สาธารณะ รูปแบบเดียวกับ `answer`) |
| `error` | string หรือ `null` | ข้อความสาเหตุเมื่อไม่สำเร็จ |

| แทร็ก | ช่องใน `raw` |
|---|---|
| A | `boxes`: รายการของ `{"cls": ชื่อคลาส, "conf": 0–1 ทศนิยม 4 ตำแหน่ง, "xyxy": [x1, y1, x2, y2] พิกเซลของภาพต้นฉบับ}` **ทุกกรอบที่ `conf` ≥ 0.10** · `conf_threshold`: ค่าเดียวที่พนักงานเลือกและใช้ตลอด (0.10–0.90) · `imgsz` · `answer` ต้องนับจากกรอบที่ `conf` ≥ `conf_threshold` เท่านั้น |
| B | `text`: ข้อความเต็มที่โมเดลตอบ · `logprobs`: รายการของ `{"token": "...", "logprob": −x}` (top 1) ของ token ที่ประกอบเป็นค่าของช่องคำตอบหลักตามลำดับ · `completion_tokens` · เรียก vLLM ด้วย `logprobs: true` และ `top_logprobs: 1` |

ตัวอย่าง 1 บรรทัดของแทร็ก A (ขึ้นบรรทัดใหม่เพื่อให้อ่านง่าย ในไฟล์จริงอยู่บรรทัดเดียว)

```json
{"tag": "hw-3a-k7m2qx", "id": "f3a91c0d", "model": "trained", "request_id": "5b1e0c7a9d2f4e6b8a1c3d5e7f901234",
 "x_upstream": "127.0.0.1:8201", "t_send": "2026-12-20T08:15:30.123Z", "t_recv": "2026-12-20T08:15:30.171Z", "status": 200,
 "raw": {"boxes": [{"cls": "car", "conf": 0.9134, "xyxy": [12, 40, 118, 96]}, {"cls": "truck", "conf": 0.2210, "xyxy": [300, 210, 420, 330]}],
         "conf_threshold": 0.25, "imgsz": 640},
 "answer": {"car": 1, "bus": 0, "truck": 0}, "error": null}
```

## ข้อกำหนดของเว็บเพื่อการตรวจ

ชุดทดสอบ Playwright ของผู้สอน (ค่าทดสอบไม่เปิดเผย) รันใน GitHub Actions ของ repository ตรวจ กับเว็บโหมดจำลองของแต่ละ repository · เว็บจึงต้องทำตามข้อกำหนดนี้ทุกข้อ ใส่ข้อกำหนดนี้ใน `docs/DESIGN.md`

### 1 · การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ต้องตอบ 200 พร้อม `{"status":"ok"}` ภายใน **600 วินาที** โดยไม่ต้องแก้ไฟล์ใด
- ค่าใน `.env.example` เป็นโหมดจำลอง: `AI_MODE=mock` · `ENABLE_TEST_API=1` · `TEST_KEY=hw-test-key` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `STUDENT_TAG=<ป้ายเครื่องของข้อนี้>`
- service ใน `docker-compose.yml` ต้องใช้ชื่อ: `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`
- NGINX ของโหมดจำลองใช้ `least_conn` + Failover และ [รูปแบบล็อก NGINX](#รูปแบบล็อก-nginx) เขียนล็อกที่ `hw/app/logs/nginx_access.log` (mount ออกมานอก container)
- ชุดขนาด 30 รายการต้องได้สถานะสุดท้ายครบภายใน 60 วินาที

### 2 · บัญชีทดสอบ

รหัสผ่านของทุกบัญชีคือ `Hw-test-pass` (ใช้ได้เฉพาะโหมดจำลอง)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน |
|---|---|---|
| `staff1` | ผู้ส่งงาน | `U1` |
| `staff2` | ผู้ส่งงาน | `U2` |
| `reviewer1` | ผู้ตรวจทาน | ทุกหน่วยงาน |
| `admin1` | ผู้ดูแลระบบ | — |

### 3 · ตัวประมวลผลจำลองและ API สำหรับทดสอบ

- `mock-ai-0` และ `mock-ai-1` ใช้ API contract เดียวกับฝั่ง GPU · ผลของโมเดลมาจาก **ชื่อไฟล์หรือข้อความนำหน้า** ตามหัวข้อ "รูปแบบจำลอง" ในไฟล์โจทย์ · ใช้เวลา `MOCK_DELAY_MS` มิลลิวินาทีต่อรายการ
- ชื่อไฟล์มีข้อความต่อท้ายรูปแบบได้ เช่น `_a` ก่อนนามสกุลไฟล์
- รายการที่ชื่อไฟล์หรือข้อความมีคำว่า `poison` → mock ตอบ HTTP 500 ทุกครั้ง · มีคำว่า `fail2` → mock ตอบ HTTP 500 ใน 2 ครั้งแรกของรายการนั้น แล้วตอบปกติในครั้งที่ 3 (ใช้ทดสอบ G5)
- API ทดสอบ (เปิดเมื่อ `ENABLE_TEST_API=1` · ต้องมี header `X-Test-Key: hw-test-key`)

| API | ผล |
|---|---|
| `POST /api/test/reset` | ล้างรายการ ผล และรายงานทั้งหมด คงบัญชีผู้ใช้ · ตั้ง Dispatcher เป็นทำงาน · ตั้งเลข `data-seq` กลับเป็น 0 |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุดหรือเปิด Dispatcher (ใช้ทดสอบ G4 และ G6: หยุด → ส่งชุด → เปิด) |

### 4 · หน้าเว็บและ data-testid

| หน้า | เส้นทาง | `data-testid` ที่ต้องมี |
|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | `submit-files` (input type=file เลือกหลายไฟล์) **หรือ** `submit-text` (textarea 1 บรรทัดต่อ 1 ข้อความ) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` |
| ผล | `/results` | `result-row` (1 แถวต่อ 1 รายการ) · ในแถวมีปุ่ม `override-open` (เห็นเฉพาะผู้มีสิทธิ์) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select) · `override-reason` · `override-submit` · `override-error` |
| รายงานรายวัน | `/report` | `report-date` (input type=date) · `report-row` (1 แถวต่อ 1 หน่วยงาน) · `report-export-csv` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` (จำนวนรายการปกติที่ `QUEUED` + `PROCESSING`) · `upstream-row` (1 แถวต่อ 1 upstream) |
| ทุกหน้า | — | `build-stamp` ท้ายหน้า แสดง `STUDENT_TAG` · `AI_MODE` · รหัส commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์ (โหมด GPU แสดง instance id ของ Vast.ai ด้วย) |

| องค์ประกอบ | แอตทริบิวต์ที่ต้องมี |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์ หรือลำดับของข้อความในชุด เริ่มที่ 1) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` · `data-seq` (เลขลำดับที่ Dispatcher หยิบครั้งแรก เริ่มที่ 1 เพิ่มทีละ 1 ทั้งระบบ · ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` |
| `report-row` | `data-unit` · `data-ok-rate` (เช่น `90.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` (ค่าเดียวกับ `X-Upstream`) · `data-state` (`up` หรือ `down`: `down` เมื่อคำขอล่าสุดที่ส่งไป upstream นี้ล้มเหลว หรือไม่มีคำตอบจาก upstream นี้ใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี) · `data-count` (จำนวนคำตอบที่ได้จาก upstream นี้ตั้งแต่ reset) |

- หน้า `/results` แสดงทุกรายการที่ผู้ใช้มีสิทธิ์เห็นในหน้าเดียว **ไม่แบ่งหน้า** (อย่างน้อย 300 แถว) รายการใหม่อยู่บน
- หน้า `/report` เปิดมาเป็นวันนี้ตามเวลา Asia/Bangkok · `total` คือจำนวนรายการที่ได้สถานะสุดท้ายแล้ว (`OK` + `WARN` + `ALERT` + `INVALID` + `ERROR`)
- คำขอที่ถูกปฏิเสธต้องแสดงข้อความใน `submit-error` หรือ `override-error` และ **ไม่บันทึกรายการใดในชุดนั้น** · การปฏิเสธตาม G6 ต้องตอบ HTTP 429 พร้อม `Retry-After` ที่ API ส่งชุด
- ผู้ใช้ที่ไม่มีสิทธิ์เข้าหน้าใด ต้องถูกพากลับ `/login` หรือได้รหัส 403

### 5 · สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน · K14)

| รหัส | ทดสอบอะไร | กติกา | คะแนน |
|---|---|---|---|
| V1 | เปิดระบบได้ · `/api/health` · ล็อกอินครบ 4 บัญชี · รหัสผิดเข้าไม่ได้ · รายการปกติได้ `OK` | — | 1 |
| V2 · V3 · V4 · V5 | กติกาเฉพาะของโจทย์ที่ค่าขอบ 3 จุดตามตารางในไฟล์โจทย์ | R1 · R2 · R3 · R4 | ข้อละ 2 |
| V6 | รายการที่เข้าหลายเงื่อนไขได้สถานะตามลำดับ | G7 | 1 |
| V7 | ขนาดชุด 30 และ 31 · ขนาดรายการพอดีขีดจำกัดและเกิน | G1 · G2 | 1 |
| V8 | ชุดด่วน 5 รายการรับ · 6 รายการปฏิเสธ · `data-urgent` ถูก | G3 | 1 |
| V9 | หยุด Dispatcher → ส่งปกติ 10 และด่วน 5 + 5 → เปิด → ตรวจ `data-seq` ว่าไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ และด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3 | G4 | 1 |
| V10 | `fail2` ได้ผลปกติ `data-attempts` = 3 · `poison` ได้ `ERROR` `data-attempts` = 3 · รายการอื่นในชุดได้ผลครบ | G5 | 1 |
| V11 | หยุด Dispatcher → ค้าง 200 รับ · รายการที่ 201 ได้ 429 + `Retry-After: 60` · ชุดด่วนยังรับ | G6 | 1 |
| V12 | การแก้ผล: สิทธิ์ · เหตุผล 9 · 10 · 11 ตัวอักษร · สถานะเดิมยังอยู่ | G8 | 1 |
| V13 | อัตราปกติและสีแดงที่ค่าขอบ 3 จุด · ไม่นับ `INVALID` · เปลี่ยนตามการแก้ผล (1) · ไฟล์ CSV คอลัมน์ถูกและตัวเลขตรงกับ `report-row` (1) | G9 · G10 · G11 | 2 |
| V14 | `staff2` ไม่เห็นรายการของ `U1` · `admin1` ส่งงานและแก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 |
| V15 | ส่ง 30 รายการ → `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ และ `nginx_access.log` มี upstream 2 ที่อยู่ | — | 1 |
| V16 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → ได้สถานะสุดท้ายที่ไม่ใช่ `ERROR` ครบ 20 | — | 1 |
| V17 | เปิดเว็บด้วย `BUG_MODE=1` แล้วชุดทดสอบของผู้สอนไม่ผ่านอย่างน้อย 3 กติกา (ในกลุ่ม R1–R4 และ G3–G6) | — | 1 |

V2–V5: ถูกครบ 3 จุดได้ 2 · ผิด 1 จุดได้ 1 · ผิดตั้งแต่ 2 จุดได้ 0 · V13: ได้ส่วนละ 1 ตามวงเล็บในแถว · ข้ออื่นได้คะแนนเมื่อผ่านทุกเงื่อนไขในแถว ไม่ผ่านเงื่อนไขใดได้ 0

## รูปแบบของไฟล์ผล

**`submission.json`** — `examinee` (เลขผู้สอบ จำนวนเต็ม เช่น `3`) · `employee_id` · `full_name` · `problem` (1–10) · `track` (`A`/`B`) · `tag` · `hw_final_commit`

**`results/train/split.json`** — `train` และ `val` แต่ละค่าเป็นรายการของ `{"id", "sha256"}` (ภาพ: sha256 ของไฟล์ภาพ · ข้อความ: sha256 ของข้อความ UTF-8 หลังตัดช่องว่างหัวท้าย) · จำนวนต้องเท่ากับที่ไฟล์โจทย์กำหนด

**`results/train/train-config.json`** — `tag` · `base_model` · `method` (`finetune` · `lora` · `qlora`) · `seed` · `epochs` · `batch_size` · `learning_rate` · `image_size` (ถ้ามี) · `lora_rank` (ถ้ามี) · `gpus` (1 หรือ 2) · `conf_threshold` (แทร็ก A) · `selected_checkpoint` (เลือกจาก validation เท่านั้น)

**`results/train/train-log.csv`** — 1 บรรทัดต่อ 1 optimizer step: `tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb`

**`results/train/val-log.csv`** — 1 บรรทัดต่อ 1 epoch: `tag,ts_utc,epoch,step,val_loss,val_metric` (`val_metric` = ตัวชี้วัดหลักของโจทย์บน validation หรือ mAP50 สำหรับแทร็ก A ระหว่างเทรน)

**`results/train/model-card.json`** — `tag` · `base_model` · `train_seconds` · `best_epoch` · `files` (รายการของ `name` · `sha256` · `bytes` ของทุก asset ใน Release)

**`results/serving/loadgen_raw.jsonl`** — 1 บรรทัดต่อ 1 คำขอ ทุกคำขอที่ `loadgen` ส่ง (รวม warm-up และ error)

| ช่อง | ค่า |
|---|---|
| `tag` · `request_id` · `x_upstream` · `status` · `error` | ความหมายเดียวกับ `predictions.jsonl` · คำขอที่ไม่ได้ header กลับมาให้ `request_id` และ `x_upstream` เป็น `null` |
| `config` | `c1` · `c2` · `c3` · `failover` |
| `n` | จำนวนผู้ใช้พร้อมกันของขั้นนั้น |
| `run` | เลขรอบของขั้นนั้น เริ่มที่ 1 |
| `user` · `item_id` | เลขผู้ใช้จำลอง (เริ่มที่ 0) · `id` ของรายการที่ส่ง |
| `level_start` | เวลา UTC ที่เริ่มขั้น (ก่อน warm-up) |
| `t_start` · `t_first` · `t_end` | เวลา UTC ละเอียดถึงมิลลิวินาที: ส่ง · byte แรกของคำตอบ (แทร็ก B: chunk แรกที่มีข้อความคำตอบ ไม่นับ chunk เปิดที่ `content` ว่าง) · จบ (`null` เมื่อไม่เกิด) |
| `completion_tokens` · `stream_broken` | เฉพาะแทร็ก B |

**`results/serving/summary.json`** — ค่าที่พนักงานรายงาน

| key | ค่า |
|---|---|
| `slo` | ค่า SLO ของโจทย์ที่ใช้ |
| `c1` · `c2` · `c3` | `capacity` และ `levels`: รายการของ `n` · `run` · `requests` · `error_rate_pct` · `throughput_rps` · `pass` · แทร็ก A: `p95_ms` · แทร็ก B: `ttft_p95_ms` · `speed_p5_tps` · `tokens_per_s` |
| `failover` | `n_users` · `errors_0_30` · `errors_30_40` · `errors_40_90` · `pass` · แทร็ก B เพิ่ม `stream_broken_0_30` · `stream_broken_30_40` · `stream_broken_40_90` |

**`results/serving/failover_timeline.json`** — `tag` · `t0_utc` (เริ่มยิง) · `stop_utc` (หยุด upstream) · `restart_utc` (เปิดกลับ) · `stopped_upstreams` (รายการที่อยู่) · `n_users`

**`results/cost.md`** — ตาราง: instance id · ป้ายเครื่อง · รุ่น GPU · ราคาต่อชั่วโมง · เวลาเริ่มและจบ (UTC) · ค่า GPU · ค่า disk · ค่ารับส่งข้อมูล · **ยอดรวม (USD ทศนิยม 2–4 ตำแหน่ง)** · เครื่องที่เปิดไม่ขึ้นหรือลบทิ้งระหว่างทางให้แยกแถว

**`plan/blocks.json`** — รายการบล็อก แต่ละบล็อกมี `id` · `title` · `size` (`S`/`M`/`L`) · `depends_on` · `skill` · `output` · `done`

## โครงของ repository ที่ส่ง

```text
cwn-id<เลขผู้สอบ>-track-<a|b>/   branch main (tag hw-final) · 1 repository ต่อ 1 ข้อ
├── README.md       ชื่อ-นามสกุล · รหัสพนักงาน · ข้อแทร็ก A และแทร็ก B
├── submission.json
└── hw/
    ├── PROMPTS.md · DELIVERY.md
    ├── docs/        USER-STORIES · REQUIREMENTS · DESIGN · TEST-DATA · BUGS-SECRET
    ├── plan/        blocks.json · PLAN.md · REPORT.md · dag.png · gantt-plan.png · gantt-actual.png
    ├── agent-team/  board.md · state.json · ledger.jsonl
    ├── app/         docker-compose.yml · .env.example · web/ · nginx/ · mock-ai/ · dashboard/ · logs/
    │                ai/  train/ · serve/ · eval/ · loadgen/
    ├── results/     answers/ · cost.md · deploy/E2E.md
    │                train/    DATA-CARD.md · split.json · train-config.json · train-log.csv · val-log.csv
    │                          curves.png · model-card.json · val_predictions.jsonl · COMPARE.md
    │                quality/  manifest.csv · baseline_predictions.jsonl · predictions.jsonl
    │                serving/  loadgen_raw.jsonl · nginx_access.log · nginx_error.log · nginx.conf
    │                          nginx_c1.conf · nginx_c2.conf · failover_timeline.json · summary.json · SERVING.md
    ├── evidence/    gif/ (gpu-e2e.gif · gpu-load.gif · gpu-failover.gif · TC-*.gif)
    └── test/        CHARTERS · EXPLORATION · TEST-PLAN · PLAN-REVIEW · TEST-REPORT · BUG-HUNT · e2e/ · evidence/

branch evidence-live (ไม่มีประวัติร่วมกับ main)
└── evidence/live/   TAG · heartbeat.jsonl · vast_instance_start.json · vast_instance_end.json
                     instances_empty.txt · vast_billing.csv · vast_backcheck.mp4
                     timelapse/  frames/train_0001.jpg … · frames/eval_0001.jpg … · train.mp4 · eval.mp4

Release hw-final     แทร็ก A: best.pt (· baseline.pt) · แทร็ก B: adapter.tar.gz
```

พนักงาน 1 คนมี repository ตามโครงนี้ 2 ชุด: ชุดของข้อแทร็ก A และชุดของข้อแทร็ก B · แต่ละชุดมี `hw/` · branch `evidence-live` · tag และ Release `hw-final` ของตัวเอง

## สิ่งที่ hw_checker ตรวจ (K1–K15)

| รหัส | ตรวจอะไร | `FAIL` (ธงแดง) เมื่อ |
|---|---|---|
| K1 | sha256 ของ `recorder.py` ที่บันทึกใน heartbeat ตรงกับของผู้สอน · hash chain ของ `heartbeat.jsonl` ไม่ขาด | ไม่ตรง / โซ่ขาด |
| K2 | nonce ของข้อนั้นอยู่ใน label ของเครื่อง · `seed` = สูตร · ช่อง `tag` ของทุกบรรทัดในทุกล็อก · `STUDENT_TAG` | ไม่มี / เป็นของงานอื่น |
| K3 | เวลา push ฝั่ง server ของ `evidence-live` ตั้งแต่ heartbeat แรกถึงสุดท้าย ห่างกันไม่เกิน **15 นาที** ทุกช่วง และแต่ละ push มี heartbeat ที่เวลาไม่ช้ากว่าเวลา push เกิน 15 นาที | มีช่วงห่างเกิน 15 นาที / push ก้อนเดียวตอนท้าย |
| K4 | GPU uuid 2 ค่าคงที่ตลอด · ช่วง `train`: GPU อย่างน้อย 1 ใบมีมัธยฐานของ util ≥ 30% · ช่วง `eval` และ `load`: GPU ทั้ง 2 ใบมีหน่วยความจำที่ใช้ ≥ 500 MB และมี util > 0% อย่างน้อย 1 บรรทัดต่อใบ | uuid เปลี่ยน / มีใบเดียว / ช่วงงานแต่ GPU ว่าง |
| K5 | `ts_utc` ทุกบรรทัดของ `train-log.csv` อยู่ในช่วง `train` · ช่วง `train` ≤ 60 นาที · sha256 ของทุก asset ใน Release ปรากฏใน heartbeat ก่อนช่วง `teardown` | เทรนนอกช่วง / เกิน 60 นาที / hash ไม่เคยปรากฏ |
| K6 | `split.json` ไม่มีรายการซ้ำกับชุดวัดผลลับและไม่มีรายการจาก split ที่ห้าม (ตัดสินจาก sha256 ของไฟล์ภาพ หรือข้อความหลัง normalize ที่ตรงกันทั้งข้อความ · ความคล้ายแบบ perceptual hash หรือ n-gram เป็นเพียงคำเตือน ไม่เป็นธงแดง) | มีรายการที่ตรงกัน |
| K7 | ทุก `request_id` ใน `predictions.jsonl` · `baseline_predictions.jsonl` · `loadgen_raw.jsonl` พบใน `nginx_access.log` 1 : 1 · `x_upstream` ตรงกับ `$upstream_addr` (เมื่อ NGINX ลองซ้ำช่วง Failover ค่าจะมีหลายที่อยู่คั่นด้วยจุลภาค ให้บันทึกตามที่ได้รับ ทุกที่อยู่ต้องเป็นพอร์ตตามตาราง 2 แทร็ก) · \|เวลาจบฝั่งผู้เรียก − `$msec`\| ≤ **2.0 วินาที** | มีคำขอที่ NGINX ไม่เคยเห็น |
| K8 | `$upstream_addr` ทุกบรรทัดเป็น `127.0.0.1` พอร์ตตามตาราง 2 แทร็ก · ในช่วง `eval` และแบบที่ 3 แต่ละกลุ่ม GPU ได้ ≥ 20% ของคำขอ | มี host ภายนอก / กลุ่ม GPU เดียว |
| K9 | ไฟล์ predictions ครบตาม `manifest.csv` และตรง schema · `answer` คำนวณซ้ำจาก `raw` ได้ตรง · `conf` และ `logprobs` ไม่เป็นค่าคงที่ · คะแนนบนเฉลยลับของ `trained` เทียบ `baseline` | ไม่ครบ / `raw` กับ `answer` ไม่ตรง / ไม่มี logprobs / `trained` ไม่ดีกว่า `baseline` |
| K10 | คำนวณ p95 · throughput · error · ความจุ · error ของ Failover ใหม่จาก `loadgen_raw.jsonl` เทียบ `summary.json` | ต่างเกิน 1% |
| K11 | `nginx_error.log` · `failover_timeline.json` · heartbeat สอดคล้องกันตามตาราง Failover | ไม่มีเหตุการณ์ / เวลาไม่ตรง |
| K12 | ยอดรวมใน `cost.md` ต่างจากแถวของ instance ใน `vast_billing.csv` ไม่เกิน **1%** · เวลาใน `instances_empty.txt` หลัง heartbeat สุดท้าย (ส่วนต่างกับ ราคาต่อชั่วโมง × ช่วงเวลาใน heartbeat เกิน 20% เป็นเพียงคำเตือน) | ต่างเกิน 1% / ไม่มีหลักฐานลบ |
| K13 | เทียบข้ามงานของพนักงานทุกคนในเทอมเดียวกัน: instance id · GPU uuid ที่ช่วงเวลาซ้อนกัน · sha256 ของ weights · รูปแบบของ latency ใน `loadgen_raw.jsonl` และ `nginx_access.log` | ซ้ำหรือคล้ายผิดปกติ |
| K14 | ผลชุดทดสอบเว็บโหมดจำลองของผู้สอนใน GitHub Actions (V1–V17) | — (ให้คะแนนตามรายการ) |
| K15 | sha256 ของทุกภาพ timelapse อยู่ใน heartbeat · เวลาเรียงต่อเนื่อง ห่างกัน 20 วินาที (คลาดได้ ±5 วินาที) อยู่ในช่วง `train` / `eval` · ผู้ตรวจสุ่ม 3 ภาพเทียบ loss และ util กับ `train-log.csv` และ heartbeat | ภาพไม่อยู่ในโซ่ / ตัวเลขในภาพไม่ตรงล็อก |

## เกณฑ์คะแนน (100 คะแนน)

- ทุกแถวได้ **เต็ม** หรือ **0** ตามเงื่อนไข ยกเว้นแถวที่เขียนคะแนนกลางไว้ · "ดูด้วยตา" = ผู้ตรวจเปิดไฟล์แล้วตรวจตามเงื่อนไขในแถว
- คะแนนที่ขึ้นกับ **ตัวเลขดี** มี 4 คะแนน: C2b (2) · C2c (1) · C4c (1) · ที่เหลือให้กับการทำครบ การวัดถูก และการรายงานตรงกับข้อมูลดิบ
- แถวที่ตรวจด้วยรหัส K: ได้เต็มเมื่อรหัสนั้น `PASS` ในส่วนที่ระบุ · ไฟล์ที่ต้องใช้ตรวจไม่มี = 0

### A · Requirement และ Design (10)

| รหัส | คะแนน | ได้เต็มเมื่อ | ได้ 0 เมื่อ | ตรวจด้วย |
|---|---|---|---|---|
| A1 | 2 | `USER-STORIES.md` มี ≥ 15 เรื่อง ทุกเรื่องมี Must / Should / Could และผู้ใช้ในเรื่องเป็น 1 ใน 3 บทบาทของโจทย์ | น้อยกว่า 15 เรื่อง หรือมีเรื่องที่ไม่มีลำดับความสำคัญ | ดูด้วยตา |
| A2a | 2 | BR มี G1–G12 และ R1–R4 ครบ 16 ข้อ และกติกาที่มีตัวเลขทุกข้อมีค่าขอบ 3 จุดที่ตรงกับโจทย์ | ขาดกติกาใด หรือค่าขอบใดไม่ตรงกับโจทย์ | ดูด้วยตา |
| A2b | 1 | NFR ≥ 6 ข้อ และมีค่า SLO กับเกณฑ์คุณภาพของโจทย์เป็นตัวเลขเดียวกับไฟล์โจทย์ | NFR น้อยกว่า 6 หรือตัวเลขไม่ตรง | ดูด้วยตา |
| A2c | 1 | มีตาราง User Story → Requirement และทุกเรื่องที่เป็น Must มี Requirement ≥ 1 ข้อ | ไม่มีตาราง หรือมีเรื่อง Must ที่ไม่มี Requirement | ดูด้วยตา |
| A3a | 1 | `DESIGN.md` มี Mermaid 4 ภาพ (Architecture · ER · Sequence · State) ที่ GitHub แสดงผลได้ | ขาดภาพใด หรือแสดงผลไม่ได้ | ดูด้วยตา |
| A3b | 1 | มี API contract ของ Dispatcher ↔ NGINX และการออกแบบ Outbox / Dispatcher ที่ระบุวิธีทำ G3 · G4 · G5 · G6 ครบ 4 ข้อ | ขาดข้อใด | ดูด้วยตา |
| A3c | 1 | มี [ข้อกำหนดของเว็บเพื่อการตรวจ](#ข้อกำหนดของเว็บเพื่อการตรวจ) ครบ 5 ส่วน | ขาดส่วนใด | ดูด้วยตา |
| A4 | 1 | `TEST-DATA.md` มีข้อมูลของค่าขอบทุกจุดของ R1–R4 · `BUGS-SECRET.md` ระบุ 3 กติกาที่ผิดพร้อมค่าขอบที่ผิด | ขาดไฟล์ใด หรือบั๊กน้อยกว่า 3 | ดูด้วยตา |

### B · Planning และ Build (8)

| รหัส | คะแนน | ได้เต็มเมื่อ | ได้ 0 เมื่อ | ตรวจด้วย |
|---|---|---|---|---|
| B1 | 3 | `blocks.json` มี 10–14 บล็อก ครบทุก field · ≥ 4 สกิล · `review` ≥ 1 · `depends_on` ไม่วนเป็นวง | ผิดเงื่อนไขใด | ดูด้วยตา |
| B2 | 2 | มี `PLAN.md` · `dag.png` · `gantt-plan.png` · ระบุบล็อกที่เสี่ยงที่สุดพร้อมเหตุผล · มี What-if 1 กรณี | ขาดข้อใด | ดูด้วยตา |
| B3a | 2 | `REPORT.md` มีเวลาตามแผน เวลาจริง จำนวนรอบ และ token ของทุกบล็อก · มี `gantt-actual.png` · อธิบายบล็อกที่คลาดจากแผนมากที่สุด | ขาดข้อใด | ดูด้วยตา |
| B3b | 1 | `agent-team/` มี `board.md` · `state.json` · `ledger.jsonl` และรหัสบล็อกใน `state.json` ตรงกับ `blocks.json` | ขาดไฟล์ใด หรือรหัสบล็อกไม่ตรง | ดูด้วยตา |

### M · Model Training (14)

| รหัส | คะแนน | ได้เต็มเมื่อ | ได้ 0 เมื่อ | ตรวจด้วย |
|---|---|---|---|---|
| M1a | 1 | `DATA-CARD.md` มีจำนวนรายการของ train และ validation แยกตามคลาสหรือช่อง และจำนวนรวมเท่ากับที่ไฟล์โจทย์กำหนด | ไม่มี หรือจำนวนไม่ตรง | ดูด้วยตา |
| M1b | 1 | `split.json` ครบ และ K6 `PASS` | K6 `FAIL` หรือไม่มีไฟล์ | K6 |
| M2a | 3 | K5 `PASS` ครบ 3 เงื่อนไข (เวลาอยู่ในช่วง `train` · ≤ 60 นาที · sha256 ของ weights อยู่ใน heartbeat) | K5 `FAIL` | K5 |
| M2b | 1 | `seed` ตรงสูตร และช่อง `tag` ถูกในทุกบรรทัดของ `train-log.csv` · `val-log.csv` | K2 `FAIL` ในส่วนนี้ | K2 |
| M2c | 1 | มี `train.mp4` และ `eval.mp4` และ K15 `PASS` | K15 `FAIL` หรือไม่มีไฟล์ | K15 + ดูด้วยตา 3 ภาพ |
| M3a | 2 | `baseline_predictions.jsonl` และ `predictions.jsonl` มี 1 บรรทัดต่อ 1 `id` ครบตาม `manifest.csv` และตรง schema | ขาด `id` ใด ซ้ำ หรือผิด schema | K9 |
| M3b | 2 | `answer` ของทุกบรรทัดคำนวณซ้ำจาก `raw` ได้ตรง · มี `conf` (แทร็ก A) หรือ `logprobs` (แทร็ก B) ทุกบรรทัดที่ไม่ใช่ error | มีบรรทัดที่ไม่ตรง หรือไม่มี `conf` / `logprobs` | K9 |
| M4a | 1 | ตัวชี้วัดหลักบน validation ใน `COMPARE.md` (ทั้ง Baseline และโมเดลที่เทรน) ตรงกับที่คำนวณซ้ำจาก `val_predictions.jsonl` ตามทศนิยมที่ไฟล์โจทย์กำหนด | ไม่ตรง หรือไม่มี | K9 |
| M4b | 1 | `COMPARE.md` ระบุ `id` ของชุดวัดผลลับที่อ้างว่าโมเดลที่เทรนตอบผิด พร้อมสาเหตุ ไม่เกิน 10 `id` (ถ้าเห็นว่าผิดไม่ถึง 10 ให้ระบุเท่าที่พบ อย่างน้อย 3 `id`) และ ≥ 80% ของ `id` ที่ระบุผิดจริงตามเฉลยลับ | ระบุน้อยกว่า 3 `id` หรือผิดจริงน้อยกว่า 80% | K9 |
| M4c | 1 | ข้อสรุปเรื่อง Overfitting อ้างค่า `train_loss` และ `val_loss` ของ ≥ 2 epoch จากล็อก และเสนอสิ่งที่ควรทำต่อ ≥ 1 ข้อ | ไม่อ้างตัวเลขจากล็อก | ดูด้วยตา |

### C · Deploy และวัดผลบน GPU จริง (22)

| รหัส | คะแนน | ได้เต็มเมื่อ | ได้ 0 เมื่อ | ตรวจด้วย |
|---|---|---|---|---|
| C1a | 2 | `E2E.md` มี 10 รายการพร้อม `request_id` · `x_upstream` · สถานะ และทุก `request_id` พบใน `nginx_access.log` โดยมี upstream ของทั้ง 2 กลุ่ม GPU | มี `request_id` ที่ไม่พบ หรือมีกลุ่ม GPU เดียว | K7 · K8 |
| C1b | 1 | `gpu-e2e.gif` เห็นตาม [ขั้นที่ 6](#ขั้นที่-6--ฉาก-gpu-3-ไฟล์-evidencegif) ครบ | ขาดข้อใด หรือ `build-stamp` ไม่ตรงกับป้ายเครื่อง | ดูด้วยตา |
| C2a | 3 | คำขอของไฟล์ predictions ทั้ง 2 ไฟล์ผ่าน K7 และ K8 | K7 หรือ K8 `FAIL` ในส่วนนี้ | K7 · K8 |
| C2b | 2 | ตัวชี้วัดหลักของ `trained` ดีกว่า `baseline` ไม่น้อยกว่าส่วนต่างขั้นต่ำในไฟล์โจทย์ | น้อยกว่าส่วนต่างขั้นต่ำ | K9 |
| C2c | 1 | ตัวชี้วัดหลักของ `trained` ถึงค่าเป้าหมายในไฟล์โจทย์ | ไม่ถึง | K9 |
| C3a | 2 | `loadgen_raw.jsonl` มีแบบ `c1` · `c2` · `c3` ครบ แต่ละแบบรันขั้นตามลำดับจนถึงกติกาหยุด | ขาดแบบใด ข้ามขั้น หรือหยุดก่อนกติกา | K10 |
| C3b | 3 | ทุกค่าใน `summary.json` ของ `c1` · `c2` · `c3` ตรงกับที่คำนวณซ้ำ (≤ 1% · ความจุเท่ากันพอดี) | มีค่าใดต่างเกิน 1% | K10 |
| C3c | 2 | คำขอของ `loadgen_raw.jsonl` ผ่าน K7 และ K8 · ช่วง `load` ผ่าน K4 | K4 · K7 หรือ K8 `FAIL` ในส่วนนี้ | K4 · K7 · K8 |
| C4a | 2 | K11 `PASS` | K11 `FAIL` | K11 |
| C4b | 1 | จำนวน error ของ 3 ช่วงใน `summary.json` เท่ากับที่คำนวณซ้ำพอดี | ไม่เท่า | K10 |
| C4c | 1 | error ของช่วง [40, 90) = 0 | มากกว่า 0 | K10 |
| C5 | 2 | `SERVING.md` มีความจุของ 3 แบบ · อัตราส่วน c2 ÷ c1 และ c3 ÷ c2 · ค่าที่ตั้งจริง (จำนวน process · `MAX_BATCH` · `max-num-seqs` · `max_fails` · `fail_timeout`) · และระบุคอขวดโดยอ้างตัวเลข ≥ 2 ค่าจาก `summary.json` หรือ heartbeat | ขาดข้อใด หรือตัวเลขไม่ตรงกับ `summary.json` | ดูด้วยตา |

ระบบไม่ผ่าน SLO หรือ Failover ไม่ผ่าน **ไม่เสียคะแนน** นอกจาก C4c ถ้ารายงานตรงกับข้อมูลดิบ

### D · Verification (14)

| รหัส | คะแนน | ได้เต็มเมื่อ | ได้ 0 เมื่อ | ตรวจด้วย |
|---|---|---|---|---|
| D1 | 2 | Charter ≥ 4 ใบ และ `EXPLORATION.md` มีสิ่งที่พบของทุก Charter โดยเขียนผลที่คาดก่อนผลที่พบ | Charter น้อยกว่า 4 หรือมี Charter ที่ไม่มีสิ่งที่พบ | ดูด้วยตา |
| D2a | 1 | Test Plan มี ≥ 30 Test Case | น้อยกว่า 30 | ดูด้วยตา |
| D2b | 1 | มี Test Case ขั้นต่ำของไฟล์โจทย์ (หัวข้อ 9) ครบทุกข้อ | ขาดข้อใด | ดูด้วยตา |
| D2c | 1 | ตาราง Traceability: ทุก FR และ BR มี Test Case ≥ 1 ข้อ | มี FR หรือ BR ที่ไม่มี Test Case | ดูด้วยตา |
| D2d | 1 | Exit Criteria เป็นเงื่อนไขตัวเลข ≥ 2 ข้อ | ไม่มีตัวเลข | ดูด้วยตา |
| D3 | 2 | `PLAN-REVIEW.md` ระบุบัญชีและ CLI ผู้ตรวจที่ต่างค่ายจากผู้เขียน Test Plan (ตรงกับ `ledger.jsonl`) และข้อที่รุนแรงสูงทุกข้อมีผลการแก้ | ค่ายเดียวกัน หรือมีข้อรุนแรงสูงที่ไม่มีผลการแก้ | ดูด้วยตา |
| D4a | 2 | `TEST-REPORT.md` มีผลรายข้อของทุก Test Case และทุกข้อมี GIF ใน `evidence/gif/` ตามเพดานขนาด | มี Test Case ที่ไม่มีผลหรือไม่มี GIF | ดูด้วยตา |
| D4b | 1 | ทุกข้อที่ไม่ผ่านถูกจัดเป็น เว็บผิด / แผนผิด / สคริปต์ผิด หรือระบุว่าผ่านทุกข้อ | มีข้อที่ไม่ผ่านและไม่จัดสาเหตุ | ดูด้วยตา |
| D5a | 2 | `BUG-HUNT.md` ระบุว่าจับได้กี่ข้อจาก 3 พร้อมรหัส Test Case ที่จับได้ และตรงกับผลรันใน `test/evidence/bughunt/` | ตัวเลขไม่ตรงกับผลรัน หรือไม่มีผลรัน | ดูด้วยตา |
| D5b | 1 | ข้อที่จับไม่ได้ทุกข้อมีสาเหตุและ Test Case ที่ควรเพิ่ม หรือจับได้ครบ 3 | มีข้อที่จับไม่ได้และไม่มีสาเหตุ | ดูด้วยตา |

### V · เว็บโหมดจำลอง (22)

ตามตาราง [สิ่งที่ชุดทดสอบของผู้สอนตรวจ](#5--สิ่งที่ชุดทดสอบของผู้สอนตรวจ-หมวด-v--22-คะแนน--k14) · ตรวจด้วย K14 ทั้งหมวด

- `/api/health` ไม่ตอบ 200 ภายใน 600 วินาที → หมวด V ได้ 0 · พนักงานแก้ได้ **1 ครั้ง** ภายใน 48 ชั่วโมงหลังผู้สอนแจ้ง (ติด tag `hw-final-fix`) แล้วหมวด V ถูกตรวจใหม่และ **หัก 3 คะแนน**

### E · ปิดงานและหลักฐานสด (10)

| รหัส | คะแนน | ได้เต็มเมื่อ | ได้ 0 เมื่อ | ตรวจด้วย |
|---|---|---|---|---|
| E1a | 2 | ยอดรวมใน `cost.md` ต่างจาก `vast_billing.csv` ไม่เกิน 1% | เกิน 1% หรือไม่มีไฟล์ | K12 |
| E1b | 1 | `instances_empty.txt` มีเวลาหลัง heartbeat สุดท้าย และไม่มีเครื่องป้ายของข้อนี้ | มีเครื่องเหลือ หรือไม่มีไฟล์ | K12 |
| E1c | 1 | `vast_backcheck.mp4` ยาว ≤ 60 วินาที เห็นรายการของ instance ป้ายของข้อนี้ในหน้า Billing และหน้า Instances ว่าง · ข้อมูลส่วนตัวถูกเบลอ | ไม่เห็นข้อใด | ดูด้วยตา |
| E2a | 1 | K1 `PASS` | K1 `FAIL` | K1 |
| E2b | 2 | K3 `PASS` · ได้ 1 เมื่อมีช่วงห่างเกิน 15 นาที 1 ช่วงและช่วงนั้นไม่เกิน 30 นาที | มีช่วงห่างเกิน 30 นาที หรือเกิน 15 นาทีมากกว่า 1 ช่วง | K3 |
| E2c | 1 | K4 `PASS` ทุกช่วง | K4 `FAIL` | K4 |
| E3a | 1 | `DELIVERY.md` มีตาราง User Story → Requirement → Test Case → ผล ครบทุกเรื่องที่เป็น Must | ขาดเรื่อง Must ใด | ดูด้วยตา |
| E3b | 1 | ข้อสรุปส่งมอบได้/ไม่ได้ ตรงกับ Exit Criteria และผลใน `TEST-REPORT.md` · `summary.json` | ข้อสรุปขัดกับผล | ดูด้วยตา |

## การหักคะแนน

| กรณี | หัก |
|---|---|
| ส่งช้า | 10 คะแนนต่อวัน (นับทุก 24 ชั่วโมงหลังกำหนดส่ง) · ช้าเกิน 3 วันไม่รับ |
| มี API key · token · รหัสผ่านจริง · ไฟล์ `.env` · storage state ของ Playwright ใน repository (ทุก branch) | 10 คะแนน และต้องยกเลิก key นั้นทันที |
| ไฟล์เกินเพดานขนาดในตารางเพดาน | 1 คะแนนต่อชนิดไฟล์ที่เกิน รวมไม่เกิน 3 |
| ไม่เบลออีเมล ยอดเงิน หรือ API key ในภาพหรือวิดีโอ | 2 คะแนน |
| K6 `FAIL` (มีรายการรั่วเข้าชุดเทรน) | M1b · C2b · C2c ได้ 0 |
| ไม่มี `heartbeat.jsonl` ใน `evidence-live` | M2 · C1–C4 · E2 ได้ 0 ทุกแถว |
| ตัวเลขในเอกสารไม่ตรงกับไฟล์ผลดิบ | แถวนั้นได้ 0 |
| ยืนยันว่าปลอมหลักฐานหรือคัดลอกผล | 0 ทั้งการบ้าน ทั้งผู้คัดลอกและผู้ให้คัดลอก |

## ธงแดงและการสาธิตสด

| สถานการณ์ | ผล |
|---|---|
| ธงแดง 1–2 ข้อ ที่ไม่ใช่ K1 · K5 · K7 · K8 · K13 | พนักงานส่งคำชี้แจงพร้อมหลักฐานเพิ่มภายใน **48 ชั่วโมง** หลังผู้สอนแจ้ง · ผู้สอนรับคำชี้แจง → คิดคะแนนตามเกณฑ์ (แถวที่ `FAIL` ยังได้ 0 เว้นแต่ผู้สอนบันทึกเหตุผลที่ให้คะแนน) |
| ธงแดง K1 · K5 · K7 · K8 หรือ K13 หรือธงแดงรวมเกิน 2 ข้อ | **สาธิตสด 10 นาที** บนเครื่องของพนักงานเองผ่านการแชร์จอ: เช่าเครื่อง GPU 1 ใบ โหลด weights จาก Release `hw-final` แล้วรันกับรายการลับใหม่ 10 รายการที่ผู้สอนส่งให้ตอนนั้น · ค่าเช่าเป็นของพนักงาน · ผู้ตรวจดูอย่างเดียว |
| สาธิตสดแล้วคำตอบสอดคล้องกับ `predictions.jsonl` (ตัวชี้วัดหลักบน 10 รายการไม่ต่ำกว่าค่าบนชุดวัดผลลับเกิน 20 จุดร้อยละ) | ถอนธงแดงข้อที่เกี่ยวกับโมเดล |
| ไม่มาสาธิต หรือยืนยันว่าปลอม | 0 ทั้งการบ้าน |

**ไม่มีการสุ่มเรียกสาธิตสด** เรียกเฉพาะงานที่ติดธงแดงตามตารางนี้

## ช่องโหว่ที่เหลือของระบบหลักฐาน

บอกไว้ตรง ๆ เพื่อให้รู้ว่าผู้ตรวจดูอะไรประกอบ

| ช่องโหว่ | ทำไมยังเหลือ | ลดความเสี่ยงด้วย |
|---|---|---|
| ส่งชุดวัดผลลับไปให้ API ภายนอกตอบ แล้วแต่งล็อกให้ดูเหมือนผ่าน NGINX | ล็อกเป็นข้อความ | ต้องแต่ง `request_id` · upstream · latency · logprobs · util ใน heartbeat ให้สอดคล้องกันทั้งหมดและ push สดตามเวลาจริง (K7 · K8 · K9) · สาธิตสดเมื่อมีธงแดง |
| เขียน recorder ปลอมที่สร้างตัวเลข GPU เอง | สคริปต์รันบนเครื่องของพนักงาน | ตรวจ sha256 (K1) · ต้อง push สดตลอดช่วง (K3) · ต้องตรงกับบิลจริงและวิดีโอย้อนตรวจ (K12) |
| ให้ AI เขียนเอกสารวิเคราะห์แทน | ห้ามไม่ได้ และบทเรียนก็ใช้ AI | ให้คะแนนเฉพาะสิ่งที่ผูกกับหลักฐานดิบ (M4b ต้องอ้าง `id` ที่ผิดจริง) |

## ตรวจตัวเองก่อนส่ง

- [ ] เปิดเว็บด้วย 3 คำสั่งในโฟลเดอร์ที่ clone ใหม่ได้ โดยไม่มี GPU และ `/api/health` ตอบภายใน 600 วินาที
- [ ] ส่งรายการตามรูปแบบจำลองของโจทย์แล้วได้สถานะตามตารางค่าขอบของ R1–R4 ครบทุกจุด
- [ ] `baseline_predictions.jsonl` และ `predictions.jsonl` มีจำนวนบรรทัดเท่ากับ `manifest.csv` ไม่มี `id` ซ้ำ
- [ ] ทุก `request_id` ในไฟล์ผลพบใน `nginx_access.log`
- [ ] `summary.json` คำนวณจาก `loadgen_raw.jsonl` ด้วยนิยามใน [การวัด Serving](#การวัด-serving)
- [ ] branch `evidence-live` มี `heartbeat.jsonl` · timelapse 2 ไฟล์ · `vast_instance_start.json` · `vast_instance_end.json` · `instances_empty.txt` · `vast_billing.csv` · `vast_backcheck.mp4`
- [ ] sha256 ของ asset ใน Release `hw-final` ตรงกับ `model-card.json`
- [ ] ไฟล์ใน `results/` ไม่ถูกแก้หลังคัดลอกจากเครื่องที่เช่า
- [ ] ภาพและวิดีโอเบลออีเมล ยอดเงิน และ API key แล้ว · ไฟล์ JSON ของเครื่องไม่มี `extra_env` · token · key
- [ ] ลบเครื่องแล้ว หน้า [Instances](https://cloud.vast.ai/instances/) ว่าง · ลบ fine-grained token แล้ว
- [ ] ไม่มี key · token · ไฟล์ `.env` · storage state ใน repository ทุก branch (มีได้เฉพาะ `.env.example`)

## งบและเวลาโดยประมาณ

ตัวเลขในหัวข้อนี้เป็น **ค่าประมาณ** จากผลจริงของบทเรียน ไม่ใช้ให้คะแนน · ราคาของ Vast.ai เปลี่ยนทุกวัน

| เรื่อง | แทร็ก A | แทร็ก B |
|---|---|---|
| เครื่องที่บทเรียนใช้ | 2× RTX 3090 ราว $0.36 ต่อชั่วโมง (LAB 6) | 2× RTX 4090 ราว $0.90 ต่อชั่วโมง (LAB 7) |
| ตั้งค่าและดาวน์โหลด (`setup`) | 5–15 นาที | 5–15 นาที |
| เทรน (`train`) | ≤ 60 นาที | ≤ 60 นาที |
| วัดคุณภาพ (`eval`) | 5–10 นาที | 10–20 นาที |
| ต่อเว็บ (`serve`) | 15 นาที | 15–25 นาที |
| วัดความจุ 3 แบบ + Failover (`load` · `failover`) | 35–50 นาที | 35–45 นาที |
| ปิดงาน (`teardown`) | 10 นาที | 10 นาที |
| รวมเวลาเช่า | 1.5–2.5 ชั่วโมง | 2–3 ชั่วโมง |
| ค่าเช่าโดยประมาณ | $0.5–1.5 | $1.5–3 |

- ควรตั้งเพดานราคาตอนค้นเครื่อง และเผื่องบ 10–15% สำหรับเครื่องที่เปิดไม่ขึ้น (LAB 1 เคยเจอ 3 เครื่อง)
- ซ้อมทุกสคริปต์ (เทรน 1 epoch · วัดผล · `loadgen`) กับโหมดจำลองหรือข้อมูลชุดเล็กก่อนเช่าเครื่องจริง เพราะการเช่าต้องต่อเนื่อง 1 ครั้ง
- งานบนเครื่องเรา (ระยะ A · B · D · E) ไม่มีค่าเช่า GPU

## ต้องมีก่อน

- ทำบท 02 ถึง LAB 0 แล้ว (ไฟล์ `.env` มี `VAST_API_KEY` · `ROBOFLOW_API_KEY` · `HF_TOKEN`)
- container `multi-account` รันอยู่ มีสกิล `vastai` · `dag-planner` · `agent-team` และมีบัญชีพร้อมอย่างน้อย Claude 2 บัญชี + Codex 1 บัญชี
- Docker Desktop · Claude Code · `gh` CLI · `ffmpeg` · Playwright บนเครื่องนี้

> ⚠️ **เสียเงินจริง** — ตั้งเพดานราคาต่อชั่วโมงทุกครั้งที่เช่า ลบเครื่องทันทีที่วัดเสร็จ แล้วดูหน้า [Instances](https://cloud.vast.ai/instances/) ว่าว่าง
