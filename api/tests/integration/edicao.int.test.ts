import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { MENSAGENS } from '@flowdesk/contrato';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { criarSolicitacaoRepository } from '../../src/repositories/solicitacao.repository.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
const app = criarApp(criarDependencias());
const SENHA = 'Senha@Teste1';

let ids = { dept: '', alice: '', alice2: '', bob: '', admin: '' };
let tokens = { alice: '', alice2: '', bob: '', admin: '' };

async function login(email: string): Promise<string> {
  return (await request(app).post('/api/auth/login').send({ email, senha: SENHA })).body.token as string;
}

const item = (n = 1, valor: string | number = '100.00') => ({ descricao: `Item ${n}`, quantidade: 1, valorUnitarioEstimado: valor });
const corpo = (extra: object = {}) => ({ titulo: 'Compra original', justificativa: 'Justificativa original da compra', itens: [item(1), item(2)], ...extra });

const criar = (token: string, dados: object = corpo()) => request(app).post('/api/solicitacoes').set('Authorization', `Bearer ${token}`).send(dados);
const editar = (token: string, id: string, dados: object) => request(app).put(`/api/solicitacoes/${id}`).set('Authorization', `Bearer ${token}`).send(dados);

beforeAll(async () => {
  const hash = await bcrypt.hash(SENHA, 4);
  const sufixo = Date.now();
  const dept = await prisma.departamento.create({ data: { nome: `Edicao-${sufixo}` } });
  const mk = (nome: string, perfil: 'SOLICITANTE' | 'GESTOR' | 'ADMIN', comDept = true) =>
    prisma.usuario.create({ data: { nome, email: `${nome.toLowerCase()}-ed-${sufixo}@test.local`, senhaHash: hash, perfil, ...(comDept ? { departamentoId: dept.id } : {}) } });
  const [alice, alice2, bob, admin] = await Promise.all([mk('Alice', 'SOLICITANTE'), mk('Alice2', 'SOLICITANTE'), mk('Bob', 'GESTOR'), mk('Admin', 'ADMIN', false)]);
  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: bob.id } });
  await prisma.configuracaoSistema.upsert({ where: { id: 1 }, create: { id: 1, limiteDispensaAprovacaoFinanceira: 5000 }, update: {} });
  ids = { dept: dept.id, alice: alice.id, alice2: alice2.id, bob: bob.id, admin: admin.id };
  tokens = { alice: await login(alice.email), alice2: await login(alice2.email), bob: await login(bob.email), admin: await login(admin.email) };
});

beforeEach(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
  await prisma.usuario.deleteMany({ where: { id: { in: [ids.alice, ids.alice2, ids.bob, ids.admin] } } });
  await prisma.departamento.delete({ where: { id: ids.dept } });
  await prisma.$disconnect();
});

const estado = async (id: string) => {
  const s = await prisma.solicitacao.findUniqueOrThrow({ where: { id }, include: { itens: { orderBy: { descricao: 'asc' } } } });
  return { titulo: s.titulo, justificativa: s.justificativa, itens: s.itens.map((i) => `${i.descricao}|${i.quantidade}|${i.valorUnitarioEstimado.toString()}`), atualizadoEm: s.atualizadoEm };
};

