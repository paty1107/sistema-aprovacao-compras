/**
 * Seed de desenvolvimento — cria dados mínimos para poder fazer login e testar
 * o fluxo de aprovação sem precisar criar registros na mão.
 *
 * Senha de todos os usuários de exemplo: Seed@123
 * (documentado no README; nunca usar em produção)
 *
 * Execute: npm run db:seed -w api
 */

import { config } from 'dotenv';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

config({ quiet: true });

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' });
const prisma = new PrismaClient({ adapter });

const SENHA_EXEMPLO = 'Seed@123';
const SALT_ROUNDS = 12;

async function main() {
  const senhaHash = await bcrypt.hash(SENHA_EXEMPLO, SALT_ROUNDS);

  // ---------------------------------------------------------------------------
  // Departamentos
  // ---------------------------------------------------------------------------
  const [deptTI, deptFinanceiro, deptCompras, deptRH] = await Promise.all([
    prisma.departamento.upsert({
      where: { nome: 'TI' },
      create: { nome: 'TI' },
      update: {},
    }),
    prisma.departamento.upsert({
      where: { nome: 'Financeiro' },
      create: { nome: 'Financeiro' },
      update: {},
    }),
    prisma.departamento.upsert({
      where: { nome: 'Compras' },
      create: { nome: 'Compras' },
      update: {},
    }),
    prisma.departamento.upsert({
      where: { nome: 'RH' },
      create: { nome: 'RH' },
      update: {},
    }),
  ]);

  // ---------------------------------------------------------------------------
  // Usuários (1 por perfil)
  // ---------------------------------------------------------------------------
  const usuarios = await Promise.all([
    prisma.usuario.upsert({
      where: { email: 'alice@flowdesk.local' },
      create: {
        nome: 'Alice Solicitante',
        email: 'alice@flowdesk.local',
        senhaHash,
        perfil: 'SOLICITANTE',
        departamentoId: deptTI.id,
      },
      update: {},
    }),
    prisma.usuario.upsert({
      where: { email: 'bob@flowdesk.local' },
      create: {
        nome: 'Bob Gestor',
        email: 'bob@flowdesk.local',
        senhaHash,
        perfil: 'GESTOR',
        departamentoId: deptTI.id,
      },
      update: {},
    }),
    prisma.usuario.upsert({
      where: { email: 'carol@flowdesk.local' },
      create: {
        nome: 'Carol Compras',
        email: 'carol@flowdesk.local',
        senhaHash,
        perfil: 'COMPRAS',
        departamentoId: deptCompras.id,
      },
      update: {},
    }),
    prisma.usuario.upsert({
      where: { email: 'dan@flowdesk.local' },
      create: {
        nome: 'Dan Financeiro',
        email: 'dan@flowdesk.local',
        senhaHash,
        perfil: 'FINANCEIRO',
        departamentoId: deptFinanceiro.id,
      },
      update: {},
    }),
    prisma.usuario.upsert({
      where: { email: 'admin@flowdesk.local' },
      create: {
        nome: 'Admin FlowDesk',
        email: 'admin@flowdesk.local',
        senhaHash,
        perfil: 'ADMIN',
      },
      update: {},
    }),
  ]);

  // Bob (índice 1) é o gestor do departamento TI
  const gestor = usuarios[1]!;

  // Vincula Bob como gestor do departamento TI
  await prisma.departamento.update({
    where: { id: deptTI.id },
    data: { gestorId: gestor.id },
  });

  // ---------------------------------------------------------------------------
  // Configuração de SLA (prazos por etapa, em horas)
  // ---------------------------------------------------------------------------
  await Promise.all([
    prisma.configuracaoSLA.upsert({
      where: { etapa: 'APROVACAO_GESTOR' },
      create: { etapa: 'APROVACAO_GESTOR', prazoHoras: 24 },
      update: {},
    }),
    prisma.configuracaoSLA.upsert({
      where: { etapa: 'COTACAO' },
      create: { etapa: 'COTACAO', prazoHoras: 72 },
      update: {},
    }),
    prisma.configuracaoSLA.upsert({
      where: { etapa: 'APROVACAO_FINANCEIRA' },
      create: { etapa: 'APROVACAO_FINANCEIRA', prazoHoras: 24 },
      update: {},
    }),
  ]);

  // ---------------------------------------------------------------------------
  // Configuração do sistema
  // ---------------------------------------------------------------------------
  await prisma.configuracaoSistema.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      // Cotações abaixo de R$ 5.000 pulam a etapa de aprovação financeira
      limiteDispensaAprovacaoFinanceira: 5000,
    },
    update: {},
  });

  console.log('✓ Departamentos:', [deptTI, deptFinanceiro, deptCompras, deptRH].map((d) => d.nome).join(', '));
  console.log('✓ Usuários criados:');
  console.log(`    alice@flowdesk.local   → SOLICITANTE  (depto: TI)`);
  console.log(`    bob@flowdesk.local     → GESTOR        (depto: TI, gestor do depto)`);
  console.log(`    carol@flowdesk.local   → COMPRAS       (depto: Compras)`);
  console.log(`    dan@flowdesk.local     → FINANCEIRO    (depto: Financeiro)`);
  console.log(`    admin@flowdesk.local   → ADMIN`);
  console.log(`    Senha de todos: ${SENHA_EXEMPLO}`);
  console.log('✓ SLA: Gestor 24h · Cotação 72h · Financeiro 24h');
  console.log('✓ Limite dispensa aprovação financeira: R$ 5.000,00');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
