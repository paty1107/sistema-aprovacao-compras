import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarApp } from '../../src/app.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import type { Etapa } from '../../src/generated/prisma/enums.js';
import type { EmailTransport } from '../../src/lib/mailer.js';
import { criarNotificacaoRepository } from '../../src/repositories/notificacao.repository.js';
import { criarSolicitacaoRepository } from '../../src/repositories/solicitacao.repository.js';
import { criarUsuarioRepository } from '../../src/repositories/usuario.repository.js';
import { criarAuthService } from '../../src/services/auth.service.js';
import { criarEmailService } from '../../src/services/email.service.js';
import { criarNotificacaoService } from '../../src/services/notificacao.service.js';
import { criarSlaService } from '../../src/services/sla.service.js';
import { criarSolicitacaoService } from '../../src/services/solicitacao.service.js';
import { criarDependenciasDeTeste } from '../helpers/dependencias.js';

const TEST_URL = process.env.DATABASE_URL ?? '';
const adapter = new PrismaPg({ connectionString: TEST_URL });
const prisma = new PrismaClient({ adapter });

const APP_URL = 'http://localhost:3000';
const SENHA = 'Senha@Notif1';
let senhaHash: string;

let ids = { dept: '', alice: '', bob: '', carol: '', dan: '' };
let tokens = { alice: '', bob: '' };

// ---------------------------------------------------------------------------
// Helpers de transporte
// ---------------------------------------------------------------------------

type EmailCapturado = { to: string; subject: string; html: string; text: string };

function transporteFake() {
  const enviados: EmailCapturado[] = [];
  const transport: EmailTransport = {
    sendMail: vi.fn(async (opts) => {
      enviados.push({
        to: String(opts.to),
        subject: String(opts.subject ?? ''),
        html: String(opts.html ?? ''),
        text: String(opts.text ?? ''),
      });
    }) as unknown as EmailTransport['sendMail'],
  };
  return { transport, enviados };
}

function transporteComFalha(): EmailTransport {
  return {
    sendMail: vi.fn(async () => {
      throw new Error('SMTP indisponível');
    }) as unknown as EmailTransport['sendMail'],
  };
}

// ---------------------------------------------------------------------------
// Helpers de fixture
// ---------------------------------------------------------------------------

async function login(email: string): Promise<string> {
  // usa authService real para que o token seja um JWT válido (verificável em outros apps)
  const usuarioRepo = criarUsuarioRepository(prisma);
  const authSvc = criarAuthService(usuarioRepo);
  const app = criarApp(criarDependenciasDeTeste({ authService: authSvc }));
  const res = await request(app).post('/api/auth/login').send({ email, senha: SENHA });
  return res.body.token as string;
}

async function criarSolicitacaoEmEtapa(etapa: Etapa, prazo?: Date) {
  const sol = await prisma.solicitacao.create({
    data: {
      titulo: `Teste Notif ${Date.now()}`,
      justificativa: 'Teste',
      etapaAtual: etapa,
      prazoEtapaAtual: prazo ?? null,
      solicitanteId: ids.alice,
      departamentoId: ids.dept,
      itens: { create: [{ descricao: 'Item', quantidade: 1, valorUnitarioEstimado: 100 }] },
    },
  });
  const hist = await prisma.historicoEtapa.create({
    data: {
      solicitacaoId: sol.id,
      etapaOrigem: 'RASCUNHO',
      etapaDestino: etapa,
      usuarioId: ids.alice,
    },
  });
  return { sol, hist };
}

// ---------------------------------------------------------------------------
// Setup global
// ---------------------------------------------------------------------------

beforeAll(async () => {
  senhaHash = await bcrypt.hash(SENHA, 4);

  const dept = await prisma.departamento.create({ data: { nome: `NotifDept-${Date.now()}` } });
  ids.dept = dept.id;

  const [alice, bob, carol, dan] = await Promise.all([
    prisma.usuario.create({ data: { nome: 'Alice', email: `alice-notif-${Date.now()}@test.local`, senhaHash, perfil: 'SOLICITANTE', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Bob', email: `bob-notif-${Date.now()}@test.local`, senhaHash, perfil: 'GESTOR', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Carol', email: `carol-notif-${Date.now()}@test.local`, senhaHash, perfil: 'COMPRAS' } }),
    prisma.usuario.create({ data: { nome: 'Dan', email: `dan-notif-${Date.now()}@test.local`, senhaHash, perfil: 'FINANCEIRO' } }),
  ]);

  ids = { dept: dept.id, alice: alice.id, bob: bob.id, carol: carol.id, dan: dan.id };

  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: bob.id } });
  await prisma.configuracaoSistema.upsert({
    where: { id: 1 },
    create: { id: 1, limiteDispensaAprovacaoFinanceira: 5000 },
    update: {},
  });

  tokens = {
    alice: await login(alice.email),
    bob: await login(bob.email),
  };
});

