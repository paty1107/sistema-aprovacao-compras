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

  // ---------------------------------------------------------------------------
  // Solicitações de exemplo
  // ---------------------------------------------------------------------------
  const [alice, carol] = usuarios;
  if (!alice || !carol) throw new Error('Usuários de exemplo não encontrados');

  const agora = new Date();
  const horas = (h: number) => new Date(agora.getTime() + h * 3_600_000);

  // 1. Em APROVACAO_GESTOR — prazo no futuro (no prazo)
  const sol1 = await prisma.solicitacao.upsert({
    where: { numero: 1 },
    create: {
      numero: 1,
      titulo: 'Notebooks para equipe de TI',
      justificativa: '5 notebooks para onboarding do segundo semestre',
      etapaAtual: 'APROVACAO_GESTOR',
      etapaIniciadaEm: horas(-10),
      prazoEtapaAtual: horas(14), // vence em 14 h (no prazo)
      solicitanteId: alice.id,
      departamentoId: deptTI.id,
    },
    update: {},
  });
  await prisma.historicoEtapa.upsert({
    where: { id: `seed-h1-${sol1.id}`.slice(0, 36) },
    create: { id: `seed-h1-${sol1.id}`.slice(0, 36), solicitacaoId: sol1.id, etapaOrigem: 'RASCUNHO', etapaDestino: 'APROVACAO_GESTOR', usuarioId: alice.id },
    update: {},
  });

  // 2. Em APROVACAO_GESTOR — prazo vencido (atrasada)
  const sol2 = await prisma.solicitacao.upsert({
    where: { numero: 2 },
    create: {
      numero: 2,
      titulo: 'Cadeiras ergonômicas',
      justificativa: 'Substituição de cadeiras danificadas no setor RH',
      etapaAtual: 'APROVACAO_GESTOR',
      etapaIniciadaEm: horas(-48),
      prazoEtapaAtual: horas(-24), // venceu há 24 h (atrasada)
      solicitanteId: alice.id,
      departamentoId: deptTI.id,
    },
    update: {},
  });
  await prisma.historicoEtapa.upsert({
    where: { id: `seed-h2-${sol2.id}`.slice(0, 36) },
    create: { id: `seed-h2-${sol2.id}`.slice(0, 36), solicitacaoId: sol2.id, etapaOrigem: 'RASCUNHO', etapaDestino: 'APROVACAO_GESTOR', usuarioId: alice.id },
    update: {},
  });

  // 3. Em COTACAO — prazo vencido (atrasada)
  const sol3 = await prisma.solicitacao.upsert({
    where: { numero: 3 },
    create: {
      numero: 3,
      titulo: 'Licenças de software de design',
      justificativa: 'Renovação anual do pacote Adobe Creative Cloud',
      etapaAtual: 'COTACAO',
      etapaIniciadaEm: horas(-96),
      prazoEtapaAtual: horas(-10), // venceu há 10 h (atrasada)
      solicitanteId: alice.id,
      departamentoId: deptTI.id,
    },
    update: {},
  });
  await prisma.historicoEtapa.upsert({
    where: { id: `seed-h3a-${sol3.id}`.slice(0, 36) },
    create: { id: `seed-h3a-${sol3.id}`.slice(0, 36), solicitacaoId: sol3.id, etapaOrigem: 'RASCUNHO', etapaDestino: 'APROVACAO_GESTOR', usuarioId: alice.id },
    update: {},
  });
  await prisma.historicoEtapa.upsert({
    where: { id: `seed-h3b-${sol3.id}`.slice(0, 36) },
    create: { id: `seed-h3b-${sol3.id}`.slice(0, 36), solicitacaoId: sol3.id, etapaOrigem: 'APROVACAO_GESTOR', etapaDestino: 'COTACAO', usuarioId: alice.id },
    update: {},
  });

  // 4. Em RASCUNHO — sem prazo (prazoEtapaAtual null, nunca atrasada)
  await prisma.solicitacao.upsert({
    where: { numero: 4 },
    create: {
      numero: 4,
      titulo: 'Materiais de escritório',
      justificativa: 'Papel, canetas e grampos para o trimestre',
      etapaAtual: 'RASCUNHO',
      etapaIniciadaEm: horas(-200), // antigo, mas sem prazo
      prazoEtapaAtual: null,
      solicitanteId: alice.id,
      departamentoId: deptTI.id,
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
  console.log('✓ Solicitações de exemplo: #1 no prazo · #2 atrasada (gestor) · #3 atrasada (cotação) · #4 rascunho antigo sem prazo');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
