import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

const TEST_URL = process.env.DATABASE_URL ?? '';
const adapter = new PrismaPg({ connectionString: TEST_URL });
const prisma = new PrismaClient({ adapter });
const app = criarApp(criarDependencias());

const SENHA = 'Senha@Cotacao1';
let senhaHash: string;

let ids = { dept: '', alice: '', bob: '', carol: '', dan: '' };
let tokens = { alice: '', bob: '', carol: '', dan: '' };

async function login(email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, senha: SENHA });
  return res.body.token as string;
}

async function criarSolicitacaoEmCotacao(): Promise<string> {
  // Cria via API, depois avança até COTACAO via Prisma direto (mais rápido)
  const res = await request(app)
    .post('/api/solicitacoes')
    .set('Authorization', `Bearer ${tokens.alice}`)
    .send({
      titulo: 'Compra para cotação',
      justificativa: 'Necessário para os testes de cotação',
      itens: [{ descricao: 'Item A', quantidade: 1, valorUnitarioEstimado: 100 }],
    });
  expect(res.status).toBe(201);
  const id = res.body.id as string;

  // SUBMETER → APROVAR_GESTOR
  await request(app).patch(`/api/solicitacoes/${id}/transicao`).set('Authorization', `Bearer ${tokens.alice}`).send({ acao: 'SUBMETER' });
  await request(app).patch(`/api/solicitacoes/${id}/transicao`).set('Authorization', `Bearer ${tokens.bob}`).send({ acao: 'APROVAR_GESTOR' });

  return id;
}

beforeAll(async () => {
  senhaHash = await bcrypt.hash(SENHA, 4);

  const dept = await prisma.departamento.create({ data: { nome: `CotacaoDept-${Date.now()}` } });
  ids.dept = dept.id;

  const [alice, bob, carol, dan] = await Promise.all([
    prisma.usuario.create({ data: { nome: 'Alice', email: `alice-cot-${Date.now()}@test.local`, senhaHash, perfil: 'SOLICITANTE', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Bob', email: `bob-cot-${Date.now()}@test.local`, senhaHash, perfil: 'GESTOR', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Carol', email: `carol-cot-${Date.now()}@test.local`, senhaHash, perfil: 'COMPRAS' } }),
    prisma.usuario.create({ data: { nome: 'Dan', email: `dan-cot-${Date.now()}@test.local`, senhaHash, perfil: 'FINANCEIRO' } }),
  ]);

  ids = { dept: dept.id, alice: alice.id, bob: bob.id, carol: carol.id, dan: dan.id };

  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: bob.id } });
  await prisma.configuracaoSistema.upsert({ where: { id: 1 }, create: { id: 1, limiteDispensaAprovacaoFinanceira: 5000 }, update: {} });

  tokens = {
    alice: await login(alice.email),
    bob: await login(bob.email),
    carol: await login(carol.email),
    dan: await login(dan.email),
  };
});

beforeEach(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
  await prisma.usuario.deleteMany({ where: { id: { in: [ids.alice, ids.bob, ids.carol, ids.dan] } } });
  await prisma.departamento.delete({ where: { id: ids.dept } });
  await prisma.$disconnect();
});

