// Upserts the 4 test users (password Hw-test-pass, bcrypt) on every start. Idempotent: re-running restores
// the role, unit and password hash of these usernames and touches nothing else.
import bcrypt from 'bcryptjs';
import { query } from '../lib/db';

export const TEST_PASSWORD = 'Hw-test-pass';

export const SEED_USERS = [
  { username: 'staff1', role: 'submitter', unit: 'U1' },
  { username: 'staff2', role: 'submitter', unit: 'U2' },
  { username: 'reviewer1', role: 'reviewer', unit: null },
  { username: 'admin1', role: 'admin', unit: null },
] as const;

export async function seed(): Promise<void> {
  const hash = await bcrypt.hash(TEST_PASSWORD, 10);
  for (const u of SEED_USERS) {
    await query(
      `INSERT INTO users (username, password_hash, role, unit) VALUES ($1, $2, $3, $4)
       ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, unit = EXCLUDED.unit`,
      [u.username, hash, u.role, u.unit],
    );
  }
}

export default seed;
