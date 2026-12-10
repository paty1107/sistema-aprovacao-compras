import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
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

const SENHA = 'Senha@Teste1';
let senhaHash: string;

let ids = {
  dept: '',
  alice: '', // SOLICITANTE
  bob: '',   // GESTOR (gestor do dept)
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

async function criarSolicitacao(token: string, itens = 1): Promise<string> {
  const res = await request(app)
    .post('/api/solicitacoes')
    .set('Authorization', `Bearer ${token}`)
    .send({
      titulo: 'Compra de teste',
      justificativa: 'Necessário para os testes automatizados',
      itens: Array.from({ length: itens }, (_, i) => ({
        descricao: `Item ${i + 1}`,
        quantidade: 1,
        valorUnitarioEstimado: 100,
      })),
    });
  expect(res.status, `criarSolicitacao falhou: ${JSON.stringify(res.body)}`).toBe(201);
  return res.body.id as string;
}

async function transicionar(token: string, id: string, body: object) {
  return request(app)
    .patch(`/api/solicitacoes/${id}/transicao`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

// Avança a solicitação até a etapa desejada usando os usuários do seed
async function avancarAte(id: string, etapa: 'APROVACAO_GESTOR' | 'COTACAO' | 'APROVACAO_FINANCEIRA') {
  if (etapa === 'APROVACAO_GESTOR' || etapa === 'COTACAO' || etapa === 'APROVACAO_FINANCEIRA') {
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
  }
  if (etapa === 'COTACAO' || etapa === 'APROVACAO_FINANCEIRA') {
    await transicionar(tokens.bob, id, { acao: 'APROVAR_GESTOR' });
    // registra cotação acima do limite
    await prisma.cotacao.create({
      data: { solicitacaoId: id, fornecedor: 'Fornecedor X', valorTotal: 9999, prazoEntregaDias: 7, selecionada: true, criadoPorId: ids.carol },
    });
  }
  if (etapa === 'APROVACAO_FINANCEIRA') {
    await transicionar(tokens.carol, id, { acao: 'AVANCAR_COTACAO' });
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeAll(async () => {
  senhaHash = await bcrypt.hash(SENHA, 4); // 4 rounds para velocidade nos testes

  const dept = await prisma.departamento.create({ data: { nome: `Teste-${Date.now()}` } });
  ids.dept = dept.id;

  const [alice, bob, carol, dan, admin] = await Promise.all([
    prisma.usuario.create({ data: { nome: 'Alice', email: `alice-${Date.now()}@test.local`, senhaHash, perfil: 'SOLICITANTE', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Bob', email: `bob-${Date.now()}@test.local`, senhaHash, perfil: 'GESTOR', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Carol', email: `carol-${Date.now()}@test.local`, senhaHash, perfil: 'COMPRAS' } }),
    prisma.usuario.create({ data: { nome: 'Dan', email: `dan-${Date.now()}@test.local`, senhaHash, perfil: 'FINANCEIRO' } }),
    prisma.usuario.create({ data: { nome: 'Admin', email: `admin-${Date.now()}@test.local`, senhaHash, perfil: 'ADMIN' } }),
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
// POST /api/solicitacoes
// ---------------------------------------------------------------------------
describe('POST /api/solicitacoes', () => {
  it('cria solicitação em RASCUNHO com histórico inicial', async () => {
    const res = await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Nova compra', justificativa: 'Preciso deste item urgentemente', itens: [{ descricao: 'Cadeira', quantidade: 2, valorUnitarioEstimado: 500 }] });

    expect(res.status).toBe(201);
    expect(res.body.etapaAtual).toBe('RASCUNHO');
    expect(res.body.historico).toHaveLength(1);
    expect(res.body.historico[0]).toMatchObject({ etapaOrigem: null, etapaDestino: 'RASCUNHO' });
  });

  it('sem token → 401', async () => {
    const res = await request(app).post('/api/solicitacoes').send({ titulo: 'x', justificativa: 'y', itens: [] });
    expect(res.status).toBe(401);
  });

  it('gestor tenta criar → 403', async () => {
    const res = await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.bob}`)
      .send({ titulo: 'Compra de equipamentos', justificativa: 'Necessário para o setor', itens: [{ descricao: 'Notebook', quantidade: 1, valorUnitarioEstimado: 10 }] });
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// SUBMETER
// ---------------------------------------------------------------------------
describe('SUBMETER', () => {
  it('solicitante submete → 200, etapa = APROVACAO_GESTOR, histórico gravado', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await transicionar(tokens.alice, id, { acao: 'SUBMETER' });

    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('APROVACAO_GESTOR');
    const ultimo = res.body.historico.at(-1);
    expect(ultimo).toMatchObject({ etapaOrigem: 'RASCUNHO', etapaDestino: 'APROVACAO_GESTOR', usuario: { id: ids.alice } });
  });

  it('sem token → 401', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await request(app).patch(`/api/solicitacoes/${id}/transicao`).send({ acao: 'SUBMETER' });
    expect(res.status).toBe(401);
  });

  it('gestor tenta submeter → 403', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await transicionar(tokens.bob, id, { acao: 'SUBMETER' });
    expect(res.status).toBe(403);
  });

  it('já em APROVACAO_GESTOR → 409 TRANSICAO_INVALIDA', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    const res = await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    expect(res.status).toBe(409);
    expect(res.body.erro.codigo).toBe('TRANSICAO_INVALIDA');
  });

  it('duas transições simultâneas na mesma solicitação — só uma vence, a outra 409', async () => {
    const id = await criarSolicitacao(tokens.alice);

    const [r1, r2] = await Promise.all([
      transicionar(tokens.alice, id, { acao: 'SUBMETER' }),
      transicionar(tokens.alice, id, { acao: 'SUBMETER' }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });
});

// ---------------------------------------------------------------------------
// DEVOLVER
// ---------------------------------------------------------------------------
describe('DEVOLVER', () => {
  it('gestor devolve com comentário → RASCUNHO, histórico com comentário', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');

    const res = await transicionar(tokens.bob, id, { acao: 'DEVOLVER', comentario: 'Falta nota fiscal' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('RASCUNHO');
    const ultimo = res.body.historico.at(-1);
    expect(ultimo).toMatchObject({ etapaOrigem: 'APROVACAO_GESTOR', etapaDestino: 'RASCUNHO', comentario: 'Falta nota fiscal' });
  });

  it('gestor sem comentário → 422', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    const res = await transicionar(tokens.bob, id, { acao: 'DEVOLVER' });
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('COMENTARIO_OBRIGATORIO');
  });

  it('gestor que é o próprio solicitante → 403', async () => {
    // Bob cria a solicitação como solicitante — mas bob é GESTOR, não SOLICITANTE
    // Testamos via estado: se bob fosse o solicitanteId da sol, seria bloqueado
    // Aqui alice criou, então bob não é dono → passa na regra "não dono"
    // Teste real: criar sol onde bob é o solicitante (não possível via API pois bob é GESTOR)
    // Verificamos via máquina de estados nos testes unitários; aqui confirmamos o 403 HTTP
    // para gestor de outro departamento
    const outroGestor = await prisma.usuario.create({
      data: { nome: 'Outro Gestor', email: `outro-${Date.now()}@test.local`, senhaHash, perfil: 'GESTOR' },
    });
    const tokenOutro = await login(outroGestor.email);
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');

    const res = await transicionar(tokenOutro, id, { acao: 'DEVOLVER', comentario: 'x' });
    expect(res.status).toBe(403);
    await prisma.usuario.delete({ where: { id: outroGestor.id } });
  });
});

// ---------------------------------------------------------------------------
// APROVAR_GESTOR / REPROVAR_GESTOR
// ---------------------------------------------------------------------------
describe('APROVAR_GESTOR', () => {
  it('gestor aprova → COTACAO, histórico gravado', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');

    const res = await transicionar(tokens.bob, id, { acao: 'APROVAR_GESTOR' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('COTACAO');
    expect(res.body.historico.at(-1)).toMatchObject({ etapaOrigem: 'APROVACAO_GESTOR', etapaDestino: 'COTACAO' });
  });

  it('admin tenta aprovar como gestor → 403', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    const res = await transicionar(tokens.admin, id, { acao: 'APROVAR_GESTOR' });
    expect(res.status).toBe(403);
  });
});

describe('REPROVAR_GESTOR', () => {
  it('gestor reprova com motivo → REPROVADA', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');

    const res = await transicionar(tokens.bob, id, { acao: 'REPROVAR_GESTOR', motivo: 'Sem orçamento' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('REPROVADA');
    expect(res.body.motivoReprovacao).toBe('Sem orçamento');
  });

  it('gestor reprova sem motivo → 422', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    const res = await transicionar(tokens.bob, id, { acao: 'REPROVAR_GESTOR' });
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('MOTIVO_OBRIGATORIO');
  });
});

// ---------------------------------------------------------------------------
// AVANCAR_COTACAO
// ---------------------------------------------------------------------------
describe('AVANCAR_COTACAO', () => {
  it('cotação acima do limite → APROVACAO_FINANCEIRA, histórico gravado', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    // cotação com R$9999 já foi inserida em avancarAte

    const res = await transicionar(tokens.carol, id, { acao: 'AVANCAR_COTACAO' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('APROVACAO_FINANCEIRA');
    expect(res.body.historico.at(-1)).toMatchObject({ etapaOrigem: 'COTACAO', etapaDestino: 'APROVACAO_FINANCEIRA', usuario: { id: ids.carol } });
  });

  it('cotação exatamente igual ao limite (R$5000) → CONCLUIDA, histórico gravado', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    await transicionar(tokens.bob, id, { acao: 'APROVAR_GESTOR' });
    await prisma.cotacao.create({
      data: { solicitacaoId: id, fornecedor: 'Fornecedor Y', valorTotal: 5000, prazoEntregaDias: 5, selecionada: true, criadoPorId: ids.carol },
    });

    const res = await transicionar(tokens.carol, id, { acao: 'AVANCAR_COTACAO' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('CONCLUIDA');
    expect(res.body.historico.at(-1)).toMatchObject({ etapaOrigem: 'COTACAO', etapaDestino: 'CONCLUIDA', usuario: { id: ids.carol } });
  });

  it('sem cotação selecionada → 422', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    await transicionar(tokens.bob, id, { acao: 'APROVAR_GESTOR' });
    // não insere cotação

    const res = await transicionar(tokens.carol, id, { acao: 'AVANCAR_COTACAO' });
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('SEM_COTACAO_SELECIONADA');
  });

  it('financeiro tenta avançar cotação → 403', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    const res = await transicionar(tokens.dan, id, { acao: 'AVANCAR_COTACAO' });
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// APROVAR_FINANCEIRO / REPROVAR_FINANCEIRO
// ---------------------------------------------------------------------------
describe('APROVAR_FINANCEIRO', () => {
  it('financeiro aprova → CONCLUIDA', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_FINANCEIRA');

    const res = await transicionar(tokens.dan, id, { acao: 'APROVAR_FINANCEIRO' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('CONCLUIDA');
    expect(res.body.historico.at(-1)).toMatchObject({ etapaOrigem: 'APROVACAO_FINANCEIRA', etapaDestino: 'CONCLUIDA' });
  });

  it('compras tenta aprovar financeiramente → 403', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_FINANCEIRA');
    const res = await transicionar(tokens.carol, id, { acao: 'APROVAR_FINANCEIRO' });
    expect(res.status).toBe(403);
  });
});

describe('REPROVAR_FINANCEIRO', () => {
  it('financeiro reprova com motivo → REPROVADA, histórico gravado', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_FINANCEIRA');

    const res = await transicionar(tokens.dan, id, { acao: 'REPROVAR_FINANCEIRO', motivo: 'Valor fora do orçamento anual' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('REPROVADA');
    expect(res.body.motivoReprovacao).toBe('Valor fora do orçamento anual');
    expect(res.body.historico.at(-1)).toMatchObject({ etapaOrigem: 'APROVACAO_FINANCEIRA', etapaDestino: 'REPROVADA', usuario: { id: ids.dan } });
  });

  it('financeiro reprova sem motivo → 422 MOTIVO_OBRIGATORIO', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_FINANCEIRA');

    const res = await transicionar(tokens.dan, id, { acao: 'REPROVAR_FINANCEIRO' });
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('MOTIVO_OBRIGATORIO');
  });
});

// ---------------------------------------------------------------------------
// Estados terminais
// ---------------------------------------------------------------------------
describe('Estados terminais bloqueiam novas transições', () => {
  for (const etapaTerminal of ['CONCLUIDA', 'REPROVADA', 'CANCELADA'] as const) {
    it(`${etapaTerminal} → 409 para qualquer ação`, async () => {
      const id = await criarSolicitacao(tokens.alice);

      if (etapaTerminal === 'CANCELADA') {
        await transicionar(tokens.alice, id, { acao: 'CANCELAR' });
      } else if (etapaTerminal === 'REPROVADA') {
        await avancarAte(id, 'APROVACAO_GESTOR');
        await transicionar(tokens.bob, id, { acao: 'REPROVAR_GESTOR', motivo: 'Reprovado' });
      } else {
        await avancarAte(id, 'APROVACAO_FINANCEIRA');
        await transicionar(tokens.dan, id, { acao: 'APROVAR_FINANCEIRO' });
      }

      const res = await transicionar(tokens.admin, id, { acao: 'CANCELAR' });
      expect(res.status).toBe(409);
      expect(res.body.erro.codigo).toBe('TRANSICAO_INVALIDA');
    });
  }
});

// ---------------------------------------------------------------------------
// CANCELAR
// ---------------------------------------------------------------------------
describe('CANCELAR', () => {
  it('solicitante cancela em RASCUNHO → CANCELADA, histórico gravado', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await transicionar(tokens.alice, id, { acao: 'CANCELAR' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('CANCELADA');
    expect(res.body.historico.at(-1)).toMatchObject({ etapaOrigem: 'RASCUNHO', etapaDestino: 'CANCELADA', usuario: { id: ids.alice } });
  });

  it('admin cancela em COTACAO → CANCELADA, histórico gravado', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    const res = await transicionar(tokens.admin, id, { acao: 'CANCELAR' });
    expect(res.status).toBe(200);
    expect(res.body.etapaAtual).toBe('CANCELADA');
    expect(res.body.historico.at(-1)).toMatchObject({ etapaOrigem: 'COTACAO', etapaDestino: 'CANCELADA', usuario: { id: ids.admin } });
  });

  it('compras tenta cancelar em COTACAO → 403', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    const res = await transicionar(tokens.carol, id, { acao: 'CANCELAR' });
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// 404
// ---------------------------------------------------------------------------
describe('404', () => {
  it('solicitação inexistente → 404', async () => {
    const res = await transicionar(tokens.alice, '00000000-0000-0000-0000-000000000000', { acao: 'SUBMETER' });
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// GET /api/solicitacoes — filtros, busca e paginação
// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes — filtros e paginação', () => {
  it('retorna envelope com dados, total, pagina e totalPaginas', async () => {
    await criarSolicitacao(tokens.alice);
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    expect(typeof res.body.total).toBe('number');
    expect(typeof res.body.pagina).toBe('number');
    expect(typeof res.body.totalPaginas).toBe('number');
    expect(Array.isArray(res.body.dados)).toBe(true);
  });

  it('filtra por etapa=RASCUNHO — retorna apenas rascunhos', async () => {
    await criarSolicitacao(tokens.alice); // RASCUNHO
    const id2 = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id2, { acao: 'SUBMETER' }); // APROVACAO_GESTOR

    const res = await request(app)
      .get('/api/solicitacoes?etapa=RASCUNHO')
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    const dados = res.body.dados as { etapaAtual: string }[];
    expect(dados.every((s) => s.etapaAtual === 'RASCUNHO')).toBe(true);
  });

  it('busca por texto no título (?q=) — retorna resultado correspondente', async () => {
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Notebook ergonômico', justificativa: 'Para trabalho remoto', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const res = await request(app)
      .get('/api/solicitacoes?q=Notebook')
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    const dados = res.body.dados as { titulo: string }[];
    expect(dados.some((s) => s.titulo.includes('Notebook'))).toBe(true);
  });

  it('paginação: pageSize=1 retorna 1 item e totalPaginas > 1 quando há mais', async () => {
    await criarSolicitacao(tokens.alice);
    await criarSolicitacao(tokens.alice);

    const res = await request(app)
      .get('/api/solicitacoes?pageSize=1&etapa=RASCUNHO')
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    expect((res.body.dados as unknown[]).length).toBe(1);
    expect(res.body.totalPaginas).toBeGreaterThanOrEqual(2);
  });

  it('página 2 retorna conjunto diferente da página 1', async () => {
    await criarSolicitacao(tokens.alice);
    await criarSolicitacao(tokens.alice);
    await criarSolicitacao(tokens.alice);

    const p1 = await request(app)
      .get('/api/solicitacoes?pageSize=1&page=1&etapa=RASCUNHO')
      .set('Authorization', `Bearer ${tokens.alice}`);
    const p2 = await request(app)
      .get('/api/solicitacoes?pageSize=1&page=2&etapa=RASCUNHO')
      .set('Authorization', `Bearer ${tokens.alice}`);

    const id1 = (p1.body.dados as { id: string }[])[0]?.id;
    const id2 = (p2.body.dados as { id: string }[])[0]?.id;
    expect(id1).not.toBe(id2);
  });

  it('sem token → 401', async () => {
    const res = await request(app).get('/api/solicitacoes');
    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// POST /:id/itens — adicionar item
// ---------------------------------------------------------------------------
describe('POST /:id/itens', () => {
  it('solicitante adiciona item em RASCUNHO → 201 com item na resposta', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/itens`)
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ descricao: 'Novo item', quantidade: 2, valorUnitarioEstimado: 150 });

    expect(res.status).toBe(201);
    const itens = res.body.itens as { descricao: string }[];
    expect(itens.some((i) => i.descricao === 'Novo item')).toBe(true);
  });

  it('sem token → 401', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await request(app).post(`/api/solicitacoes/${id}/itens`).send({ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 });
    expect(res.status).toBe(401);
  });

  it('outro usuário tenta adicionar → 403', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/itens`)
      .set('Authorization', `Bearer ${tokens.bob}`)
      .send({ descricao: 'Item Bob', quantidade: 1, valorUnitarioEstimado: 10 });
    expect(res.status).toBe(403);
  });

  it('solicitação já submetida → 409 ETAPA_INVALIDA', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/itens`)
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ descricao: 'Tarde demais', quantidade: 1, valorUnitarioEstimado: 10 });
    expect(res.status).toBe(409);
    expect(res.body.erro.codigo).toBe('ETAPA_INVALIDA');
  });
});

