import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { MENSAGENS_COTACAO, MENSAGENS_PRECONDICAO } from '@flowdesk/contrato';
import request from 'supertest';
import { extractText, getDocumentProxy } from 'unpdf';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
const app = criarApp(criarDependencias());
const SENHA = 'Senha@Gestao1';

let ids = { dept: '', alice: '', bob: '', carol: '', carol2: '', dan: '', admin: '' };
let tokens = { alice: '', bob: '', carol: '', carol2: '', dan: '', admin: '' };

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (email: string) => (await request(app).post('/api/auth/login').send({ email, senha: SENHA })).body.token as string;

/** Solicitação já em COTACAO (itens: 1 × R$ 100,00 = estimado R$ 100,00). */
async function emCotacao(): Promise<string> {
  const c = await request(app).post('/api/solicitacoes').set(auth(tokens.alice)).send({
    titulo: 'Compra para cotação', justificativa: 'Necessário para os testes de gestão de cotações',
    itens: [{ descricao: 'Item A', quantidade: 1, valorUnitarioEstimado: '100.00' }],
  });
  const id = c.body.id as string;
  await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.alice)).send({ acao: 'SUBMETER' });
  await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.bob)).send({ acao: 'APROVAR_GESTOR' });
  return id;
}

const cot = (extra: object = {}) => ({ fornecedor: 'Fornecedor A', valorTotal: '1500.50', prazoEntregaDias: 7, ...extra });
const criar = (t: string, id: string, corpo: object = cot()) => request(app).post(`/api/solicitacoes/${id}/cotacoes`).set(auth(t)).send(corpo);
const detalhe = async (t: string, id: string) => (await request(app).get(`/api/solicitacoes/${id}`).set(auth(t))).body;
const versao = async (id: string) => (await prisma.solicitacao.findUniqueOrThrow({ where: { id }, select: { versaoCotacoes: true } })).versaoCotacoes;
const selecionadas = async (id: string) => prisma.cotacao.count({ where: { solicitacaoId: id, selecionada: true } });

beforeAll(async () => {
  const hash = await bcrypt.hash(SENHA, 4);
  const sufixo = Date.now();
  const dept = await prisma.departamento.create({ data: { nome: `Gestao-${sufixo}` } });
  const mk = (nome: string, perfil: 'SOLICITANTE' | 'GESTOR' | 'COMPRAS' | 'FINANCEIRO' | 'ADMIN', comDept = false) =>
    prisma.usuario.create({ data: { nome, email: `${nome.toLowerCase()}-gc-${sufixo}@test.local`, senhaHash: hash, perfil, ...(comDept ? { departamentoId: dept.id } : {}) } });
  const [alice, bob, carol, carol2, dan, admin] = await Promise.all([
    mk('Alice', 'SOLICITANTE', true), mk('Bob', 'GESTOR', true), mk('Carol', 'COMPRAS'), mk('Carol2', 'COMPRAS'), mk('Dan', 'FINANCEIRO'), mk('Admin', 'ADMIN'),
  ]);
  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: bob.id } });
  await prisma.configuracaoSistema.upsert({ where: { id: 1 }, create: { id: 1, limiteDispensaAprovacaoFinanceira: 5000 }, update: { limiteDispensaAprovacaoFinanceira: 5000 } });
  ids = { dept: dept.id, alice: alice.id, bob: bob.id, carol: carol.id, carol2: carol2.id, dan: dan.id, admin: admin.id };
  tokens = { alice: await login(alice.email), bob: await login(bob.email), carol: await login(carol.email), carol2: await login(carol2.email), dan: await login(dan.email), admin: await login(admin.email) };
});

beforeEach(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
  await prisma.usuario.deleteMany({ where: { id: { in: [ids.alice, ids.bob, ids.carol, ids.carol2, ids.dan, ids.admin] } } });
  await prisma.departamento.delete({ where: { id: ids.dept } });
  await prisma.$disconnect();
});

