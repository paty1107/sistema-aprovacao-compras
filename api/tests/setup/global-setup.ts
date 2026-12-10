import { execSync } from 'node:child_process';
import pg from 'pg';
import { TEST_DATABASE_URL } from './test-db-url.js';

/**
 * Executado uma vez antes da suíte: garante que o banco de teste existe
 * e está com todas as migrations aplicadas. Não toca no banco de desenvolvimento.
 */
export default async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const nomeBanco = url.pathname.slice(1);

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';

  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [nomeBanco]);
    if (!rowCount) {
      await admin.query(`CREATE DATABASE "${nomeBanco.replace(/"/g, '""')}"`);
    }
  } finally {
    await admin.end();
  }

  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
  });
}
