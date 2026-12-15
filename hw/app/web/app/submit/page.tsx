import { requirePage } from '@/lib/auth';
import { getEnv } from '@/lib/env';
import { BATCH_MAX, MAX_IMAGE_BYTES, TEXT_MAX, URGENT_BATCH_MAX } from '@/lib/rules';
import { getProblem } from '@/problems';
import { SubmitForm } from './SubmitForm';

// /submit (submitter only, own unit · G12) · submit-files or submit-text · submit-urgent · submit-send · submit-error
export default function SubmitPage() {
  const s = requirePage('submit');
  const problem = getProblem(getEnv().PROBLEM);
  const limits =
    problem.itemKind === 'image'
      ? `ชุดละ 1–${BATCH_MAX} ไฟล์ · ไฟล์ละไม่เกิน ${MAX_IMAGE_BYTES / 1024 / 1024} MB · ชุดด่วนไม่เกิน ${URGENT_BATCH_MAX} รายการ`
      : `1 บรรทัดต่อ 1 ข้อความ · ชุดละ 1–${BATCH_MAX} ข้อความ · ข้อความละไม่เกิน ${TEXT_MAX} ตัวอักษร · ชุดด่วนไม่เกิน ${URGENT_BATCH_MAX} รายการ`;
  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <h1>ส่งงาน · หน่วยงาน {s.unit}</h1>
      <p className="hint">{limits}</p>
      <SubmitForm kind={problem.itemKind} />
    </div>
  );
}