describe('CRUD de cotação por perfil e etapa', () => {
  it('COMPRAS cria em COTACAO: 201, valor decimal exato e versão sobe', async () => {
    const id = await emCotacao();
    const antes = await versao(id);
    const res = await criar(tokens.carol, id, cot({ valorTotal: '0.10', observacao: '  Frete incluso  ' }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ fornecedor: 'Fornecedor A', valorTotal: '0.1', observacao: 'Frete incluso', selecionada: false });
    expect(await versao(id)).toBe(antes + 1);
  });

  // alice (dona), bob (gestor do dept) e admin VEEM a solicitação: 403. dan (financeiro) ainda não vê: 404 (ver visibilidade-rotas).
  it.each(['alice', 'bob', 'admin'] as const)('%s não cria, edita, remove nem seleciona (403) e nada muda', async (quem) => {
    const id = await emCotacao();
    const c = (await criar(tokens.carol, id)).body.id as string;
    const v = await versao(id);
    expect((await criar(tokens[quem], id)).status).toBe(403);
    expect((await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}`).set(auth(tokens[quem])).send({ fornecedor: 'Outro' })).status).toBe(403);
    expect((await request(app).delete(`/api/solicitacoes/${id}/cotacoes/${c}`).set(auth(tokens[quem]))).status).toBe(403);
    expect((await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}/selecionar`).set(auth(tokens[quem])).send({})).status).toBe(403);
    expect(await versao(id)).toBe(v);
    expect(await prisma.cotacao.count({ where: { solicitacaoId: id } })).toBe(1);
  });

  it('fora de COTACAO: 409 ETAPA_INVALIDA em todas as operações', async () => {
    const id = await emCotacao();
    const c = (await criar(tokens.carol, id)).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}/selecionar`).set(auth(tokens.carol)).send({});
    await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.carol)).send({ acao: 'AVANCAR_COTACAO' }); // 1500,50 ≤ limite → CONCLUIDA
    const r = [
      await criar(tokens.carol, id),
      await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}`).set(auth(tokens.carol)).send({ fornecedor: 'X' }),
      await request(app).delete(`/api/solicitacoes/${id}/cotacoes/${c}`).set(auth(tokens.carol)),
      await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}/selecionar`).set(auth(tokens.carol)).send({}),
    ];
    for (const res of r) {
      expect(res.status).toBe(409);
      expect(res.body.erro.codigo).toBe('ETAPA_INVALIDA');
    }
  });

  it('edição parcial e total: só os campos enviados mudam', async () => {
    const id = await emCotacao();
    const c = (await criar(tokens.carol, id, cot({ observacao: 'orig' }))).body.id as string;
    const res = await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}`).set(auth(tokens.carol)).send({ valorTotal: '999.99', prazoEntregaDias: 3 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ fornecedor: 'Fornecedor A', valorTotal: '999.99', prazoEntregaDias: 3, observacao: 'orig' });
  });

  it('remover: 204, some do detalhe e a versão sobe; cotação inexistente ou de outra solicitação: 404', async () => {
    const id = await emCotacao();
    const outra = await emCotacao();
    const c = (await criar(tokens.carol, id)).body.id as string;
    const deOutra = (await criar(tokens.carol, outra)).body.id as string;
    const v = await versao(id);
    expect((await request(app).delete(`/api/solicitacoes/${id}/cotacoes/${deOutra}`).set(auth(tokens.carol))).status).toBe(404);
    expect((await request(app).delete(`/api/solicitacoes/${id}/cotacoes/00000000-0000-0000-0000-000000000000`).set(auth(tokens.carol))).status).toBe(404);
    expect(await versao(id)).toBe(v);
    expect((await request(app).delete(`/api/solicitacoes/${id}/cotacoes/${c}`).set(auth(tokens.carol))).status).toBe(204);
    expect((await detalhe(tokens.carol, id)).cotacoes).toEqual([]);
    expect(await versao(id)).toBe(v + 1);
    expect(await prisma.cotacao.count({ where: { id: deOutra } })).toBe(1); // a de outra solicitação não foi tocada
  });

  it('validação com as mensagens do schema compartilhado (422 com detalhes por campo)', async () => {
    const id = await emCotacao();
    const res = await criar(tokens.carol, id, { fornecedor: '  ', valorTotal: '0.00', prazoEntregaDias: 0 });
    expect(res.status).toBe(422);
    const det = Object.fromEntries((res.body.erro.detalhes as { campo: string; mensagem: string }[]).map((d) => [d.campo, d.mensagem]));
    expect(det['fornecedor']).toBe(MENSAGENS_COTACAO.fornecedorObrigatorio);
    expect(det['valorTotal']).toBe('O valor deve ser maior que zero.');
    expect(det['prazoEntregaDias']).toBe(MENSAGENS_COTACAO.prazoMinimo);
    expect((await criar(tokens.carol, id, cot({ valorTotal: 0.1 + 0.2 }))).status).toBe(422); // float com ruído
    expect((await criar(tokens.carol, id, cot({ prazoEntregaDias: 1.5 }))).status).toBe(422);
    expect(await prisma.cotacao.count({ where: { solicitacaoId: id } })).toBe(0);
  });
});

