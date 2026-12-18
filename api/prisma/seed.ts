/**
 * Seed de desenvolvimento — recria dados coerentes para testar o fluxo completo.
 *
 * ATENÇÃO: apaga todas as solicitações existentes (e itens, cotações, histórico,
 * anexos e notificações ligados a elas) antes de recriar. Recusa rodar em produção.
 *
 * Senha de todos os usuários de exemplo: Seed@123
 * Execute: npm run db:seed -w api
 */

import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { executarSeed, PESSOAS, SENHA_EXEMPLO } from './seed/executar-seed.js';

config({ quiet: true });

if (process.env['NODE_ENV'] === 'production') {
  console.error('Seed recusado: NODE_ENV=production.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] ?? '' }) });

try {
  const r = await executarSeed({ prisma, limpar: true, log: console.log });
  console.log('✓ Usuários (senha de todos: ' + SENHA_EXEMPLO + '):');
  for (const p of PESSOAS) console.log(`    ${p.email.padEnd(26)} ${p.perfil.padEnd(12)} ${p.departamento ?? '—'}`);
  console.log('✓ Solicitações:');
  for (const s of r.solicitacoes) console.log(`    #${String(s.numero).padStart(2)}  ${s.cenario}`);
} finally {
  await prisma.$disconnect();
}
