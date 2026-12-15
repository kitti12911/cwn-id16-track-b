# ชุดแจกวัน T0 · แบบทดสอบจบการศึกษา Teaching CWN

แจกวันที่ 15 ธันวาคม 2569 · ใช้คู่กับ [โจทย์กลาง](../README.md) · กำหนดส่งคงเดิม: วันอาทิตย์ที่ 20 ธันวาคม 2569 ไม่เกิน 18:00 น.

## ไฟล์ในโฟลเดอร์นี้

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `recorder.py` | สคริปต์บันทึกหลักฐานบนเครื่องที่เช่า รุ่น 1.0-rc1 · **ห้ามแก้** |
| `recorder.py.sha256` | sha256 ของ `recorder.py`: `954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a` |
| `hidden_eval/hidden_eval_p<เลขข้อ>_<ชื่อโจทย์>.zip` | ชุดวัดผลลับของโจทย์ข้อนั้น แตกแล้วได้โฟลเดอร์ `hidden_eval/` ที่มีไฟล์ input (ชื่อไฟล์คือ `id`) และ `manifest.csv` (`id,sha256`) |
| `SHA256SUMS.txt` | sha256 ของทุกไฟล์ในชุดแจก |

| ข้อ | ไฟล์ | จำนวนรายการ |
|---|---|---|
| 1 RoadCount | `hidden_eval_p01_roadcount.zip` | 200 ภาพ |
| 2 VoiceOfCustomer | `hidden_eval_p02_voice_of_customer.zip` | 200 ข้อความ |
| 3 InvoiceFlow | `hidden_eval_p03_invoiceflow.zip` | 26 ใบ |
| 4 ShopSnap | `hidden_eval_p04_shopsnap.zip` | 200 ภาพ |
| 5 SupportTriage | `hidden_eval_p05_supporttriage.zip` | 200 ข้อความ |
| 6 StormEye | `hidden_eval_p06_stormeye.zip` | 200 ภาพ |
| 7 SiteGate | `hidden_eval_p07_sitegate.zip` | 82 ภาพ |
| 8 ReceiptRush | `hidden_eval_p08_receiptrush.zip` | 100 ใบ |
| 9 BloodCount | `hidden_eval_p09_bloodcount.zip` | 36 ภาพ |
| 10 CoolerCheck | `hidden_eval_p10_coolercheck.zip` | 200 ภาพ |

## วิธีใช้

1. ดาวน์โหลด `recorder.py` และไฟล์ zip ของข้อที่ตัวเองได้ (แทร็ก A 1 ข้อ · แทร็ก B 1 ข้อ) แล้วตรวจ sha256 กับ `SHA256SUMS.txt`
2. แตก zip บนเครื่องที่เช่า · commit เฉพาะ `manifest.csv` ลง `hw/results/quality/` ไม่ commit ไฟล์ input
3. เปิด recorder เป็นงานแรกบนเครื่องที่เช่า ตามขั้นที่ 2 ของหัวข้อ "ระบบหลักฐาน" ในโจทย์กลาง · ไม่ต้องตั้ง `git config user.name` ให้ recorder
4. ก่อนลบเครื่อง ปิด recorder ด้วย `kill <pid>` (ไม่ใช้ `kill -9`) แล้วรอจน `~/recorder.log` ขึ้น `exit on signal ... final_push=ok`

nonce ของแต่ละข้อดูใน Google Sheet [CWN · ผลสุ่มข้อสอบ แทร็ก A + B](https://docs.google.com/spreadsheets/d/135jT1bPWO0A5k4Q1wVGrufOC0WMm0bj1qbFP2fq026k/edit?gid=0#gid=0)

## สิ่งที่ recorder รุ่นนี้ทำ

- heartbeat ทุก 60 วินาที · ทุก 5 วินาทีในช่วง `eval` `load` `failover` `teardown` · และเขียนเพิ่มทันทีทุกครั้งที่ไฟล์ `~/hw/PHASE` เปลี่ยน
- push ขึ้น branch `evidence-live` ทันทีหลัง heartbeat แรก แล้วทุก 10 นาที · push ที่ล้มจะลองใหม่ทุก 60 วินาที
- หา instance id ของ Vast.ai เอง · ถ้า `~/recorder.log` บรรทัดแรกขึ้น `instance_id=None` ให้เปิดใหม่พร้อม `--instance-id <id>`

## สิ่งที่แก้ใน README (15 ธันวาคม 2569)

ทุกข้อเป็นการผ่อนเกณฑ์หรือเพิ่มคำแนะนำ

| เรื่อง | เดิม | ใหม่ |
|---|---|---|
| ช่องทางแจกของวัน T0 | issue ใน repository ตรวจ | โฟลเดอร์ `t0_kit/` นี้ · nonce ใน Google Sheet |
| `hw_checker precheck` | ต้องรันและส่ง `PRECHECK.txt` | ยกเลิก |
| M4b | ระบุ 10 `id` ที่ตอบผิด ผิดจริง ≥ 8 | ระบุไม่เกิน 10 `id` (อย่างน้อย 3) ผิดจริง ≥ 80% |
| K6 | sha256 และความคล้ายของภาพหรือข้อความ | ตัดสินจาก sha256 หรือข้อความที่ตรงกันทั้งข้อความ ความคล้ายเป็นเพียงคำเตือน |
| NGINX แทร็ก B | ไม่ระบุ `proxy_next_upstream` | เพิ่ม `proxy_next_upstream error timeout non_idempotent` |
| NGINX | รุ่น 1.27 | รุ่น 1.18 ขึ้นไป |
| NGINX | ไม่มี `client_max_body_size` | เพิ่ม `client_max_body_size 32m;` |
| ล็อก NGINX | เริ่มที่ช่วง `serve` | เริ่มตั้งแต่คำขอแรกที่ผ่าน NGINX (เปิดตั้งแต่ช่วง `eval` ได้) |
| `nginx.conf` ที่ commit | ไม่ระบุ | ห้ามมีค่า API key จริง |
| ไฟล์ล็อกใหญ่ | ส่งไฟล์ดิบ | เกิน 50 MB ให้บีบอัดเป็น `.gz` |
| Failover | นับ error ตาม `t_start` | คำขอที่ค้างอยู่ตอนหยุด upstream นับเป็นช่วง [30, 40) · เวลาใน `nginx_error.log` คลาดได้ 1 วินาที |
| `x_upstream` | ที่อยู่เดียว | ยอมรับหลายที่อยู่คั่นด้วยจุลภาคเมื่อ NGINX ลองซ้ำ |
| `t_first` แทร็ก B | byte แรกของคำตอบ | chunk แรกที่มีข้อความคำตอบ |
| การปิด recorder | ไม่ระบุ | `kill <pid>` ก่อนลบเครื่อง |
| ข้อควรระวังบนเครื่องที่เช่า | ไม่มี | เพิ่มเรื่อง image `vastai/pytorch` · `transformers` รุ่น 5 · vLLM · Ultralytics · ค่า disk |
| ประมาณการ | `setup` 20–40 นาที · รวม 2.5–4 ชั่วโมง · $1–5 | `setup` 5–15 นาที · รวม 1.5–3 ชั่วโมง · $0.5–3 |
| โจทย์ข้อ 5 หัวข้อ 7 | ข้อความชุดลับเขียนต่างจาก Dataset | ข้อความชุดลับมาจากแถวที่ห้ามใช้เทรนและไม่ซ้ำกับแถวที่ใช้เทรนได้ |
