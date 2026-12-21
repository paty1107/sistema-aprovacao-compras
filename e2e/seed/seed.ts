import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { DATABASE_URL, LIMITE_DISPENSA, PESSOAS, SENHA } from '../support/ambiente';

/**
 * Seed PRÓPRIO do E2E, recriado antes de cada execução da suíte: garante o banco, aplica as migrations, apaga tudo e
 * insere só o necessário (configuração, departamentos e pessoas). Cada teste cria as solicitações de que precisa.
 */
export async function prepararBanco(): Promise<void> {
  const url = new URL(DATABASE_URL);
  const nomeBanco = url.pathname.slice(1);
  if (!nomeBanco.includes('e2e')) throw new Error(`Recusado: o banco "${nomeBanco}" não parece ser o do E2E (o nome deve conter "e2e").`);

  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres', search: '' }).toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [nomeBanco]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${nomeBanco.replace(/"/g, '""')}"`);
  } finally {
    await admin.end();
  }

  execSync('npx prisma migrate deploy', { cwd: join(import.meta.dirname, '../../api'), env: { ...process.env, DATABASE_URL }, stdio: 'pipe' });

  const db = new pg.Client({ connectionString: DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'");
    await db.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);

    await db.query(`INSERT INTO configuracao_sistema (id, "limiteDispensaAprovacaoFinanceira", "atualizadoEm") VALUES (1, $1, NOW())`, [LIMITE_DISPENSA]);
    await db.query(`INSERT INTO configuracoes_sla (etapa, "prazoHoras", "atualizadoEm") VALUES ('APROVACAO_GESTOR', 72, NOW()), ('COTACAO', 240, NOW()), ('APROVACAO_FINANCEIRA', 72, NOW())`);

    const departamentos = new Map<string, string>();
    const nomes = new Set<string>();
    for (const p of Object.values(PESSOAS)) if (p.departamento) nomes.add(p.departamento);
    for (const nome of nomes) {
      const id = randomUUID();
      departamentos.set(nome, id);
      await db.query('INSERT INTO departamentos (id, nome, "atualizadoEm") VALUES ($1, $2, NOW())', [id, nome]);
    }

    const senhaHash = await bcrypt.hash(SENHA, 8);
    for (const p of Object.values(PESSOAS)) {
      const id = randomUUID();
      const departamentoId: string | null = p.departamento ? (departamentos.get(p.departamento) ?? null) : null;
      await db.query(
        'INSERT INTO usuarios (id, nome, email, "senhaHash", perfil, ativo, "departamentoId", "atualizadoEm") VALUES ($1, $2, $3, $4, $5::"Perfil", true, $6, NOW())',
        [id, p.nome, p.email, senhaHash, p.perfil, departamentoId],
      );
      if (p.perfil === 'GESTOR') await db.query('UPDATE departamentos SET "gestorId" = $1 WHERE id = $2', [id, departamentoId]);
    }
  } finally {
    await db.end();
  }
}

// Permite rodar à mão: npx tsx e2e/seed/seed.ts
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  await prepararBanco();
  console.log('Banco do E2E recriado.');
}
