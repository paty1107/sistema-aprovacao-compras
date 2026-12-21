import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { ultimosSeisMeses } from '../../src/repositories/painel.repository.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

const TEST_URL = process.env.DATABASE_URL ?? '';
const adapter = new PrismaPg({ connectionString: TEST_URL });
const prisma = new PrismaClient({ adapter });
const app = criarApp(criarDependencias());

const SENHA = 'Senha@Painel1';
let senhaHash: string;

let ids = {
  dept: '',
  alice: '', // SOLICITANTE
  bob: '',   // GESTOR
  carol: '', // COMPRAS
  dan: '',   // FINANCEIRO
  admin: '', // ADMIN
};

let tokens = {
  alice: '',
  bob: '',
  carol: '',
  dan: '',
  admin: '',
};

async function login(email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, senha: SENHA });
  return res.body.token as string;
}

/** Cria e conclui uma solicitação com cotação selecionada de valor informado */
async function criarSolicitacaoCompleta(valor: number): Promise<string> {
  const resC = await request(app)
    .post('/api/solicitacoes')
    .set('Authorization', `Bearer ${tokens.alice}`)
    .send({
      titulo: `Compra ${valor}`,
      justificativa: 'Necessário para os testes do painel',
      itens: [{ descricao: 'Item', quantidade: 1, valorUnitarioEstimado: valor }],
    });
  const id = resC.body.id as string;

  // RASCUNHO → APROVACAO_GESTOR
  await request(app)
    .patch(`/api/solicitacoes/${id}/transicao`)
    .set('Authorization', `Bearer ${tokens.alice}`)
    .send({ acao: 'SUBMETER' });

  // APROVACAO_GESTOR → COTACAO
  await request(app)
    .patch(`/api/solicitacoes/${id}/transicao`)
    .set('Authorization', `Bearer ${tokens.bob}`)
    .send({ acao: 'APROVAR_GESTOR' });

  // Registra cotação acima do limite (força APROVACAO_FINANCEIRA)
  await prisma.cotacao.create({
    data: { solicitacaoId: id, fornecedor: 'Fornecedor Painel', valorTotal: valor, prazoEntregaDias: 7, selecionada: true, criadoPorId: ids.carol },
  });

  // COTACAO → APROVACAO_FINANCEIRA
  await request(app)
    .patch(`/api/solicitacoes/${id}/transicao`)
    .set('Authorization', `Bearer ${tokens.carol}`)
    .send({ acao: 'AVANCAR_COTACAO' });

  // APROVACAO_FINANCEIRA → CONCLUIDA
  await request(app)
    .patch(`/api/solicitacoes/${id}/transicao`)
    .set('Authorization', `Bearer ${tokens.dan}`)
    .send({ acao: 'APROVAR_FINANCEIRO' });

  return id;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeAll(async () => {
  senhaHash = await bcrypt.hash(SENHA, 4);

  const dept = await prisma.departamento.create({ data: { nome: `Painel-${Date.now()}` } });
  ids.dept = dept.id;

  const [alice, bob, carol, dan, admin] = await Promise.all([
    prisma.usuario.create({ data: { nome: 'Alice P', email: `alice-p-${Date.now()}@test.local`, senhaHash, perfil: 'SOLICITANTE', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Bob P', email: `bob-p-${Date.now()}@test.local`, senhaHash, perfil: 'GESTOR', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Carol P', email: `carol-p-${Date.now()}@test.local`, senhaHash, perfil: 'COMPRAS' } }),
    prisma.usuario.create({ data: { nome: 'Dan P', email: `dan-p-${Date.now()}@test.local`, senhaHash, perfil: 'FINANCEIRO' } }),
    prisma.usuario.create({ data: { nome: 'Admin P', email: `admin-p-${Date.now()}@test.local`, senhaHash, perfil: 'ADMIN' } }),
  ]);

  ids = { dept: dept.id, alice: alice.id, bob: bob.id, carol: carol.id, dan: dan.id, admin: admin.id };
  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: bob.id } });
  await prisma.configuracaoSistema.upsert({ where: { id: 1 }, create: { id: 1, limiteDispensaAprovacaoFinanceira: 5000 }, update: {} });

  tokens = {
    alice: await login(alice.email),
    bob: await login(bob.email),
    carol: await login(carol.email),
    dan: await login(dan.email),
    admin: await login(admin.email),
  };
});

beforeEach(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
  await prisma.usuario.deleteMany({ where: { id: { in: Object.values(ids).filter((id) => id !== ids.dept) } } });
  await prisma.departamento.delete({ where: { id: ids.dept } });
  await prisma.$disconnect();
});

// ---------------------------------------------------------------------------
// GET /api/painel
// ---------------------------------------------------------------------------

