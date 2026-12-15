import { LoginForm } from './LoginForm';

// /login · login-username · login-password · login-submit · login-error
// ?error=1 comes from the no-JavaScript form post; ?denied=1 from requirePage (signed in with the wrong role, G12).
export default function LoginPage({ searchParams }: { searchParams: { error?: string; denied?: string } }) {
  const initialError = searchParams.error ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' : '';
  return (
    <div className="card narrow">
      <h1>เข้าสู่ระบบ</h1>
      {searchParams.denied ? <p className="hint">บัญชีนี้ไม่มีสิทธิ์เข้าหน้านั้น กรุณาเข้าสู่ระบบด้วยบัญชีอื่น</p> : null}
      <LoginForm initialError={initialError} />
    </div>
  );
}