describe('seleção atômica da vencedora', () => {
  it('selecionar troca a vencedora: uma só selecionada, sempre', async () => {
    const id = await emCotacao();
    const a = (await criar(tokens.carol, id)).body.id as string;
    const b = (await criar(tokens.carol, id, cot({ fornecedor: 'B' }))).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}/selecionar`).set(auth(tokens.carol)).send({});
    expect(await selecionadas(id)).toBe(1);
    const res = await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${b}/selecionar`).set(auth(tokens.carol)).send({});
    expect(res.body.selecionada).toBe(true);
    expect(await selecionadas(id)).toBe(1);
    expect((await prisma.cotacao.findUniqueOrThrow({ where: { id: a } })).selecionada).toBe(false);
  });

  it('duas seleções SIMULTÂNEAS de cotações diferentes: no fim há exatamente uma selecionada', async () => {
    const id = await emCotacao();
    const ids3 = [] as string[];
    for (const f of ['A', 'B', 'C']) ids3.push((await criar(tokens.carol, id, cot({ fornecedor: f }))).body.id as string);
    for (let rodada = 0; rodada < 5; rodada++) {
      const respostas = await Promise.all([
        request(app).patch(`/api/solicitacoes/${id}/cotacoes/${ids3[0]}/selecionar`).set(auth(tokens.carol)).send({}),
        request(app).patch(`/api/solicitacoes/${id}/cotacoes/${ids3[1]}/selecionar`).set(auth(tokens.carol2)).send({}),
        request(app).patch(`/api/solicitacoes/${id}/cotacoes/${ids3[2]}/selecionar`).set(auth(tokens.carol)).send({}),
      ]);
      expect(respostas.every((r) => r.status === 200)).toBe(true); // sem versão informada: serializadas, todas passam
      expect(await selecionadas(id)).toBe(1);
    }
  });

  it('o banco recusa duas selecionadas (índice único parcial): rede de segurança sob a transação', async () => {
    const id = await emCotacao();
    await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'A', valorTotal: 1, prazoEntregaDias: 1, selecionada: true, criadoPorId: ids.carol } });
    await expect(
      prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'B', valorTotal: 2, prazoEntregaDias: 1, selecionada: true, criadoPorId: ids.carol } }),
    ).rejects.toThrow();
    // várias NÃO selecionadas continuam permitidas
    await prisma.cotacao.createMany({ data: [1, 2, 3].map((n) => ({ solicitacaoId: id, fornecedor: `N${n}`, valorTotal: n, prazoEntregaDias: 1, criadoPorId: ids.carol })) });
    expect(await selecionadas(id)).toBe(1);
  });

  it('remover a vencedora deixa a solicitação sem selecionada (e o avanço volta a ficar indisponível)', async () => {
    const id = await emCotacao();
    const a = (await criar(tokens.carol, id)).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}/selecionar`).set(auth(tokens.carol)).send({});
    expect((await detalhe(tokens.carol, id)).acoesPermitidas).toContain('AVANCAR_COTACAO');
    await request(app).delete(`/api/solicitacoes/${id}/cotacoes/${a}`).set(auth(tokens.carol));
    const d = await detalhe(tokens.carol, id);
    expect(d.acoesPermitidas).not.toContain('AVANCAR_COTACAO');
    expect(d.acoesIndisponiveis).toEqual([{ acao: 'AVANCAR_COTACAO', motivo: MENSAGENS_PRECONDICAO.semCotacaoSelecionada }]);
  });
});

describe('409: cotações alteradas por outra pessoa', () => {
  it('versão antiga ao editar, remover ou selecionar: 409 CONCORRENCIA e nada muda', async () => {
    const id = await emCotacao();
    const a = (await criar(tokens.carol, id)).body.id as string;
    const lida = await versao(id);
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}`).set(auth(tokens.carol2)).send({ fornecedor: 'Mudou na outra aba', versaoCotacoes: lida }); // quem chegou primeiro
    const v = await versao(id);
    expect(v).toBe(lida + 1);

    const editar = await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}`).set(auth(tokens.carol)).send({ fornecedor: 'Velha', versaoCotacoes: lida });
    expect(editar.status).toBe(409);
    expect(editar.body.erro.codigo).toBe('CONCORRENCIA');
    expect((await request(app).delete(`/api/solicitacoes/${id}/cotacoes/${a}`).set(auth(tokens.carol)).send({ versaoCotacoes: lida })).status).toBe(409);
    expect((await request(app).delete(`/api/solicitacoes/${id}/cotacoes/${a}?versaoCotacoes=${lida}`).set(auth(tokens.carol))).status).toBe(409);
    expect((await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}/selecionar`).set(auth(tokens.carol)).send({ versaoCotacoes: lida })).status).toBe(409);

    expect(await versao(id)).toBe(v);
    expect((await prisma.cotacao.findUniqueOrThrow({ where: { id: a } })).fornecedor).toBe('Mudou na outra aba');
    expect(await selecionadas(id)).toBe(0);
  });

  it('com a versão atual tudo passa; a resposta do detalhe traz a versão para o próximo passo', async () => {
    const id = await emCotacao();
    const a = (await criar(tokens.carol, id)).body.id as string;
    const d = await detalhe(tokens.carol, id);
    expect(d.versaoCotacoes).toBe(await versao(id));
    expect((await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}/selecionar`).set(auth(tokens.carol)).send({ versaoCotacoes: d.versaoCotacoes })).status).toBe(200);
  });

  it('duas edições simultâneas com a MESMA versão lida: uma vence (200), a outra recebe 409', async () => {
    const id = await emCotacao();
    const a = (await criar(tokens.carol, id)).body.id as string;
    const lida = await versao(id);
    const [r1, r2] = await Promise.all([
      request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}`).set(auth(tokens.carol)).send({ fornecedor: 'Aba 1', versaoCotacoes: lida }),
      request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}`).set(auth(tokens.carol2)).send({ fornecedor: 'Aba 2', versaoCotacoes: lida }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
  });

  it('avançar com a versão antiga: 409 e a etapa NÃO muda (a confirmação mostrava outro valor)', async () => {
    const id = await emCotacao();
    const a = (await criar(tokens.carol, id, cot({ valorTotal: '100.00' }))).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}/selecionar`).set(auth(tokens.carol)).send({});
    const lida = await versao(id);
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}`).set(auth(tokens.carol2)).send({ valorTotal: '9000.00' }); // outra pessoa mexeu no valor
    const velha = await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.carol)).send({ acao: 'AVANCAR_COTACAO', versaoCotacoes: lida });
    expect(velha.status).toBe(409);
    expect((await detalhe(tokens.carol, id)).etapaAtual).toBe('COTACAO');
    const atual = await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.carol)).send({ acao: 'AVANCAR_COTACAO', versaoCotacoes: await versao(id) });
    expect(atual.status).toBe(200);
    expect(atual.body.etapaAtual).toBe('APROVACAO_FINANCEIRA'); // 9000 > limite
  });
});

describe('destino do avanço e limite de dispensa', () => {
  const avancarCom = async (valor: string) => {
    const id = await emCotacao();
    const c = (await criar(tokens.carol, id, cot({ valorTotal: valor }))).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}/selecionar`).set(auth(tokens.carol)).send({});
    const d = await detalhe(tokens.carol, id);
    const res = await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.carol)).send({ acao: 'AVANCAR_COTACAO' });
    return { previsto: d.destinoDasAcoes.AVANCAR_COTACAO as string, real: res.body.etapaAtual as string, limite: d.limiteDispensa as number };
  };

  it.each([
    ['4999.99', 'CONCLUIDA'],
    ['5000.00', 'CONCLUIDA'], // igual ao limite: dispensa
    ['5000.01', 'APROVACAO_FINANCEIRA'],
  ])('valor %s → %s (o destino previsto é o que acontece)', async (valor, esperado) => {
    const r = await avancarCom(valor);
    expect(r.limite).toBe(5000);
    expect(r.previsto).toBe(esperado);
    expect(r.real).toBe(esperado);
  });
});