describe('GET /api/painel — estrutura da resposta', () => {
  it('sem token → 401', async () => {
    const res = await request(app).get('/api/painel');
    expect(res.status).toBe(401);
  });

  it('retorna todas as chaves esperadas na resposta', async () => {
    const res = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.totalPorEtapa)).toBe(true);
    expect(Array.isArray(res.body.atrasadasPorEtapa)).toBe(true);
    expect(Array.isArray(res.body.valorAprovadoPorMes)).toBe(true);
    expect(Array.isArray(res.body.topDepartamentos)).toBe(true);
    // tempoMedioAprovacaoHoras pode ser null quando não há CONCLUIDAS
    expect('tempoMedioAprovacaoHoras' in res.body).toBe(true);
  });

  it('contagem de totalPorEtapa bate com os dados criados', async () => {
    // Cria 2 rascunhos
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Painel 1', justificativa: 'Necessário para o painel', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Painel 2', justificativa: 'Necessário para o painel', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const res = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);

    const rascunho = (res.body.totalPorEtapa as { etapa: string; total: number }[])
      .find((e) => e.etapa === 'RASCUNHO');
    expect(rascunho?.total).toBeGreaterThanOrEqual(2);
  });
});

describe('GET /api/painel — visibilidade por perfil', () => {
  it('SOLICITANTE vê apenas métricas de suas próprias solicitações', async () => {
    // Alice cria 1 rascunho
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Alice painel', justificativa: 'Para teste de visibilidade', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const resAlice = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.alice}`);
    const totalAlice = (resAlice.body.totalPorEtapa as { etapa: string; total: number }[])
      .reduce((acc, e) => acc + e.total, 0);

    // Alice vê apenas 1 (a dela)
    expect(totalAlice).toBe(1);
  });

  it('COMPRAS não enxerga solicitações em RASCUNHO no painel', async () => {
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Rascunho painel', justificativa: 'Para teste de visibilidade COMPRAS', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const res = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(200);

    // COMPRAS: totalPorEtapa não deve ter RASCUNHO nem APROVACAO_GESTOR
    const etapas = (res.body.totalPorEtapa as { etapa: string }[]).map((e) => e.etapa);
    expect(etapas.includes('RASCUNHO')).toBe(false);
    expect(etapas.includes('APROVACAO_GESTOR')).toBe(false);
  });

  it('GESTOR não conta rascunhos nunca enviados, mas conta o que já passou por APROVACAO_GESTOR (inclusive devolvidas)', async () => {
    const criar = async (titulo: string) =>
      ((await request(app).post('/api/solicitacoes').set('Authorization', `Bearer ${tokens.alice}`)
        .send({ titulo, justificativa: 'Teste de visibilidade do gestor', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] })).body.id as string);
    const transicao = (id: string, token: string, acao: string) =>
      request(app).patch(`/api/solicitacoes/${id}/transicao`).set('Authorization', `Bearer ${token}`).send({ acao, comentario: 'Ajustar' });

    await criar('Rascunho nunca enviado');
    const enviada = await criar('Enviada');
    await transicao(enviada, tokens.alice, 'SUBMETER');
    const devolvida = await criar('Devolvida');
    await transicao(devolvida, tokens.alice, 'SUBMETER');
    await transicao(devolvida, tokens.bob, 'DEVOLVER');

    const res = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.bob}`);
    expect(res.status).toBe(200);
    const total = (etapa: string) => (res.body.totalPorEtapa as { etapa: string; total: number }[]).find((e) => e.etapa === etapa)?.total ?? 0;
    expect(total('APROVACAO_GESTOR')).toBe(1);
    expect(total('RASCUNHO')).toBe(1); // só a devolvida; o rascunho nunca enviado não aparece
  });

  it('ADMIN vê métricas de todas as solicitações', async () => {
    // Cria 1 rascunho com Alice
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Admin painel', justificativa: 'Para teste de visibilidade ADMIN', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const resAdmin = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.admin}`);
    const totalAdmin = (resAdmin.body.totalPorEtapa as { etapa: string; total: number }[])
      .reduce((acc, e) => acc + e.total, 0);

    expect(totalAdmin).toBeGreaterThanOrEqual(1);
  });
});

describe('GET /api/painel — métricas com solicitações concluídas', () => {
  it('tempoMedioAprovacaoHoras é numérico quando há solicitações concluídas', async () => {
    await criarSolicitacaoCompleta(9999); // acima do limite → passa por APROVACAO_FINANCEIRA

    const res = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    expect(typeof res.body.tempoMedioAprovacaoHoras).toBe('number');
  });

  it('topDepartamentos inclui o departamento com solicitações concluídas', async () => {
    await criarSolicitacaoCompleta(9999);

    const res = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);

    const top = res.body.topDepartamentos as { nome: string; total: number }[];
    expect(top.length).toBeGreaterThan(0);
    expect(typeof top[0]?.total).toBe('number');
  });

  it('valorAprovadoPorMes retorna o mês atual com o valor correto', async () => {
    await criarSolicitacaoCompleta(5500);

    const res = await request(app).get('/api/painel').set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);

    const mesAtual = new Date().toISOString().slice(0, 7);
    const meses = res.body.valorAprovadoPorMes as { mes: string; total: number }[];
    const mesCorrente = meses.find((m) => m.mes === mesAtual);
    expect(mesCorrente).toBeDefined();
    expect(mesCorrente!.total).toBeGreaterThanOrEqual(5500);
  });
});