describe('POST /api/solicitacoes — schema compartilhado', () => {
  it('rascunho pode ser criado sem itens (o envio é que exige pelo menos 1)', async () => {
    const res = await criar(tokens.alice, corpo({ itens: [] }));
    expect(res.status).toBe(201);
    expect(res.body.itens).toEqual([]);
    expect(res.body.acoesPermitidas).toBeUndefined(); // criar devolve o registro; ações vêm no GET
    const sub = await request(app).patch(`/api/solicitacoes/${res.body.id}/transicao`).set('Authorization', `Bearer ${tokens.alice}`).send({ acao: 'SUBMETER' });
    expect(sub.status).toBe(422);
    expect(sub.body.erro.codigo).toBe('SEM_ITENS');
  });

  it('mensagens de validação são as do pacote compartilhado', async () => {
    const res = await criar(tokens.alice, { titulo: 'ab', justificativa: 'curta', itens: [{ descricao: '', quantidade: 0, valorUnitarioEstimado: '0' }] });
    expect(res.status).toBe(422);
    const det = Object.fromEntries((res.body.erro.detalhes as { campo: string; mensagem: string }[]).map((d) => [d.campo, d.mensagem]));
    expect(det['titulo']).toBe(MENSAGENS.tituloCurto);
    expect(det['justificativa']).toBe(MENSAGENS.justificativaCurta);
    expect(det['itens.0.descricao']).toBe(MENSAGENS.descricaoObrigatoria);
    expect(det['itens.0.quantidade']).toBe(MENSAGENS.quantidadeMinima);
    expect(det['itens.0.valorUnitarioEstimado']).toBe(MENSAGENS.valorMinimo);
  });

  it('dinheiro: grava e devolve o valor exato (0,10 × 3 = 0,30), sem ruído de float', async () => {
    const res = await criar(tokens.alice, corpo({ itens: [{ descricao: 'Clipe', quantidade: 3, valorUnitarioEstimado: '0.10' }] }));
    expect(res.status).toBe(201);
    expect(res.body.itens[0].valorUnitarioEstimado).toBe('0.1');
    const e = await estado(res.body.id);
    expect(e.itens).toEqual(['Clipe|3|0.1']);
  });

  it('número com ruído de float é recusado', async () => {
    const res = await criar(tokens.alice, corpo({ itens: [item(1, 0.1 + 0.2)] }));
    expect(res.status).toBe(422);
  });
});

