import { redirect } from 'next/navigation';
import { getSession, homePath } from '@/lib/auth';

// "/" → the role's home page, or /login
export default function Home() {
  const s = getSession();
  redirect(s ? homePath(s.role) : '/login');
}
