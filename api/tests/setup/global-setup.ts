import { execSync } from 'node:child_process';
import pg from 'pg';
import { TEST_DATABASE_URL } from './test-db-url.js';

/**
 * Executado uma vez antes da suíte: garante que o banco de teste existe,
 * está com todas as migrations aplicadas e tem os dados fixos de configuração.
 * Não toca no banco de desenvolvimento.
 */
export default async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const nomeBanco = url.pathname.slice(1);

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';

  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `[global-setup] Banco de dados de teste inacessível em ${adminUrl.host}. ` +
      `Inicie o serviço com "docker compose up -d postgres" e tente novamente.`,
      { cause: err },
    );
  }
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

  // Seed de configuração global — ID fixo; usar INSERT ... ON CONFLICT para ser
  // atômico e seguro mesmo que o setup rode mais de uma vez (ex.: modo watch).
  const db = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query(`
      INSERT INTO configuracao_sistema (id, "limiteDispensaAprovacaoFinanceira", "atualizadoEm")
      VALUES (1, 5000, NOW())
      ON CONFLICT (id) DO NOTHING
    `);
    // SLA por etapa — RASCUNHO não tem SLA (prazoEtapaAtual fica null)
    await db.query(`
      INSERT INTO configuracoes_sla (etapa, "prazoHoras", "atualizadoEm")
      VALUES
        ('APROVACAO_GESTOR',       72, NOW()),
        ('COTACAO',               240, NOW()),
        ('APROVACAO_FINANCEIRA',   72, NOW())
      ON CONFLICT (etapa) DO NOTHING
    `);
  } finally {
    await db.end();
  }
}