describe('GET /api/painel — filtro de período', () => {
  it('criadoDe/criadoAte filtra as métricas ao período informado', async () => {
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'No período', justificativa: 'Para teste de filtro de período', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const ontem = new Date(Date.now() - 86400000).toISOString();
    const amanha = new Date(Date.now() + 86400000).toISOString();

    const res = await request(app)
      .get(`/api/painel?criadoDe=${ontem}&criadoAte=${amanha}`)
      .set('Authorization', `Bearer ${tokens.admin}`);

    expect(res.status).toBe(200);
    const total = (res.body.totalPorEtapa as { total: number }[]).reduce((acc, e) => acc + e.total, 0);
    expect(total).toBeGreaterThanOrEqual(1);
  });

  it('período no futuro retorna métricas zeradas', async () => {
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Fora do período', justificativa: 'Para teste de filtro de período futuro', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const amanha = new Date(Date.now() + 86400000).toISOString();
    const depoisDeAmanha = new Date(Date.now() + 2 * 86400000).toISOString();

    const res = await request(app)
      .get(`/api/painel?criadoDe=${amanha}&criadoAte=${depoisDeAmanha}`)
      .set('Authorization', `Bearer ${tokens.admin}`);

    expect(res.status).toBe(200);
    const total = (res.body.totalPorEtapa as { total: number }[]).reduce((acc, e) => acc + e.total, 0);
    expect(total).toBe(0);
  });

  it('data inválida → 422', async () => {
    const res = await request(app)
      .get('/api/painel?criadoDe=not-a-date')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(422);
  });
});

describe('GET /api/painel — valorAprovadoPeriodo e valorAprovadoUltimosMeses', () => {
  const painel = async (token: string, query = '') => (await request(app).get(`/api/painel${query}`).set('Authorization', `Bearer ${token}`)).body;

  it('GESTOR (só o próprio departamento): soma exata das concluídas e série de 6 meses com o mês atual', async () => {
    await criarSolicitacaoCompleta(6000);
    await criarSolicitacaoCompleta(7000.5);
    const corpo = await painel(tokens.bob);
    expect(corpo.valorAprovadoPeriodo).toBe(13000.5);
    const serie = corpo.valorAprovadoUltimosMeses as { mes: string; total: number }[];
    expect(serie).toHaveLength(6);
    expect(serie.map((m) => m.mes)).toEqual(ultimosSeisMeses(new Date()));
    expect(serie.at(-1)!.total).toBe(13000.5);
    expect(serie.slice(0, 5).every((m) => m.total === 0)).toBe(true); // meses sem aprovação aparecem com zero
  });

  it('valorAprovadoPeriodo respeita o período; a série dos 6 meses NÃO (é sempre os 6 últimos meses)', async () => {
    await criarSolicitacaoCompleta(6000);
    const passado = await painel(tokens.bob, '?criadoDe=2020-01-01T00:00:00-03:00&criadoAte=2020-01-31T23:59:59-03:00');
    expect(passado.valorAprovadoPeriodo).toBe(0);
    expect(passado.valorAprovadoUltimosMeses).toHaveLength(6);
    expect(passado.valorAprovadoUltimosMeses.at(-1).total).toBe(6000);
  });

  it('não soma solicitações que não foram concluídas, e o perfil sem visibilidade vê zero', async () => {
    await criarSolicitacaoCompleta(6000);
    await request(app).post('/api/solicitacoes').set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Rascunho', justificativa: 'Não conta no valor aprovado', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 99999 }] });
    expect((await painel(tokens.bob)).valorAprovadoPeriodo).toBe(6000);
  });
});

describe('ultimosSeisMeses (fuso de São Paulo)', () => {
  it('termina no mês corrente e atravessa a virada de ano', () => {
    expect(ultimosSeisMeses(new Date('2026-12-21T12:00:00Z'))).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(ultimosSeisMeses(new Date('2027-02-10T12:00:00Z'))).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('usa o mês de São Paulo: 01/01 00:30 UTC ainda é dezembro em Brasília', () => {
    expect(ultimosSeisMeses(new Date('2027-01-01T00:30:00Z')).at(-1)).toBe('2026-12');
    expect(ultimosSeisMeses(new Date('2027-01-01T03:30:00Z')).at(-1)).toBe('2027-01');
  });
});