describe('detalhe e lista', () => {
  it('acoesPermitidas/Indisponiveis por perfil na etapa COTACAO', async () => {
    const id = await emCotacao();
    const carol = await detalhe(tokens.carol, id);
    expect(carol.acoesPermitidas).toEqual(['GERENCIAR_COTACOES']);
    expect(carol.acoesIndisponiveis).toEqual([{ acao: 'AVANCAR_COTACAO', motivo: 'Selecione uma cotação para continuar.' }]);
    for (const quem of ['alice', 'bob', 'dan'] as const) {
      const d = await detalhe(tokens[quem], id);
      expect(d.acoesPermitidas ?? []).not.toContain('GERENCIAR_COTACOES');
      expect(d.acoesIndisponiveis ?? []).toEqual([]);
    }
  });

  it('rascunho sem itens: o dono vê "Adicione ao menos um item para enviar."', async () => {
    const c = await request(app).post('/api/solicitacoes').set(auth(tokens.alice)).send({ titulo: 'Sem itens ainda', justificativa: 'Vou incluir os itens depois', itens: [] });
    const d = await detalhe(tokens.alice, c.body.id as string);
    expect(d.acoesIndisponiveis).toEqual([{ acao: 'SUBMETER', motivo: MENSAGENS_PRECONDICAO.semItens }]);
    expect(d.acoesPermitidas).toEqual(['EDITAR', 'CANCELAR']);
    // e a transição continua recusando com 422 se alguém forçar, com o MESMO texto do motivo (vem do pacote contrato)
    const forcar = await request(app).patch(`/api/solicitacoes/${c.body.id}/transicao`).set(auth(tokens.alice)).send({ acao: 'SUBMETER' });
    expect(forcar.status).toBe(422);
    expect(forcar.body.erro.codigo).toBe('SEM_ITENS');
    expect(forcar.body.erro.mensagem).toBe(MENSAGENS_PRECONDICAO.semItens);
    expect(forcar.body.erro.mensagem).toBe(d.acoesIndisponiveis[0].motivo);
  });

  it('listagem em COTACAO ordenada por prazo (mais urgente primeiro), com a contagem de cotações', async () => {
    const a = await emCotacao();
    const b = await emCotacao();
    const c = await emCotacao();
    const base = Date.now();
    await prisma.solicitacao.update({ where: { id: a }, data: { prazoEtapaAtual: new Date(base + 3 * 3_600_000) } });
    await prisma.solicitacao.update({ where: { id: b }, data: { prazoEtapaAtual: new Date(base - 5 * 3_600_000) } });
    await prisma.solicitacao.update({ where: { id: c }, data: { prazoEtapaAtual: new Date(base + 1 * 3_600_000) } });
    await criar(tokens.carol, b);
    await criar(tokens.carol, b);
    const res = await request(app).get('/api/solicitacoes?etapa=COTACAO&ordenarPor=prazoEtapaAtual&ordem=asc&pageSize=100').set(auth(tokens.carol));
    const nossas = (res.body.data as { id: string; _count: { cotacoes: number } }[]).filter((s) => [a, b, c].includes(s.id));
    expect(nossas.map((s) => s.id)).toEqual([b, c, a]);
    expect(nossas[0]!._count.cotacoes).toBe(2);
    expect(nossas[1]!._count.cotacoes).toBe(0);
  });
});