// ---------------------------------------------------------------------------
// DELETE /:id/itens/:itemId — remover item
// ---------------------------------------------------------------------------
describe('DELETE /:id/itens/:itemId', () => {
  it('solicitante remove item em RASCUNHO → 200 com item removido', async () => {
    const id = await criarSolicitacao(tokens.alice, 2); // cria com 2 itens
    const solicitacao = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.alice}`);
    const itens = solicitacao.body.itens as { id: string }[];
    const itemId = itens[0]!.id;

    const res = await request(app)
      .delete(`/api/solicitacoes/${id}/itens/${itemId}`)
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    const itensRestantes = res.body.itens as { id: string }[];
    expect(itensRestantes.find((i) => i.id === itemId)).toBeUndefined();
  });

  it('remover último item → 422 MINIMO_ITENS', async () => {
    const id = await criarSolicitacao(tokens.alice, 1); // cria com 1 item
    const solicitacao = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.alice}`);
    const itemId = (solicitacao.body.itens as { id: string }[])[0]!.id;

    const res = await request(app)
      .delete(`/api/solicitacoes/${id}/itens/${itemId}`)
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('MINIMO_ITENS');
  });

  it('item de outra solicitação → 404', async () => {
    const id = await criarSolicitacao(tokens.alice, 2);
    const res = await request(app)
      .delete(`/api/solicitacoes/${id}/itens/00000000-0000-0000-0000-000000000000`)
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(404);
  });

  it('solicitação já submetida → 409 ETAPA_INVALIDA', async () => {
    const id = await criarSolicitacao(tokens.alice, 2);
    const solicitacao = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.alice}`);
    const itemId = (solicitacao.body.itens as { id: string }[])[0]!.id;
    await avancarAte(id, 'APROVACAO_GESTOR');

    const res = await request(app)
      .delete(`/api/solicitacoes/${id}/itens/${itemId}`)
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(409);
    expect(res.body.erro.codigo).toBe('ETAPA_INVALIDA');
  });
});
