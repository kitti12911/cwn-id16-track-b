# COMPARE · StormEye (โจทย์ 06) · `hw-16b-r4hadj`

- base model `Qwen/Qwen3-VL-2B-Instruct` · method `lora` · `lora_rank` = 16 · `epochs` = 3 · `seed` = 1849065922
- Baseline = โมเดลตั้งต้นไม่ใส่ adapter (prompt · ขนาดภาพ · temperature 0 · max_tokens ชุดเดียวกัน)

## 1. ตัวชี้วัดบน Validation (M4a)

คำนวณซ้ำจาก `results/train/val_predictions.jsonl` (1000 บรรทัด: 500 `baseline` + 500 `trained`) ด้วยสูตรและการปัดของโจทย์ §6 (`ai/eval/metrics.py`) · `answer` เป็น `null` นับเป็นผิด

| ตัวชี้วัด | Baseline | Trained | ส่วนต่าง (Trained − Baseline) |
| --- | ---: | ---: | ---: |
| **`f1_damaged`** (ตัวชี้วัดหลัก) | **0.686** | **0.984** | +0.298 |
| `recall_damaged` | 0.908 | 0.976 | +0.068 |
| `precision_damaged` | 0.551 | 0.992 | +0.441 |

- จำนวนที่ใช้คำนวณ: `baseline`: n 500 · tp 227 · fp 185 · fn 23 · tn 65 · `trained`: n 500 · tp 244 · fp 2 · fn 6 · tn 248
- เกณฑ์ของโจทย์ §7 (วัดบนชุดวัดผลลับโดย `hw_checker`): `f1_damaged` ของโมเดลที่เทรน ≥ 0.820 และมากกว่า Baseline ≥ 0.050 · บน validation ได้ 0.984 และส่วนต่าง +0.298

## 2. ชุดวัดผลลับ: ความครบของไฟล์ (ไม่มีเฉลย)

| ไฟล์ | บรรทัด | id ไม่ซ้ำ | id ที่ขาด | answer null | error | GPU 0 / GPU 1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `baseline_predictions.jsonl` | 200 | 200 | 0 | 0 | 0 | 50.0% / 50.0% |
| `predictions.jsonl` | 200 | 200 | 0 | 0 | 0 | 50.0% / 50.0% |

- `manifest.csv`: 200 รายการ · ไฟล์โจทย์กำหนด 200 รายการ · คะแนนบนชุดนี้ `hw_checker` คำนวณจากเฉลยลับ (ผู้สอนแจ้งกลับ)
- บรรทัดที่ `answer` เป็น `null` นับเป็นตอบผิด ไม่ตัดทิ้งและไม่ส่งซ้ำ · K8 ต้องการแต่ละกลุ่ม GPU ≥ 20%

## 3. รายการของชุดวัดผลลับที่โมเดลที่เทรนตอบผิด (M4b · ไม่เกิน 10 รายการ อย่างน้อย 3)

เลือกจาก `results/quality/predictions.jsonl` โดยดูภาพทีละรายการด้วยตา (contact sheet ของ 20 รายการที่น่าสงสัย) · เลือกเฉพาะภาพที่เห็นความเสียหายชัด แต่โมเดลที่เทรนตอบ `undamaged` · จัดกลุ่มตามสาเหตุ:

| # | `id` | กลุ่มสาเหตุ | โมเดลที่เทรนตอบ | Baseline ตอบ | สัญญาณที่พบ (ดูจากภาพ) |
| ---: | --- | --- | --- | --- | --- |
| 1 | `be1da766` | 1. ความมั่นใจต่ำ ภาพกำกวม | `label=undamaged p_pct=38` | `label=damaged p_pct=99` | อาคารพังเหลือกองเศษไม้และหลังคา |
| 2 | `fce24c00` | 1. ความมั่นใจต่ำ ภาพกำกวม | `label=undamaged p_pct=33` | `label=damaged p_pct=81` | หลังคาฉีกขาด มีเศษวัสดุกระจายรอบอาคาร |
| 3 | `3e0c5cf5` | 1. ความมั่นใจต่ำ ภาพกำกวม | `label=undamaged p_pct=35` | `label=damaged p_pct=90` | หลังคาเสียรูป มีเศษซากบนหลังคา |
| 4 | `d19d34b5` | 1. ความมั่นใจต่ำ ภาพกำกวม | `label=undamaged p_pct=21` | `label=damaged p_pct=98` | ซากโครงสร้างสีขาว-ฟ้ากระจายในหญ้า ไม่เห็นหลังคาเต็มหลัง |
| 5 | `24e3cb1c` | 2. มั่นใจสูงแต่ผิด (ภาพมุมกว้าง อาคารแบน) | `label=undamaged p_pct=4` | `label=damaged p_pct=96` | อาคารถูกพัดราบ เหลือแต่ฐานและเศษซากเป็นแนว |

สรุปกลุ่มสาเหตุ: กลุ่ม 1 = 4 รายการ (`p_pct` 21–38: โมเดลเห็นสัญญาณเสียหายแต่ไม่ถึง 50) · กลุ่ม 2 = 1 รายการ (ภาพที่อาคารหายไปทั้งหลัง โมเดลมองเป็นพื้นดินว่าง)

## 4. Overfitting (M4c) · อ้างตัวเลขจาก `train-log.csv` และ `val-log.csv`

`train_loss` = ค่าเฉลี่ยของทุก step ใน epoch นั้น (`train-log.csv`) · `val_loss` และ `val_metric` จาก `val-log.csv`:

| epoch | train_loss (เฉลี่ย) | val_loss | val_metric | หมายเหตุ |
| ---: | ---: | ---: | ---: | --- |
| 1 | 0.1082 | 0.0426 | 0.9590 |  |
| 2 | 0.0427 | 0.0391 | 0.9840 |  |
| 3 | 0.0397 | 0.0388 | 0.9900 | val_loss ต่ำสุด · val_metric สูงสุด |

ข้อสรุป: **ยังไม่พบ Overfitting**: `val_loss` ยังลดถึง epoch สุดท้าย จาก 0.0426 (epoch 1) เป็น 0.0388 (epoch 3) ขณะที่ `train_loss` ลดจาก 0.1082 เป็น 0.0397 · ช่องว่าง val_loss − train_loss กว้างขึ้นจาก -0.0656 เป็น -0.0009 · checkpoint ที่เลือก: epoch 3 adapter (best validation f1_damaged; test split never used)

สิ่งที่ควรทำต่อ:

1. เทรนต่ออีกหลาย epoch (ภายในงบ 60 นาที) เพราะ val_loss ยังลดลง
2. ทดลอง learning rate หรือขนาดภาพที่ต่างไปบน validation
