แบบทดสอบจบการศึกษา Teaching CWN

ชื่อ-นามสกุล: กิตติ ศรีจันทนากุล
รหัสพนักงาน: 33607
เลขผู้สอบ: 16
repository นี้: แทร็ก B ข้อ 6 StormEye

แทร็ก A: ข้อ 9 BloodCount
github.com/kitti12911/cwn-id16-track-a

แทร็ก B: ข้อ 6 StormEye
github.com/kitti12911/cwn-id16-track-b

---

## StormEye · ประเมินความเสียหายของอาคารจากภาพดาวเทียมหลังพายุ

ป้ายเครื่อง `hw-16b-r4hadj` · โมเดล Qwen3-VL-2B-Instruct + LoRA · vLLM 1 replica ต่อ GPU บน 1 โหนด × 2 GPU หลัง
NGINX `least_conn`

### เปิดโหมดจำลอง (ไม่ต้องมี GPU)

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

เว็บที่ `http://127.0.0.1:3430` · บัญชีทดสอบ `staff1` · `staff2` · `reviewer1` · `admin1` รหัสผ่าน `Hw-test-pass`

### เอกสาร

| ระยะ | เอกสาร |
| --- | --- |
| A · Requirement และ Design | [USER-STORIES](hw/docs/USER-STORIES.md) · [REQUIREMENTS](hw/docs/REQUIREMENTS.md) · [DESIGN](hw/docs/DESIGN.md) · [TEST-DATA](hw/docs/TEST-DATA.md) · [BUGS-SECRET](hw/docs/BUGS-SECRET.md) |
| B · Planning และ Build | [PLAN](hw/plan/PLAN.md) · [REPORT](hw/plan/REPORT.md) · [agent-team](hw/agent-team/) · [app](hw/app/) |
| M · เทรน | [results/train](hw/results/train/) |
| C · Deploy และวัดผล | [E2E](hw/results/deploy/E2E.md) · [quality](hw/results/quality/) · [SERVING](hw/results/serving/SERVING.md) · [cost](hw/results/cost.md) |
| D · Verification | [CHARTERS](hw/test/CHARTERS.md) · [EXPLORATION](hw/test/EXPLORATION.md) · [TEST-PLAN](hw/test/TEST-PLAN.md) · [PLAN-REVIEW](hw/test/PLAN-REVIEW.md) · [TEST-REPORT](hw/test/TEST-REPORT.md) · [BUG-HUNT](hw/test/BUG-HUNT.md) |
| E · ปิดงาน | [DELIVERY](hw/DELIVERY.md) · [PROMPTS](hw/PROMPTS.md) |

หลักฐานสดของเครื่องเช่าอยู่ใน branch `evidence-live` · LoRA adapter (`adapter.tar.gz`) อยู่ใน Release `hw-final`
