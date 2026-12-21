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

  it('gestor não vê rascunho alheio: tentar submeter → 404', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await transicionar(tokens.bob, id, { acao: 'SUBMETER' });
    expect(res.status).toBe(404);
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

  it('gestor de OUTRO departamento tenta devolver → 404 (não vê a solicitação)', async () => {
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
    expect(res.status).toBe(404);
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

  it('financeiro (não vê a solicitação em cotação) tenta avançar → 404', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    const res = await transicionar(tokens.dan, id, { acao: 'AVANCAR_COTACAO' });
    expect(res.status).toBe(404);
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
// GET /api/solicitacoes — filtros, busca e paginação (formato { data, meta })
// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes — filtros e paginação', () => {
  it('retorna envelope com data e meta { page, pageSize, total, totalPages }', async () => {
    await criarSolicitacao(tokens.alice);
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(typeof res.body.meta.total).toBe('number');
    expect(typeof res.body.meta.page).toBe('number');
    expect(typeof res.body.meta.totalPages).toBe('number');
    expect(typeof res.body.meta.pageSize).toBe('number');
  });

  it('cada linha traz valorEstimado (soma dos itens) e valorCotado (cotação selecionada ou null), sem expor os arrays', async () => {
    const semCotacao = await criarSolicitacao(tokens.alice, 3); // 3 itens x 100
    const comCotacao = await criarSolicitacao(tokens.alice, 2); // 2 itens x 100
    await prisma.solicitacao.update({ where: { id: comCotacao }, data: { etapaAtual: 'COTACAO' } });
    await prisma.cotacao.createMany({
      data: [
        { solicitacaoId: comCotacao, fornecedor: 'A', valorTotal: 150.5, prazoEntregaDias: 3, selecionada: true, criadoPorId: ids.carol },
        { solicitacaoId: comCotacao, fornecedor: 'B', valorTotal: 90, prazoEntregaDias: 5, selecionada: false, criadoPorId: ids.carol },
      ],
    });

    for (const query of ['', '?ordenarPor=valorTotal']) {
      const res = await request(app).get(`/api/solicitacoes${query}`).set('Authorization', `Bearer ${tokens.alice}`);
      const linhas = res.body.data as Record<string, unknown>[];
      const a = linhas.find((l) => l['id'] === semCotacao)!;
      const b = linhas.find((l) => l['id'] === comCotacao)!;
      expect(a).toMatchObject({ valorEstimado: 300, valorCotado: null });
      expect(b).toMatchObject({ valorEstimado: 200, valorCotado: 150.5 });
      expect(a).not.toHaveProperty('itens');
      expect(a).not.toHaveProperty('cotacoes');
    }
  });

  it('filtra por etapa=RASCUNHO — retorna apenas rascunhos', async () => {
    await criarSolicitacao(tokens.alice); // RASCUNHO
    const id2 = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id2, { acao: 'SUBMETER' }); // APROVACAO_GESTOR

    const res = await request(app)
      .get('/api/solicitacoes?etapa=RASCUNHO')
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    const data = res.body.data as { etapaAtual: string }[];
    expect(data.every((s) => s.etapaAtual === 'RASCUNHO')).toBe(true);
    expect(data.length).toBeGreaterThanOrEqual(1);
  });

  it('busca por texto no título (?busca=) — retorna resultado correspondente', async () => {
    await request(app)
      .post('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`)
      .send({ titulo: 'Notebook ergonômico', justificativa: 'Para trabalho remoto', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 }] });

    const res = await request(app)
      .get('/api/solicitacoes?busca=Notebook')
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    const data = res.body.data as { titulo: string }[];
    expect(data.some((s) => s.titulo.includes('Notebook'))).toBe(true);
  });

  it('paginação: pageSize=1 retorna 1 item e totalPages > 1 quando há mais', async () => {
    await criarSolicitacao(tokens.alice);
    await criarSolicitacao(tokens.alice);

    const res = await request(app)
      .get('/api/solicitacoes?pageSize=1&etapa=RASCUNHO')
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    expect((res.body.data as unknown[]).length).toBe(1);
    expect(res.body.meta.totalPages).toBeGreaterThanOrEqual(2);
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

    const idP1 = (p1.body.data as { id: string }[])[0]?.id;
    const idP2 = (p2.body.data as { id: string }[])[0]?.id;
    expect(idP1).not.toBe(idP2);
  });

  it('sem token → 401', async () => {
    const res = await request(app).get('/api/solicitacoes');
    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// GET /api/solicitacoes — visibilidade por perfil
// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes/:id — acoesPermitidas, destinoDasAcoes e devolvida', () => {
  const detalhe = async (token: string, id: string) => {
    const res = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${token}`);
    return res;
  };
  const acoes = async (token: string, id: string) => (await detalhe(token, id)).body.acoesPermitidas as string[];

  it('RASCUNHO: o dono pode editar, enviar e cancelar; o admin só cancela', async () => {
    const id = await criarSolicitacao(tokens.alice);
    expect(await acoes(tokens.alice, id)).toEqual(['EDITAR', 'SUBMETER', 'CANCELAR']);
    expect(await acoes(tokens.admin, id)).toEqual(['CANCELAR']);
  });

  it('APROVACAO_GESTOR: o gestor do departamento aprova, devolve ou reprova; o dono só cancela', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    expect(await acoes(tokens.bob, id)).toEqual(['APROVAR_GESTOR', 'DEVOLVER', 'REPROVAR_GESTOR']);
    expect(await acoes(tokens.alice, id)).toEqual(['CANCELAR']);
    expect(await acoes(tokens.admin, id)).toEqual(['CANCELAR']);
  });

  it('COTACAO: Compras só avança com cotação selecionada; o destino depende do valor (fonte única: o back-end)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    await transicionar(tokens.bob, id, { acao: 'APROVAR_GESTOR' });
    // sem cotação selecionada: Compras gerencia cotações, mas "avançar" fica indisponível (com o motivo)
    expect(await acoes(tokens.carol, id)).toEqual(['GERENCIAR_COTACOES']);
    const cot = await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'X', valorTotal: 9999999, prazoEntregaDias: 5, selecionada: true, criadoPorId: ids.carol } });

    let res = await detalhe(tokens.carol, id);
    expect(res.body.acoesPermitidas).toEqual(['GERENCIAR_COTACOES', 'AVANCAR_COTACAO']);
    expect(res.body.destinoDasAcoes.AVANCAR_COTACAO).toBe('APROVACAO_FINANCEIRA');

    await prisma.cotacao.update({ where: { id: cot.id }, data: { valorTotal: 1 } });
    res = await detalhe(tokens.carol, id);
    expect(res.body.destinoDasAcoes.AVANCAR_COTACAO).toBe('CONCLUIDA'); // abaixo do limite de dispensa
    expect(await acoes(tokens.bob, id)).toEqual([]); // o gestor não age em cotação
  });

  it('APROVACAO_FINANCEIRA: só o financeiro aprova ou reprova', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_FINANCEIRA');
    expect(await acoes(tokens.dan, id)).toEqual(['APROVAR_FINANCEIRO', 'REPROVAR_FINANCEIRO']);
    expect(await acoes(tokens.carol, id)).toEqual([]);
    expect(await acoes(tokens.admin, id)).toEqual(['CANCELAR']);
  });

  it('etapas finais: nenhuma ação, nem para o admin', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.admin, id, { acao: 'CANCELAR', comentario: 'x' });
    expect(await acoes(tokens.admin, id)).toEqual([]);
    expect(await acoes(tokens.alice, id)).toEqual([]);
  });

  it('as ações listadas são exatamente as que a transição aceita (mesma regra)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    const todas = ['SUBMETER', 'CANCELAR', 'DEVOLVER', 'APROVAR_GESTOR', 'REPROVAR_GESTOR', 'AVANCAR_COTACAO', 'APROVAR_FINANCEIRO', 'REPROVAR_FINANCEIRO'];
    const permitidas = await acoes(tokens.bob, id);
    for (const acao of todas.filter((a) => !permitidas.includes(a))) {
      const res = await transicionar(tokens.bob, id, { acao, motivo: 'x', comentario: 'x' });
      expect([403, 409, 422], `${acao} não listada deveria ser recusada`).toContain(res.status);
    }
    const aprovada = await transicionar(tokens.bob, id, { acao: 'APROVAR_GESTOR' });
    expect(aprovada.status).toBe(200);
  });

  it('a resposta da transição já traz as ações do usuário na nova etapa', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    expect(res.body.etapaAtual).toBe('APROVACAO_GESTOR');
    expect(res.body.acoesPermitidas).toEqual(['CANCELAR']);
  });

  it('devolvida: true no detalhe e na listagem só enquanto está no rascunho devolvido', async () => {
    const nuncaEnviada = await criarSolicitacao(tokens.alice);
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    expect((await detalhe(tokens.alice, id)).body.devolvida).toBe(false);

    await transicionar(tokens.bob, id, { acao: 'DEVOLVER', comentario: 'Ajustar' });
    expect((await detalhe(tokens.alice, id)).body.devolvida).toBe(true);
    expect((await detalhe(tokens.alice, nuncaEnviada)).body.devolvida).toBe(false);

    const lista = await request(app).get('/api/solicitacoes?pageSize=100').set('Authorization', `Bearer ${tokens.alice}`);
    const porId = new Map((lista.body.data as { id: string; devolvida: boolean }[]).map((s) => [s.id, s.devolvida]));
    expect(porId.get(id)).toBe(true);
    expect(porId.get(nuncaEnviada)).toBe(false);

    const ordenada = await request(app).get('/api/solicitacoes?ordenarPor=valorTotal&pageSize=100').set('Authorization', `Bearer ${tokens.alice}`);
    expect((ordenada.body.data as { id: string; devolvida: boolean }[]).find((s) => s.id === id)?.devolvida).toBe(true);

    await transicionar(tokens.alice, id, { acao: 'SUBMETER' }); // reenviada: deixa de ser "devolvida"
    expect((await detalhe(tokens.alice, id)).body.devolvida).toBe(false);
  });

  it('a reprovação grava o motivo também na linha do tempo (histórico)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    await transicionar(tokens.bob, id, { acao: 'REPROVAR_GESTOR', motivo: 'Fora do orçamento' });
    const ultimo = ((await detalhe(tokens.alice, id)).body.historico as { etapaDestino: string; comentario: string }[]).at(-1);
    expect(ultimo).toMatchObject({ etapaDestino: 'REPROVADA', comentario: 'Fora do orçamento' });
  });

  it('solicitação invisível → 404 (sem vazar acoesPermitidas)', async () => {
    const id = await criarSolicitacao(tokens.alice); // rascunho nunca enviado: o gestor não vê
    const res = await detalhe(tokens.bob, id);
    expect(res.status).toBe(404);
    expect(res.body.acoesPermitidas).toBeUndefined();
  });
});

describe('GET /api/solicitacoes?aguardandoMinhaAcao=true', () => {
  const listar = (token: string, query = '') =>
    request(app).get(`/api/solicitacoes?aguardandoMinhaAcao=true&pageSize=100${query}`).set('Authorization', `Bearer ${token}`);
  const idsDe = (res: request.Response) => (res.body.data as { id: string }[]).map((s) => s.id);

  it('SOLICITANTE: seus rascunhos e devolvidas; não o que já foi enviado', async () => {
    const rascunho = await criarSolicitacao(tokens.alice);
    const enviada = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, enviada, { acao: 'SUBMETER' });
    const devolvida = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, devolvida, { acao: 'SUBMETER' });
    await transicionar(tokens.bob, devolvida, { acao: 'DEVOLVER', comentario: 'Ajustar' });

    const res = await listar(tokens.alice);
    expect(res.status).toBe(200);
    expect(idsDe(res)).toEqual(expect.arrayContaining([rascunho, devolvida]));
    expect(idsDe(res)).not.toContain(enviada);
    expect((res.body.data as { etapaAtual: string }[]).every((s) => s.etapaAtual === 'RASCUNHO')).toBe(true);
  });

  it('GESTOR: APROVACAO_GESTOR do seu departamento; rascunhos e etapas posteriores ficam de fora', async () => {
    const rascunho = await criarSolicitacao(tokens.alice);
    const noGestor = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, noGestor, { acao: 'SUBMETER' });
    const emCotacao = await criarSolicitacao(tokens.alice);
    await avancarAte(emCotacao, 'COTACAO');

    const ids = idsDe(await listar(tokens.bob));
    expect(ids).toContain(noGestor);
    expect(ids).not.toContain(rascunho);
    expect(ids).not.toContain(emCotacao);
  });

  it('COMPRAS: etapa COTACAO', async () => {
    const emCotacao = await criarSolicitacao(tokens.alice);
    await avancarAte(emCotacao, 'COTACAO');
    const noFinanceiro = await criarSolicitacao(tokens.alice);
    await avancarAte(noFinanceiro, 'APROVACAO_FINANCEIRA');
    const ids = idsDe(await listar(tokens.carol));
    expect(ids).toContain(emCotacao);
    expect(ids).not.toContain(noFinanceiro);
  });

  it('FINANCEIRO: etapa APROVACAO_FINANCEIRA', async () => {
    const emCotacao = await criarSolicitacao(tokens.alice);
    await avancarAte(emCotacao, 'COTACAO');
    const noFinanceiro = await criarSolicitacao(tokens.alice);
    await avancarAte(noFinanceiro, 'APROVACAO_FINANCEIRA');
    const ids = idsDe(await listar(tokens.dan));
    expect(ids).toContain(noFinanceiro);
    expect(ids).not.toContain(emCotacao);
  });

  it('ADMIN não tem ação pendente: lista vazia', async () => {
    await criarSolicitacao(tokens.alice);
    const res = await listar(tokens.admin);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(0);
  });

  it('a quantidade (meta.total) bate com a lista e combina com outros filtros', async () => {
    await criarSolicitacao(tokens.alice);
    await criarSolicitacao(tokens.alice);
    const contagem = await request(app).get('/api/solicitacoes?aguardandoMinhaAcao=true&pageSize=1').set('Authorization', `Bearer ${tokens.alice}`);
    const completa = await listar(tokens.alice);
    expect(contagem.body.meta.total).toBe((completa.body.data as unknown[]).length);
    expect(contagem.body.meta.total).toBeGreaterThanOrEqual(2);
    const combinada = await listar(tokens.alice, '&etapa=COTACAO');
    expect(combinada.body.meta.total).toBe(0);
  });

  it('valor inválido → 422', async () => {
    const res = await request(app).get('/api/solicitacoes?aguardandoMinhaAcao=talvez').set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(422);
  });
});

describe('GET /api/solicitacoes?ordenarPor=valorTotal — usa o valor exibido (cotado, senão estimado)', () => {
  it('ordena por cotado quando existe e por estimado quando não existe', async () => {
    const a = await criarSolicitacao(tokens.alice, 3); // estimado 300, sem cotação → 300
    const b = await criarSolicitacao(tokens.alice, 2); // estimado 200, cotado 150,50 → 150,5
    const c = await criarSolicitacao(tokens.alice, 1); // estimado 100, sem cotação → 100
    await prisma.solicitacao.update({ where: { id: b }, data: { etapaAtual: 'COTACAO' } });
    await prisma.cotacao.create({ data: { solicitacaoId: b, fornecedor: 'A', valorTotal: 150.5, prazoEntregaDias: 3, selecionada: true, criadoPorId: ids.carol } });

    const ordem = async (dir: 'asc' | 'desc') => {
      const res = await request(app).get(`/api/solicitacoes?ordenarPor=valorTotal&ordem=${dir}&pageSize=100`).set('Authorization', `Bearer ${tokens.alice}`);
      return (res.body.data as { id: string }[]).map((s) => s.id).filter((id) => [a, b, c].includes(id));
    };
    expect(await ordem('asc')).toEqual([c, b, a]);
    expect(await ordem('desc')).toEqual([a, b, c]);
  });

  it('a paginação é feita no banco: páginas consecutivas reconstroem a ordem completa, sem repetir nem perder', async () => {
    for (let i = 1; i <= 5; i++) await criarSolicitacao(tokens.alice, i);
    const get = (q: string) => request(app).get(`/api/solicitacoes?ordenarPor=valorTotal&ordem=desc${q}`).set('Authorization', `Bearer ${tokens.alice}`);
    const completa = await get('&pageSize=100');
    const ordemCompleta = (completa.body.data as { id: string }[]).map((x) => x.id);
    const total = completa.body.meta.total as number;
    expect(total).toBeGreaterThanOrEqual(5);

    const paginas: string[] = [];
    for (let page = 1; page <= Math.ceil(total / 2); page++) {
      const r = await get(`&pageSize=2&page=${page}`);
      expect(r.body.meta).toMatchObject({ page, pageSize: 2, total });
      expect((r.body.data as unknown[]).length).toBeLessThanOrEqual(2);
      paginas.push(...(r.body.data as { id: string }[]).map((x) => x.id));
    }
    expect(paginas).toEqual(ordemCompleta);
    const alemDoFim = await get(`&pageSize=2&page=${Math.ceil(total / 2) + 1}`);
    expect(alemDoFim.body.data).toEqual([]);
    expect(alemDoFim.body.meta.total).toBe(total);
  });

  describe('equivale à ordenação por outro campo (mesmos filtros, mesma visibilidade)', () => {
    const consultas = ['', '&etapa=RASCUNHO', '&etapa=COTACAO&etapa=APROVACAO_GESTOR', '&atrasadas=true', '&aguardandoMinhaAcao=true', '&busca=teste', '&busca=%25', '&criadoDe=2000-01-01T00:00:00-03:00&criadoAte=2999-01-01T00:00:00-03:00'];

    beforeEach(async () => {
      await criarSolicitacao(tokens.alice); // rascunho
      const gestor = await criarSolicitacao(tokens.alice);
      await transicionar(tokens.alice, gestor, { acao: 'SUBMETER' });
      const devolvida = await criarSolicitacao(tokens.alice);
      await transicionar(tokens.alice, devolvida, { acao: 'SUBMETER' });
      await transicionar(tokens.bob, devolvida, { acao: 'DEVOLVER', comentario: 'Ajustar' });
      const cotacao = await criarSolicitacao(tokens.alice, 2);
      await avancarAte(cotacao, 'COTACAO');
      await prisma.solicitacao.update({ where: { id: cotacao }, data: { prazoEtapaAtual: new Date(Date.now() - 3600_000) } });
      const fin = await criarSolicitacao(tokens.alice);
      await avancarAte(fin, 'APROVACAO_FINANCEIRA');
      await prisma.solicitacao.create({ data: { titulo: '100% de desconto_', justificativa: 'Curingas % e _ no texto', solicitanteId: ids.alice, departamentoId: ids.dept } });
    });

    for (const perfil of ['alice', 'bob', 'carol', 'dan', 'admin'] as const) {
      it(`perfil ${perfil}`, async () => {
        for (const q of consultas) {
          const por = async (campo: string) => {
            const r = await request(app).get(`/api/solicitacoes?ordenarPor=${campo}&pageSize=100${q}`).set('Authorization', `Bearer ${tokens[perfil]}`);
            expect(r.status, `${perfil} ${q}`).toBe(200);
            return { ids: (r.body.data as { id: string }[]).map((x) => x.id).sort(), total: r.body.meta.total as number };
          };
          expect(await por('valorTotal'), `${perfil} ${q}`).toEqual(await por('numero'));
        }
      });
    }

    it('a busca por "%" acha só quem tem o caractere (curinga escapado nos dois caminhos)', async () => {
      const r = await request(app).get('/api/solicitacoes?ordenarPor=valorTotal&busca=%25&pageSize=100').set('Authorization', `Bearer ${tokens.alice}`);
      expect((r.body.data as { titulo: string }[]).map((x) => x.titulo)).toEqual(['100% de desconto_']);
      const padrao = await request(app).get('/api/solicitacoes?busca=%25&pageSize=100').set('Authorization', `Bearer ${tokens.alice}`);
      expect((padrao.body.data as { titulo: string }[]).map((x) => x.titulo)).toEqual(['100% de desconto_']);
      const sublinhado = await request(app).get('/api/solicitacoes?busca=desconto_&pageSize=100').set('Authorization', `Bearer ${tokens.alice}`);
      expect(sublinhado.body.meta.total).toBe(1);
    });
  });

  it('empates de valor se desempatam pelo número (paginação estável)', async () => {
    const x = await criarSolicitacao(tokens.alice);
    const y = await criarSolicitacao(tokens.alice);
    const res = await request(app).get('/api/solicitacoes?ordenarPor=valorTotal&ordem=asc&pageSize=100').set('Authorization', `Bearer ${tokens.alice}`);
    const ordem = (res.body.data as { id: string }[]).map((s) => s.id);
    expect(ordem.indexOf(x)).toBeLessThan(ordem.indexOf(y));
  });
});

describe('GET /api/solicitacoes — visibilidade por perfil', () => {
  it('SOLICITANTE vê apenas suas próprias solicitações', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id)).toBe(true);
  });

  it('GESTOR vê as solicitações do seu departamento que já foram enviadas', async () => {
    const id = await criarSolicitacao(tokens.alice); // Alice está no dept de Bob
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.bob}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id)).toBe(true);
  });

  it('GESTOR NÃO vê rascunho que nunca foi enviado (listagem e detalhe)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const lista = await request(app).get('/api/solicitacoes?pageSize=100').set('Authorization', `Bearer ${tokens.bob}`);
    expect((lista.body.data as { id: string }[]).some((s) => s.id === id)).toBe(false);
    const detalhe = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.bob}`);
    expect(detalhe.status).toBe(404);
    // a dona continua vendo
    expect((await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.alice}`)).status).toBe(200);
  });

  it('GESTOR continua vendo a solicitação que ele devolveu ao rascunho (histórico passou por APROVACAO_GESTOR)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    await transicionar(tokens.bob, id, { acao: 'DEVOLVER', comentario: 'Falta justificar' });

    const lista = await request(app).get('/api/solicitacoes?etapa=RASCUNHO&pageSize=100').set('Authorization', `Bearer ${tokens.bob}`);
    const linha = (lista.body.data as { id: string; etapaAtual: string }[]).find((s) => s.id === id);
    expect(linha?.etapaAtual).toBe('RASCUNHO');
    expect((await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.bob}`)).status).toBe(200);
  });

  it('GESTOR de outro departamento não vê nem a solicitação enviada', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    const outroDept = await prisma.departamento.create({ data: { nome: `Outro ${Date.now()}` } });
    const outro = await prisma.usuario.create({ data: { nome: 'Gestor B', email: `gb-${Date.now()}@test.local`, senhaHash: await bcrypt.hash(SENHA, 4), perfil: 'GESTOR', departamentoId: outroDept.id } });
    try {
      const token = await login(outro.email);
      expect((await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${token}`)).status).toBe(404);
    } finally {
      await prisma.usuario.delete({ where: { id: outro.id } });
      await prisma.departamento.delete({ where: { id: outroDept.id } });
    }
  });

  it('COMPRAS não enxerga solicitações em RASCUNHO ou APROVACAO_GESTOR', async () => {
    await criarSolicitacao(tokens.alice); // RASCUNHO
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { etapaAtual: string }[];
    expect(data.every((s) => !['RASCUNHO', 'APROVACAO_GESTOR'].includes(s.etapaAtual))).toBe(true);
  });

  it('COMPRAS vê solicitações em COTACAO ou posterior', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id)).toBe(true);
  });

  it('FINANCEIRO não vê solicitações antes de APROVACAO_FINANCEIRA', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.dan}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    // solicitação ainda na COTACAO — FINANCEIRO não pode ver
    expect(data.every((s) => s.id !== id)).toBe(true);
  });

  it('FINANCEIRO vê solicitações em APROVACAO_FINANCEIRA ou posterior', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_FINANCEIRA');
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.dan}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id)).toBe(true);
  });

  it('ADMIN vê todas as solicitações do sistema', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id)).toBe(true);
  });

  it('buscar por id solicitação invisível ao perfil retorna 404 (não 403)', async () => {
    const id = await criarSolicitacao(tokens.alice); // RASCUNHO
    // Carol (COMPRAS) não pode ver RASCUNHO → 404
    const res = await request(app)
      .get(`/api/solicitacoes/${id}`)
      .set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(404);
  });

  it('COMPRAS não vê solicitação reprovada pelo gestor (nunca chegou em COTACAO)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    await transicionar(tokens.bob, id, { acao: 'REPROVAR_GESTOR', motivo: 'Sem orçamento' });

    const resId = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.carol}`);
    expect(resId.status).toBe(404);

    const resList = await request(app).get('/api/solicitacoes').set('Authorization', `Bearer ${tokens.carol}`);
    const data = resList.body.data as { id: string }[];
    expect(data.every((s) => s.id !== id)).toBe(true);
  });

  it('COMPRAS e FINANCEIRO não veem solicitação cancelada em APROVACAO_GESTOR', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    await transicionar(tokens.alice, id, { acao: 'CANCELAR' });

    const resCarol = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.carol}`);
    expect(resCarol.status).toBe(404);

    const resDan = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.dan}`);
    expect(resDan.status).toBe(404);
  });

  it('FINANCEIRO não vê solicitação concluída por dispensa (sem passar por APROVACAO_FINANCEIRA)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    await transicionar(tokens.bob, id, { acao: 'APROVAR_GESTOR' });

    // Cotação abaixo do limite (1000 < 5000) → dispensa aprovação financeira
    await prisma.cotacao.create({
      data: { solicitacaoId: id, fornecedor: 'Barato', valorTotal: 1000, prazoEntregaDias: 7, selecionada: true, criadoPorId: ids.carol },
    });
    await transicionar(tokens.carol, id, { acao: 'AVANCAR_COTACAO' }); // COTACAO → CONCLUIDA

    const detalhes = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.admin}`);
    expect(detalhes.body.etapaAtual).toBe('CONCLUIDA');

    // COMPRAS passou por COTACAO → vê
    const resCarol = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.carol}`);
    expect(resCarol.status).toBe(200);

    // FINANCEIRO nunca chegou em APROVACAO_FINANCEIRA → não vê
    const resDan = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.dan}`);
    expect(resDan.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Segurança — SQL injection no filtro busca
// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes — segurança', () => {
  it('busca com payload de injeção SQL retorna 200 sem erro de banco', async () => {
    await criarSolicitacao(tokens.alice);

    const injecao = "'; DROP TABLE solicitacoes; --";
    const res = await request(app)
      .get(`/api/solicitacoes?busca=${encodeURIComponent(injecao)}`)
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);

    // Tabela intacta: listagem normal ainda responde com dados
    const resPos = await request(app)
      .get('/api/solicitacoes')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(resPos.status).toBe(200);
    expect(resPos.body.meta.total).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// GET /api/solicitacoes — novos filtros e validação de ordenação
// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes — novos filtros e ordenação', () => {
  it('ordenarPor com valor inválido → 422', async () => {
    const res = await request(app)
      .get('/api/solicitacoes?ordenarPor=invalido')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(422);
  });

  it('pageSize acima de 100 → 422', async () => {
    const res = await request(app)
      .get('/api/solicitacoes?pageSize=101')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(422);
  });

  it('page além do total retorna data vazia com meta correto', async () => {
    await criarSolicitacao(tokens.alice);
    const res = await request(app)
      .get('/api/solicitacoes?page=9999')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    expect((res.body.data as unknown[]).length).toBe(0);
    expect(res.body.meta.page).toBe(9999);
  });

  it('etapa com múltiplos valores retorna ambos', async () => {
    const id1 = await criarSolicitacao(tokens.alice); // RASCUNHO
    const id2 = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id2, { acao: 'SUBMETER' }); // APROVACAO_GESTOR

    const res = await request(app)
      .get('/api/solicitacoes?etapa=RASCUNHO&etapa=APROVACAO_GESTOR')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id1)).toBe(true);
    expect(data.some((s) => s.id === id2)).toBe(true);
  });

  it('filtro por período criadoDe/criadoAte inclui solicitação criada hoje', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const ontem = new Date(Date.now() - 86400000).toISOString();
    const amanha = new Date(Date.now() + 86400000).toISOString();

    const res = await request(app)
      .get(`/api/solicitacoes?criadoDe=${ontem}&criadoAte=${amanha}`)
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id)).toBe(true);
  });

  it('busca por número da solicitação', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const detalhes = await request(app)
      .get(`/api/solicitacoes/${id}`)
      .set('Authorization', `Bearer ${tokens.alice}`);
    const numero = detalhes.body.numero as number;

    const res = await request(app)
      .get(`/api/solicitacoes?busca=${numero}`)
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === id)).toBe(true);
  });

  it('atrasadas=true retorna apenas solicitações com prazoEtapaAtual vencido', async () => {
    // APROVACAO_GESTOR tem SLA (prazoEtapaAtual é definido na transição)
    const idAtrasada = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, idAtrasada, { acao: 'SUBMETER' });
    const idNormal = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, idNormal, { acao: 'SUBMETER' });

    // Força prazo vencido na atrasada; prazo futuro já está na normal
    await prisma.solicitacao.update({
      where: { id: idAtrasada },
      data: { prazoEtapaAtual: new Date(Date.now() - 1000) },
    });

    const res = await request(app)
      .get('/api/solicitacoes?atrasadas=true')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.some((s) => s.id === idAtrasada)).toBe(true);
    expect(data.every((s) => s.id !== idNormal)).toBe(true);
  });

  it('RASCUNHO não aparece em atrasadas=true mesmo sendo antigo (prazoEtapaAtual null)', async () => {
    const id = await criarSolicitacao(tokens.alice); // fica em RASCUNHO
    // RASCUNHO não tem SLA → prazoEtapaAtual null → nunca atrasado
    const res = await request(app)
      .get('/api/solicitacoes?atrasadas=true')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    expect(data.every((s) => s.id !== id)).toBe(true);
  });

  it('etapas terminais têm prazoEtapaAtual null na resposta', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'CANCELAR' }); // RASCUNHO → CANCELADA

    const res = await request(app)
      .get(`/api/solicitacoes/${id}`)
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    expect(res.body.prazoEtapaAtual).toBeNull();
  });

  it('prazoEtapaAtual é recalculado ao reenviar após devolução para RASCUNHO', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' }); // → APROVACAO_GESTOR

    // Força prazo vencido
    await prisma.solicitacao.update({ where: { id }, data: { prazoEtapaAtual: new Date(Date.now() - 1_000) } });
    const resAtrasada = await request(app).get('/api/solicitacoes?atrasadas=true').set('Authorization', `Bearer ${tokens.alice}`);
    expect(resAtrasada.body.data.some((s: { id: string }) => s.id === id)).toBe(true);

    // Gestor devolve → RASCUNHO, prazoEtapaAtual vira null
    await transicionar(tokens.bob, id, { acao: 'DEVOLVER', comentario: 'Ajuste necessário' });
    const resRascunho = await request(app).get('/api/solicitacoes?atrasadas=true').set('Authorization', `Bearer ${tokens.alice}`);
    expect(resRascunho.body.data.every((s: { id: string }) => s.id !== id)).toBe(true);

    // Alice reenvia → novo prazo no futuro
    await transicionar(tokens.alice, id, { acao: 'SUBMETER' });
    const detalhes = await request(app).get(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${tokens.alice}`);
    const prazo = new Date(detalhes.body.prazoEtapaAtual as string).getTime();
    expect(prazo).toBeGreaterThan(Date.now());
    expect(prazo).toBeLessThan(Date.now() + 73 * 3_600_000); // ≤ 73 h (SLA 72 h + margem)
  });

  it('ordenarPor=criadoEm&ordem=asc ordena do mais antigo para o mais novo', async () => {
    const id1 = await criarSolicitacao(tokens.alice);
    // Garante que id2 é mais recente forçando 1 ms de diferença
    await new Promise((r) => setTimeout(r, 5));
    const id2 = await criarSolicitacao(tokens.alice);

    const res = await request(app)
      .get('/api/solicitacoes?ordenarPor=criadoEm&ordem=asc')
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(200);
    const data = res.body.data as { id: string }[];
    const idx1 = data.findIndex((s) => s.id === id1);
    const idx2 = data.findIndex((s) => s.id === id2);
    expect(idx1).toBeGreaterThanOrEqual(0);
    expect(idx2).toBeGreaterThanOrEqual(0);
    expect(idx1).toBeLessThan(idx2);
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

  it('outro usuário (gestor, que não vê o rascunho) tenta adicionar → 404', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await request(app)
      .post(`/api/solicitacoes/${id}/itens`)
      .set('Authorization', `Bearer ${tokens.bob}`)
      .send({ descricao: 'Item Bob', quantidade: 1, valorUnitarioEstimado: 10 });
    expect(res.status).toBe(404);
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