// ---------------------------------------------------------------------------
// POST /:id/cotacoes
// ---------------------------------------------------------------------------
describe('POST /api/solicitacoes/:id/cotacoes', () => {
  it('COMPRAS registra cotação em COTACAO → 201', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/cotacoes`)
      .set('Authorization', `Bearer ${tokens.carol}`)
      .send({ fornecedor: 'Fornecedor ABC', valorTotal: 1500, prazoEntregaDias: 10 });

    expect(res.status).toBe(201);
    expect(res.body.fornecedor).toBe('Fornecedor ABC');
    expect(res.body.selecionada).toBe(false);
  });

  it('sem token → 401', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const res = await request(app).post(`/api/solicitacoes/${id}/cotacoes`).send({ fornecedor: 'X', valorTotal: 100, prazoEntregaDias: 1 });
    expect(res.status).toBe(401);
  });

  it('FINANCEIRO (ainda não vê a solicitação em cotação) tenta registrar → 404', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/cotacoes`)
      .set('Authorization', `Bearer ${tokens.dan}`)
      .send({ fornecedor: 'X', valorTotal: 100, prazoEntregaDias: 1 });
    expect(res.status).toBe(404);
  });

  it('GESTOR tenta registrar → 403', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/cotacoes`)
      .set('Authorization', `Bearer ${tokens.bob}`)
      .send({ fornecedor: 'X', valorTotal: 100, prazoEntregaDias: 1 });
    expect(res.status).toBe(403);
  });

  it('solicitação em RASCUNHO: COMPRAS não a vê → 404 (nem revela a etapa)', async () => {
    const res1 = await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Rascunho cotacao', justificativa: 'Teste de etapa inválida', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });
    const id = res1.body.id as string;

    const res = await request(app)
      .post(`/api/solicitacoes/${id}/cotacoes`)
      .set('Authorization', `Bearer ${tokens.carol}`)
      .send({ fornecedor: 'X', valorTotal: 100, prazoEntregaDias: 1 });
    expect(res.status).toBe(404);
    expect(res.body.erro.codigo).toBe('NAO_ENCONTRADO');
  });

  it('validação: valor negativo → 422', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/cotacoes`)
      .set('Authorization', `Bearer ${tokens.carol}`)
      .send({ fornecedor: 'X', valorTotal: -1, prazoEntregaDias: 1 });
    expect(res.status).toBe(422);
  });

  it('validação: prazo = 0 → 422', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/cotacoes`)
      .set('Authorization', `Bearer ${tokens.carol}`)
      .send({ fornecedor: 'X', valorTotal: 100, prazoEntregaDias: 0 });
    expect(res.status).toBe(422);
  });
});

// ---------------------------------------------------------------------------
// PATCH /:id/cotacoes/:cotacaoId — editar cotação
// ---------------------------------------------------------------------------
describe('PATCH /api/solicitacoes/:id/cotacoes/:cotacaoId', () => {
  it('COMPRAS edita fornecedor e valor → 200 com dados atualizados', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const c = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'Original', valorTotal: 500, prazoEntregaDias: 5, criadoPorId: ids.carol } });

    const res = await request(app)
      .patch(`/api/solicitacoes/${id}/cotacoes/${c.id}`)
      .set('Authorization', `Bearer ${tokens.carol}`)
      .send({ fornecedor: 'Atualizado', valorTotal: 750 });

    expect(res.status).toBe(200);
    expect(res.body.fornecedor).toBe('Atualizado');
    expect(Number(res.body.valorTotal)).toBe(750);
  });

  it('FINANCEIRO (não vê a solicitação) tenta editar → 404', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const c = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'F', valorTotal: 500, prazoEntregaDias: 3, criadoPorId: ids.carol } });
    const res = await request(app)
      .patch(`/api/solicitacoes/${id}/cotacoes/${c.id}`)
      .set('Authorization', `Bearer ${tokens.dan}`)
      .send({ fornecedor: 'Hacker' });
    expect(res.status).toBe(404);
  });

  it('rascunho (COMPRAS não vê) → 404; o 409 de etapa vale para quem vê (ver cotacao-gestao)', async () => {
    const res1 = await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Rascunho edit', justificativa: 'Teste de etapa inválida', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });
    const id = res1.body.id as string;
    const c = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'F', valorTotal: 100, prazoEntregaDias: 1, criadoPorId: ids.carol } });

    const res = await request(app)
      .patch(`/api/solicitacoes/${id}/cotacoes/${c.id}`)
      .set('Authorization', `Bearer ${tokens.carol}`)
      .send({ valorTotal: 200 });
    expect(res.status).toBe(404);
    expect(res.body.erro.codigo).toBe('NAO_ENCONTRADO');
  });

  it('validação: valor = 0 → 422', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const c = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'F', valorTotal: 100, prazoEntregaDias: 1, criadoPorId: ids.carol } });
    const res = await request(app)
      .patch(`/api/solicitacoes/${id}/cotacoes/${c.id}`)
      .set('Authorization', `Bearer ${tokens.carol}`)
      .send({ valorTotal: 0 });
    expect(res.status).toBe(422);
  });
});

// ---------------------------------------------------------------------------
// PATCH /:id/cotacoes/:cotacaoId/selecionar
// ---------------------------------------------------------------------------
describe('PATCH /api/solicitacoes/:id/cotacoes/:cotacaoId/selecionar', () => {
  it('COMPRAS seleciona cotação → 200, selecionada=true, outras=false', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const c1 = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'F1', valorTotal: 1000, prazoEntregaDias: 7, criadoPorId: ids.carol } });
    const c2 = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'F2', valorTotal: 800, prazoEntregaDias: 5, criadoPorId: ids.carol } });

    const res = await request(app)
      .patch(`/api/solicitacoes/${id}/cotacoes/${c2.id}/selecionar`)
      .set('Authorization', `Bearer ${tokens.carol}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(c2.id);
    expect(res.body.selecionada).toBe(true);

    const c1Atualizado = await prisma.cotacao.findUnique({ where: { id: c1.id } });
    expect(c1Atualizado?.selecionada).toBe(false);
  });

  it('FINANCEIRO (não vê a solicitação) tenta selecionar → 404', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const c = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'F', valorTotal: 500, prazoEntregaDias: 3, criadoPorId: ids.carol } });
    const res = await request(app)
      .patch(`/api/solicitacoes/${id}/cotacoes/${c.id}/selecionar`)
      .set('Authorization', `Bearer ${tokens.dan}`);
    expect(res.status).toBe(404);
  });

  it('cotação de outra solicitação → 404', async () => {
    const id1 = await criarSolicitacaoEmCotacao();
    const id2 = await criarSolicitacaoEmCotacao();
    const c = await prisma.cotacao.create({ data: { solicitacaoId: id2, fornecedor: 'F', valorTotal: 500, prazoEntregaDias: 3, criadoPorId: ids.carol } });

    const res = await request(app)
      .patch(`/api/solicitacoes/${id1}/cotacoes/${c.id}/selecionar`)
      .set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// GET /:id/cotacoes
// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes/:id/cotacoes', () => {
  it('lista cotações → 200 com array', async () => {
    const id = await criarSolicitacaoEmCotacao();
    await prisma.cotacao.createMany({
      data: [
        { solicitacaoId: id, fornecedor: 'F1', valorTotal: 1000, prazoEntregaDias: 7, criadoPorId: ids.carol },
        { solicitacaoId: id, fornecedor: 'F2', valorTotal: 800, prazoEntregaDias: 5, criadoPorId: ids.carol },
      ],
    });

    const res = await request(app).get(`/api/solicitacoes/${id}/cotacoes`).set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(200);
    expect((res.body as unknown[]).length).toBe(2);
  });

  it('sem token → 401', async () => {
    const id = await criarSolicitacaoEmCotacao();
    const res = await request(app).get(`/api/solicitacoes/${id}/cotacoes`);
    expect(res.status).toBe(401);
  });
});
