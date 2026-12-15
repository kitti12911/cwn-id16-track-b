// Applies db/schema.sql. Idempotent (IF NOT EXISTS everywhere) and safe if two processes start together
// (one transaction + advisory lock). Called by lib/startup.ts on every server start.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { withTransaction } from '../lib/db';

const MIGRATE_LOCK_KEY = 430_001;

export async function migrate(): Promise<void> {
  const sql = readFileSync(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
  await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATE_LOCK_KEY]);
    await client.query(sql);
  });
}

export default migrate;