describe('visibilidade das cotações (GET /solicitacoes/:id/cotacoes)', () => {
  it('quem não vê a solicitação recebe 404; quem vê, a lista', async () => {
    const id = await emCotacao();
    await criar(tokens.carol, id);
    const eve = await prisma.usuario.create({ data: { nome: 'Eve', email: `eve-gc-${Date.now()}@test.local`, senhaHash: await bcrypt.hash(SENHA, 4), perfil: 'SOLICITANTE', departamentoId: ids.dept } });
    try {
      const tokenEve = await login(eve.email);
      const alheia = await request(app).get(`/api/solicitacoes/${id}/cotacoes`).set(auth(tokenEve));
      expect(alheia.status).toBe(404);
      expect(JSON.stringify(alheia.body)).not.toContain('Fornecedor A'); // nada do conteúdo vaza
      expect((await request(app).get(`/api/solicitacoes/${id}/cotacoes`).set(auth(tokens.dan))).status).toBe(404); // financeiro ainda não vê
      for (const quem of ['alice', 'bob', 'carol', 'admin'] as const) {
        const ok = await request(app).get(`/api/solicitacoes/${id}/cotacoes`).set(auth(tokens[quem]));
        expect(ok.status, quem).toBe(200);
        expect(ok.body).toHaveLength(1);
      }
    } finally {
      await prisma.usuario.delete({ where: { id: eve.id } });
    }
  });
});