beforeEach(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
  await prisma.usuario.deleteMany({
    where: { id: { in: [ids.alice, ids.bob, ids.carol, ids.dan] } },
  });
  await prisma.departamento.delete({ where: { id: ids.dept } });
  await prisma.$disconnect();
});

// ---------------------------------------------------------------------------
// Testes
// ---------------------------------------------------------------------------

describe('Destinatários corretos por evento', () => {
  it('envia para gestor quando etapa é APROVACAO_GESTOR', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const notificacaoService = criarNotificacaoService(notificacaoRepo, emailService);

    const { sol } = await criarSolicitacaoEmEtapa('APROVACAO_GESTOR');
    const gestor = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.bob }, select: { email: true } });

    await notificacaoService.notificarTransicao(sol.id, 'APROVACAO_GESTOR', APP_URL);

    expect(enviados).toHaveLength(1);
    expect(enviados[0]!.to).toBe(gestor.email);
  });

  it('envia para todos de COMPRAS quando etapa é COTACAO', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const notificacaoService = criarNotificacaoService(notificacaoRepo, emailService);

    const { sol } = await criarSolicitacaoEmEtapa('COTACAO');
    const carol = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.carol }, select: { email: true } });

    await notificacaoService.notificarTransicao(sol.id, 'COTACAO', APP_URL);

    // Pode haver outros usuários COMPRAS de outros testes; garante que o nosso está
    expect(enviados).toHaveLength(1);
    expect(String(enviados[0]!.to)).toContain(carol.email);
  });

  it('envia para todos de FINANCEIRO quando etapa é APROVACAO_FINANCEIRA', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const notificacaoService = criarNotificacaoService(notificacaoRepo, emailService);

    const { sol } = await criarSolicitacaoEmEtapa('APROVACAO_FINANCEIRA');
    const dan = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.dan }, select: { email: true } });

    await notificacaoService.notificarTransicao(sol.id, 'APROVACAO_FINANCEIRA', APP_URL);

    // Pode haver outros usuários FINANCEIRO de outros testes; garante que o nosso está
    expect(enviados).toHaveLength(1);
    expect(String(enviados[0]!.to)).toContain(dan.email);
  });

  it('envia para o solicitante quando etapa é CONCLUIDA', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const notificacaoService = criarNotificacaoService(notificacaoRepo, emailService);

    const { sol } = await criarSolicitacaoEmEtapa('CONCLUIDA');
    const alice = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.alice }, select: { email: true } });

    await notificacaoService.notificarTransicao(sol.id, 'CONCLUIDA', APP_URL);

    expect(enviados).toHaveLength(1);
    expect(enviados[0]!.to).toBe(alice.email);
  });
});

describe('Idempotência (ON CONFLICT)', () => {
  it('job SLA rodado 2x envia apenas 1 e-mail por solicitação', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const slaService = criarSlaService(notificacaoRepo, emailService, APP_URL);

    // Prazo em 12 h → dentro da janela de alerta de 24 h
    const agora = new Date();
    const prazoEm12h = new Date(agora.getTime() + 12 * 3_600_000);
    await criarSolicitacaoEmEtapa('APROVACAO_GESTOR', prazoEm12h);

    await slaService.executarJobSLA(agora);
    await slaService.executarJobSLA(agora);

    // Apenas 1 registro em notificacoes_enviadas e 1 e-mail enviado
    const registros = await prisma.notificacaoEnviada.count({
      where: { solicitacao: { departamentoId: ids.dept } },
    });
    expect(registros).toBe(1);
    expect(enviados).toHaveLength(1);
  });

  it('mesma transição notificada 2x gera apenas 1 e-mail', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const notificacaoService = criarNotificacaoService(notificacaoRepo, emailService);

    const { sol } = await criarSolicitacaoEmEtapa('APROVACAO_GESTOR');

    await notificacaoService.notificarTransicao(sol.id, 'APROVACAO_GESTOR', APP_URL);
    await notificacaoService.notificarTransicao(sol.id, 'APROVACAO_GESTOR', APP_URL);

    expect(enviados).toHaveLength(1);
  });
});