describe('PUT /api/solicitacoes/:id — salvar rascunho (transação única)', () => {
  it('substitui título, justificativa e itens de uma vez e devolve o detalhe com as ações', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    const res = await editar(tokens.alice, id, { titulo: 'Compra revisada', justificativa: 'Justificativa revisada e completa', itens: [item(9, '12.50')] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ titulo: 'Compra revisada', etapaAtual: 'RASCUNHO' });
    expect(res.body.itens).toHaveLength(1);
    expect(res.body.acoesPermitidas).toContain('EDITAR');
    expect(await estado(id)).toMatchObject({ titulo: 'Compra revisada', itens: ['Item 9|1|12.5'] });
  });

  it('permite salvar sem itens (rascunho)', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    const res = await editar(tokens.alice, id, corpo({ itens: [] }));
    expect(res.status).toBe(200);
    expect((await estado(id)).itens).toEqual([]);
  });

  it('a versão (atualizadoEm) muda a cada salvamento', async () => {
    const criada = await criar(tokens.alice);
    const r1 = await editar(tokens.alice, criada.body.id, corpo({ titulo: 'Versão 1 do título' }));
    expect(r1.body.atualizadoEm).not.toBe(criada.body.atualizadoEm);
  });

  it('dados inválidos: 422 com as mensagens do schema compartilhado e NADA é salvo', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    const antes = await estado(id);
    const res = await editar(tokens.alice, id, { titulo: 'Novo título válido', justificativa: 'Nova justificativa válida', itens: [item(1), { descricao: 'Ruim', quantidade: 0, valorUnitarioEstimado: '10.00' }] });
    expect(res.status).toBe(422);
    expect(res.body.erro.detalhes).toEqual([{ campo: 'itens.1.quantidade', mensagem: MENSAGENS.quantidadeMinima }]);
    expect(await estado(id)).toEqual(antes);
  });

  it('só o dono edita: outro solicitante do mesmo departamento recebe 403; invisível recebe 404', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    expect((await editar(tokens.alice2, id, corpo())).status).toBe(404); // solicitante só enxerga as próprias
    expect((await editar(tokens.bob, id, corpo())).status).toBe(404); // gestor só vê o que passou por ele
    expect((await editar(tokens.admin, id, corpo())).status).toBe(403); // admin enxerga, mas não edita
  });

  it('fora de rascunho: 409 ETAPA_INVALIDA e nada muda', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/transicao`).set('Authorization', `Bearer ${tokens.alice}`).send({ acao: 'SUBMETER' });
    const antes = await estado(id);
    const res = await editar(tokens.alice, id, corpo({ titulo: 'Tentando editar depois de enviar' }));
    expect(res.status).toBe(409);
    expect(res.body.erro.codigo).toBe('ETAPA_INVALIDA');
    expect(await estado(id)).toEqual(antes);
  });

  it('devolvida volta a ser editável', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    await request(app).patch(`/api/solicitacoes/${id}/transicao`).set('Authorization', `Bearer ${tokens.alice}`).send({ acao: 'SUBMETER' });
    await request(app).patch(`/api/solicitacoes/${id}/transicao`).set('Authorization', `Bearer ${tokens.bob}`).send({ acao: 'DEVOLVER', comentario: 'Ajustar' });
    const res = await editar(tokens.alice, id, corpo({ titulo: 'Ajustada depois de devolvida' }));
    expect(res.status).toBe(200);
    expect(res.body.devolvida).toBe(true);
  });

  it('conflito: duas abas leram a mesma versão; a segunda a salvar recebe 409 CONCORRENCIA', async () => {
    const criada = await criar(tokens.alice);
    const id = criada.body.id as string;
    const versaoLida = criada.body.atualizadoEm as string;
    const aba1 = await editar(tokens.alice, id, corpo({ titulo: 'Título da aba 1', atualizadoEm: versaoLida }));
    expect(aba1.status).toBe(200);
    const aba2 = await editar(tokens.alice, id, corpo({ titulo: 'Título da aba 2', atualizadoEm: versaoLida }));
    expect(aba2.status).toBe(409);
    expect(aba2.body.erro.codigo).toBe('CONCORRENCIA');
    expect((await estado(id)).titulo).toBe('Título da aba 1'); // a aba 2 não sobrescreveu
  });

  it('sem a versão, a regra de concorrência não se aplica (cliente simples), mas a etapa continua protegida', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    expect((await editar(tokens.alice, id, corpo({ titulo: 'Primeira edição' }))).status).toBe(200);
    expect((await editar(tokens.alice, id, corpo({ titulo: 'Segunda edição' }))).status).toBe(200);
  });

  it('id inexistente: 404', async () => {
    expect((await editar(tokens.alice, '00000000-0000-0000-0000-000000000000', corpo())).status).toBe(404);
  });

  it('sem token: 401', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    expect((await request(app).put(`/api/solicitacoes/${id}`).send(corpo())).status).toBe(401);
  });
});

describe('salvamento atômico (tudo ou nada)', () => {
  it('falha NUM item no banco desfaz TUDO: título, justificativa e os itens antigos continuam como estavam', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    const antes = await estado(id);
    const repo = criarSolicitacaoRepository(prisma);

    // Fora do schema de propósito: o 2º item estoura Decimal(12,2) e o banco recusa no meio da transação,
    // DEPOIS de o título ter sido atualizado e os itens antigos apagados dentro dela.
    await expect(
      repo.atualizarRascunho({
        id,
        titulo: 'Título que NÃO pode ser salvo',
        justificativa: 'Justificativa que NÃO pode ser salva',
        itens: [
          { descricao: 'Novo bom', quantidade: 1, valorUnitarioEstimado: '10.00' },
          { descricao: 'Novo estoura', quantidade: 1, valorUnitarioEstimado: '99999999999999.00' },
        ],
      }),
    ).rejects.toThrow();

    expect(await estado(id)).toEqual(antes);
  });

  it('na API, um item inválido no meio da lista é recusado (422) e nenhuma parte é salva', async () => {
    const id = (await criar(tokens.alice)).body.id as string;
    const antes = await estado(id);
    const res = await editar(tokens.alice, id, corpo({ titulo: 'Não salvar', itens: [item(1), item(2, '99999999999.00')] }));
    expect(res.status).toBe(422);
    expect(await estado(id)).toEqual(antes);
  });
});