describe('auditoria: o histórico registra a cotação vencedora e o motivo do destino', () => {
  async function avancarCom(fornecedor: string, valor: string) {
    const id = await emCotacao();
    await criar(tokens.carol, id, cot({ fornecedor: 'Outro', valorTotal: '99999.00' }));
    const c = (await criar(tokens.carol, id, cot({ fornecedor, valorTotal: valor }))).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${c}/selecionar`).set(auth(tokens.carol)).send({});
    const res = await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.carol)).send({ acao: 'AVANCAR_COTACAO' });
    return { id, res };
  }

  it('dispensa (valor igual ao limite): comentário gravado no histórico e devolvido no detalhe', async () => {
    const { id, res } = await avancarCom('Fornecedor C', '5000.00');
    expect(res.body.etapaAtual).toBe('CONCLUIDA');
    const esperado = 'Concluída por dispensa: cotação de Fornecedor C, R$ 5.000,00 (limite R$ 5.000,00)';
    expect(res.body.historico.at(-1).comentario).toBe(esperado);
    const gravado = await prisma.historicoEtapa.findFirstOrThrow({ where: { solicitacaoId: id, etapaDestino: 'CONCLUIDA' } });
    expect(gravado.comentario).toBe(esperado);
    expect((await detalhe(tokens.alice, id)).historico.at(-1).comentario).toBe(esperado); // a solicitante vê na linha do tempo
  });

  it('acima do limite: comentário de encaminhamento ao financeiro', async () => {
    const { res } = await avancarCom('Fornecedor A', '12000.00');
    expect(res.body.etapaAtual).toBe('APROVACAO_FINANCEIRA');
    expect(res.body.historico.at(-1).comentario).toBe('Encaminhada ao financeiro: cotação de Fornecedor A, R$ 12.000,00 (acima do limite de R$ 5.000,00)');
  });

  it('o comentário vem da cotação selecionada NO MOMENTO (trocar a vencedora antes muda o texto)', async () => {
    const id = await emCotacao();
    const a = (await criar(tokens.carol, id, cot({ fornecedor: 'A', valorTotal: '100.00' }))).body.id as string;
    const b = (await criar(tokens.carol, id, cot({ fornecedor: 'B', valorTotal: '200.00' }))).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${a}/selecionar`).set(auth(tokens.carol)).send({});
    await request(app).patch(`/api/solicitacoes/${id}/cotacoes/${b}/selecionar`).set(auth(tokens.carol)).send({});
    const res = await request(app).patch(`/api/solicitacoes/${id}/transicao`).set(auth(tokens.carol)).send({ acao: 'AVANCAR_COTACAO' });
    expect(res.body.historico.at(-1).comentario).toContain('cotação de B, R$ 200,00');
  });

  it('o PDF mostra o comentário do avanço no histórico', async () => {
    const { id } = await avancarCom('Fornecedor C', '4800.00');
    const pdf = await request(app).get(`/api/solicitacoes/${id}/pdf`).set(auth(tokens.alice)).buffer(true).parse((r, cb) => {
      const partes: Buffer[] = [];
      r.on('data', (d: Buffer) => partes.push(d));
      r.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(pdf.status).toBe(200);
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf.body as Buffer)), { mergePages: true });
    expect(text.replace(/\s+/g, ' ')).toContain('Comentário: Concluída por dispensa: cotação de Fornecedor C, R$ 4.800,00 (limite R$ 5.000,00)');
  });
});
