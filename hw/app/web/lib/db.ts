// One shared node-postgres pool per server process (survives Next dev hot reload via globalThis).
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import { getEnv } from './env';

const g = globalThis as unknown as { __hwPool?: Pool };

export function getPool(): Pool {
  if (!g.__hwPool) {
    g.__hwPool = new Pool({ connectionString: getEnv().DATABASE_URL, max: 20 });
    g.__hwPool.on('error', (err) => console.error('[db] idle client error', err));
  }
  return g.__hwPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) {
  return getPool().query<T>(text, params);
}

/** Run fn inside BEGIN … COMMIT on one client; ROLLBACK and rethrow on error. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** True when the database answers `SELECT 1`. */
export async function ping(): Promise<boolean> {
  try {
    await getPool().query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