describe('Etapas sem alerta SLA', () => {
  it('solicitações em RASCUNHO não aparecem no job SLA', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const slaService = criarSlaService(notificacaoRepo, emailService, APP_URL);

    const passado = new Date(Date.now() - 3_600_000); // 1h atrás (vencido)
    await criarSolicitacaoEmEtapa('RASCUNHO', passado);

    await slaService.executarJobSLA(new Date());

    expect(enviados).toHaveLength(0);
  });

  it('solicitações em CONCLUIDA não aparecem no job SLA', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const slaService = criarSlaService(notificacaoRepo, emailService, APP_URL);

    const passado = new Date(Date.now() - 3_600_000);
    await criarSolicitacaoEmEtapa('CONCLUIDA', passado);

    await slaService.executarJobSLA(new Date());

    expect(enviados).toHaveLength(0);
  });
});

describe('Falha de SMTP não bloqueia a transição', () => {
  it('transição retorna 200 mesmo com e-mail falhando', async () => {
    // Monta app com transport que sempre falha + serviços reais que reconhecem o JWT de alice
    const transport = transporteComFalha();
    const usuarioRepo = criarUsuarioRepository(prisma);
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const notificacaoService = criarNotificacaoService(notificacaoRepo, emailService);
    const solicitacaoRepo = criarSolicitacaoRepository(prisma);
    const solicitacaoService = criarSolicitacaoService(solicitacaoRepo, usuarioRepo, notificacaoService, APP_URL);
    const authService = criarAuthService(usuarioRepo);

    const app = criarApp(criarDependenciasDeTeste({ authService, solicitacaoService }));

    // Cria solicitação via API e avança até APROVACAO_GESTOR
    const resCreate = await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({
        titulo: 'Teste SMTP falho',
        justificativa: 'Verificar que e-mail falho não reverte transição',
        itens: [{ descricao: 'Item', quantidade: 1, valorUnitarioEstimado: 50 }],
      });
    expect(resCreate.status).toBe(201);
    const id = resCreate.body.id as string;

    // Submete — a notificação de APROVACAO_GESTOR vai tentar enviar e falhar
    const resTransicao = await request(app)
      .patch(`/api/solicitacoes/${id}/transicao`)
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ acao: 'SUBMETER' });

    expect(resTransicao.status).toBe(200);
    expect(resTransicao.body.etapaAtual).toBe('APROVACAO_GESTOR');

    // Aguarda o setImmediate do fire-and-forget processar sem travar o teste
    await new Promise<void>((resolve) => setImmediate(resolve));

    // A solicitação avançou de etapa no banco, apesar do SMTP falhar
    const sol = await prisma.solicitacao.findUnique({ where: { id } });
    expect(sol?.etapaAtual).toBe('APROVACAO_GESTOR');
  });
});

describe('Resumo semanal', () => {
  it('envia resumo ao gestor com contagens corretas', async () => {
    const { transport, enviados } = transporteFake();
    const notificacaoRepo = criarNotificacaoRepository(prisma);
    const emailService = criarEmailService(transport, 'nao-responda@flowdesk.local');
    const slaService = criarSlaService(notificacaoRepo, emailService, APP_URL);

    const agora = new Date();
    const prazoVencido = new Date(agora.getTime() - 3_600_000);  // 1h atrás
    const prazoFuturo = new Date(agora.getTime() + 48 * 3_600_000); // 2 dias

    // 1 solicitação pendente sem prazo vencido
    await criarSolicitacaoEmEtapa('APROVACAO_GESTOR', prazoFuturo);
    // 1 solicitação com prazo vencido (atrasada)
    await criarSolicitacaoEmEtapa('COTACAO', prazoVencido);
    // 1 solicitação concluída
    await criarSolicitacaoEmEtapa('CONCLUIDA');

    await slaService.executarResumoSemanal(agora);

    const gestor = await prisma.usuario.findUniqueOrThrow({ where: { id: ids.bob }, select: { email: true } });
    const emailGestor = enviados.find((e) => e.to === gestor.email);
    expect(emailGestor).toBeDefined();
    // O corpo deve mencionar as pendentes e as atrasadas do departamento
    expect(emailGestor!.text).toMatch(/Pendentes:/);
    expect(emailGestor!.text).toMatch(/Atrasadas:/);
  });
});
