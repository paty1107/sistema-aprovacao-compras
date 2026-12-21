import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

/**
 * VARREDURA DE VISIBILIDADE: toda rota que recebe o id de uma solicitação, chamada por quem NÃO vê a solicitação,
 * responde 404 idêntico ao de um id inexistente (nunca 403/409/422, que revelariam que ela existe).
 * Um teste de cobertura lê os arquivos de rotas e falha se surgir uma rota com :id que não esteja na tabela.
 */

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
const app = criarApp(criarDependencias());
const SENHA = 'Senha@Varredura1';
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 0x20)]);

interface Rota {
  metodo: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Caminho com :id, :itemId, :cotacaoId e :anexoId. */
  caminho: string;
  corpo?: object;
  arquivo?: boolean;
}

const BASE = '/api/solicitacoes/:id';
const ROTAS: Rota[] = [
  { metodo: 'get', caminho: BASE },
  { metodo: 'put', caminho: BASE, corpo: { titulo: 'Titulo novo', justificativa: 'Justificativa nova longa', itens: [{ descricao: 'x', quantidade: 1, valorUnitarioEstimado: '1.00' }] } },
  { metodo: 'patch', caminho: `${BASE}/transicao`, corpo: { acao: 'CANCELAR', comentario: 'x' } },
  { metodo: 'post', caminho: `${BASE}/itens`, corpo: { descricao: 'x', quantidade: 1, valorUnitarioEstimado: 10 } },
  { metodo: 'delete', caminho: `${BASE}/itens/:itemId` },
  { metodo: 'get', caminho: `${BASE}/pdf` },
  { metodo: 'get', caminho: `${BASE}/cotacoes` },
  { metodo: 'post', caminho: `${BASE}/cotacoes`, corpo: { fornecedor: 'X', valorTotal: '10.00', prazoEntregaDias: 1 } },
  { metodo: 'patch', caminho: `${BASE}/cotacoes/:cotacaoId`, corpo: { fornecedor: 'Y' } },
  { metodo: 'delete', caminho: `${BASE}/cotacoes/:cotacaoId` },
  { metodo: 'patch', caminho: `${BASE}/cotacoes/:cotacaoId/selecionar`, corpo: {} },
  { metodo: 'post', caminho: `${BASE}/anexos`, arquivo: true },
  { metodo: 'get', caminho: `${BASE}/anexos/:anexoId` },
  { metodo: 'delete', caminho: `${BASE}/anexos/:anexoId` },
];

type Quem = 'alice' | 'eve' | 'bob' | 'gestor2' | 'carol' | 'dan' | 'admin';
let tokens = {} as Record<Quem, string>;
let ids = { dept: '', dept2: '', usuarios: [] as string[] };
let rascunho = { sol: '', item: '', cotacao: '', anexo: '' };
let emCotacao = { sol: '', item: '', cotacao: '', anexo: '' };

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (email: string) => (await request(app).post('/api/auth/login').send({ email, senha: SENHA })).body.token as string;

async function montarSolicitacao(solicitanteId: string, etapa: 'RASCUNHO' | 'COTACAO') {
  const sol = await prisma.solicitacao.create({
    data: {
      titulo: `Varredura ${etapa}`, justificativa: 'Solicitação usada na varredura de visibilidade', departamentoId: ids.dept, solicitanteId, etapaAtual: etapa,
      itens: { create: [{ descricao: 'A', quantidade: 1, valorUnitarioEstimado: 10 }, { descricao: 'B', quantidade: 1, valorUnitarioEstimado: 20 }] },
    },
    include: { itens: true },
  });
  if (etapa === 'COTACAO') {
    // histórico: passou por APROVACAO_GESTOR e COTACAO (é o que define a visibilidade de gestor e compras)
    await prisma.historicoEtapa.createMany({
      data: [
        { solicitacaoId: sol.id, etapaOrigem: 'RASCUNHO', etapaDestino: 'APROVACAO_GESTOR', usuarioId: solicitanteId },
        { solicitacaoId: sol.id, etapaOrigem: 'APROVACAO_GESTOR', etapaDestino: 'COTACAO', usuarioId: solicitanteId },
      ],
    });
  }
  const cot = await prisma.cotacao.create({ data: { solicitacaoId: sol.id, fornecedor: 'F', valorTotal: 100, prazoEntregaDias: 2, criadoPorId: solicitanteId } });
  const anexo = await prisma.anexo.create({
    data: { solicitacaoId: sol.id, nomeOriginal: 'a.pdf', nomeArquivo: `${sol.id}-a.pdf`, mimeType: 'application/pdf', tamanhoBytes: 10, enviadoPorId: solicitanteId },
  });
  return { sol: sol.id, item: sol.itens[0]!.id, cotacao: cot.id, anexo: anexo.id };
}

beforeAll(async () => {
  const hash = await bcrypt.hash(SENHA, 4);
  const s = Date.now();
  const dept = await prisma.departamento.create({ data: { nome: `Varredura-${s}` } });
  const dept2 = await prisma.departamento.create({ data: { nome: `Varredura2-${s}` } });
  const mk = (nome: string, perfil: 'SOLICITANTE' | 'GESTOR' | 'COMPRAS' | 'FINANCEIRO' | 'ADMIN', departamentoId?: string) =>
    prisma.usuario.create({ data: { nome, email: `${nome}-vr-${s}@test.local`, senhaHash: hash, perfil, ...(departamentoId ? { departamentoId } : {}) } });
  const u = {
    alice: await mk('alice', 'SOLICITANTE', dept.id), eve: await mk('eve', 'SOLICITANTE', dept.id), bob: await mk('bob', 'GESTOR', dept.id),
    gestor2: await mk('gestor2', 'GESTOR', dept2.id), carol: await mk('carol', 'COMPRAS'), dan: await mk('dan', 'FINANCEIRO'), admin: await mk('admin', 'ADMIN'),
  };
  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: u.bob.id } });
  await prisma.departamento.update({ where: { id: dept2.id }, data: { gestorId: u.gestor2.id } });
  ids = { dept: dept.id, dept2: dept2.id, usuarios: Object.values(u).map((x) => x.id) };
  tokens = Object.fromEntries(await Promise.all(Object.entries(u).map(async ([k, v]) => [k, await login(v.email)]))) as Record<Quem, string>;
  rascunho = await montarSolicitacao(u.alice.id, 'RASCUNHO');
  emCotacao = await montarSolicitacao(u.alice.id, 'COTACAO');
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: { in: [ids.dept, ids.dept2] } } });
  await prisma.usuario.deleteMany({ where: { id: { in: ids.usuarios } } });
  await prisma.departamento.deleteMany({ where: { id: { in: [ids.dept, ids.dept2] } } });
  await prisma.$disconnect();
});

function chamar(rota: Rota, token: string, alvo: { sol: string; item: string; cotacao: string; anexo: string }) {
  const url = rota.caminho.replace(':id', alvo.sol).replace(':itemId', alvo.item).replace(':cotacaoId', alvo.cotacao).replace(':anexoId', alvo.anexo);
  const req = request(app)[rota.metodo](url).set(auth(token));
  if (rota.arquivo) return req.attach('arquivo', PDF, { filename: 'novo.pdf', contentType: 'application/pdf' });
  return rota.corpo ? req.send(rota.corpo) : req;
}

const rotulo = (r: Rota) => `${r.metodo.toUpperCase()} ${r.caminho.replace('/api/solicitacoes', '')}`;

// Quem NÃO vê cada solicitação: rascunho (só o dono e o admin veem) e cotação (gestor do depto, compras, dono e admin veem).
const SEM_VISIBILIDADE: { alvo: () => typeof rascunho; nome: string; quem: Quem[] }[] = [
  { alvo: () => rascunho, nome: 'rascunho de outra pessoa', quem: ['eve', 'bob', 'gestor2', 'carol', 'dan'] },
  { alvo: () => emCotacao, nome: 'solicitação em cotação', quem: ['eve', 'gestor2', 'dan'] },
];

describe('varredura: sem visibilidade → 404 em TODAS as rotas com id de solicitação', () => {
  for (const grupo of SEM_VISIBILIDADE) {
    for (const rota of ROTAS) {
      it(`${rotulo(rota)} — ${grupo.nome}: ${grupo.quem.join(', ')}`, async () => {
        const alvo = grupo.alvo();
        for (const quem of grupo.quem) {
          const res = await chamar(rota, tokens[quem], alvo);
          expect(res.status, `${quem} em ${rotulo(rota)}`).toBe(404);
          // indistinguível de um id que não existe (mesmo corpo): nada vaza sobre a existência
          const inexistente = await chamar(rota, tokens[quem], { ...alvo, sol: INEXISTENTE });
          expect(inexistente.status).toBe(404);
          expect(res.body, `${quem} em ${rotulo(rota)}`).toEqual(inexistente.body);
        }
      });
    }
  }

  it('nada foi alterado pelas tentativas sem visibilidade', async () => {
    for (const alvo of [rascunho, emCotacao]) {
      const sol = await prisma.solicitacao.findUniqueOrThrow({ where: { id: alvo.sol }, include: { itens: true, cotacoes: true, anexos: true } });
      expect(sol.itens).toHaveLength(2);
      expect(sol.cotacoes).toHaveLength(1);
      expect(sol.cotacoes[0]!.fornecedor).toBe('F');
      expect(sol.cotacoes[0]!.selecionada).toBe(false);
      expect(sol.anexos).toHaveLength(1);
      expect(sol.titulo).toMatch(/^Varredura/);
    }
    expect((await prisma.solicitacao.findUniqueOrThrow({ where: { id: rascunho.sol } })).etapaAtual).toBe('RASCUNHO');
    expect((await prisma.solicitacao.findUniqueOrThrow({ where: { id: emCotacao.sol } })).etapaAtual).toBe('COTACAO');
  });
});

describe('controle positivo: quem VÊ a solicitação não recebe 404 (a varredura não é um falso verde)', () => {
  const LEITURAS = ROTAS.filter((r) => r.metodo === 'get' && !r.caminho.endsWith('/:anexoId'));
  for (const rota of LEITURAS) {
    it(`${rotulo(rota)}: dono, admin e (na cotação) gestor do depto e compras`, async () => {
      for (const quem of ['alice', 'admin'] as Quem[]) expect((await chamar(rota, tokens[quem], rascunho)).status, quem).toBe(200);
      for (const quem of ['alice', 'admin', 'bob', 'carol'] as Quem[]) expect((await chamar(rota, tokens[quem], emCotacao)).status, quem).toBe(200);
    });
  }

  it('quem vê mas não pode agir recebe 403/409 (não 404): gestor tentando criar cotação', async () => {
    const res = await chamar(ROTAS.find((r) => r.metodo === 'post' && r.caminho.endsWith('/cotacoes'))!, tokens.bob, emCotacao);
    expect(res.status).toBe(403);
  });
});

describe('cobertura: toda rota com :id de solicitação está na tabela da varredura', () => {
  // arquivo de rotas → prefixo em que é montado (ver src/routes/index.ts)
  const MONTAGEM: Record<string, string> = {
    'solicitacao.routes.ts': '/solicitacoes',
    'exportacao.routes.ts': '/solicitacoes',
    'cotacao.routes.ts': '/solicitacoes/:id/cotacoes',
    'anexo.routes.ts': '/solicitacoes/:id/anexos',
  };

  // :id de OUTRO recurso (departamento, painel...) não é id de solicitação.
  const OUTROS_RECURSOS = new Set(['departamento.routes.ts']);

  it('as rotas declaradas nos arquivos são exatamente as da tabela', () => {
    const dir = join(import.meta.dirname, '../../src/routes');
    const declaradas = new Set<string>();
    for (const arquivo of readdirSync(dir).filter((f) => f.endsWith('.routes.ts'))) {
      if (OUTROS_RECURSOS.has(arquivo)) continue;
      const prefixo = MONTAGEM[arquivo];
      const texto = readFileSync(join(dir, arquivo), 'utf8');
      for (const m of texto.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']*)'/g)) {
        const completo = `/api${prefixo ?? `/__sem_montagem__/${arquivo}`}${m[2] === '/' ? '' : m[2]}`;
        if (completo.includes(':id')) declaradas.add(`${m[1]} ${completo}`);
      }
      if (!prefixo && /:id/.test(texto)) throw new Error(`${arquivo} tem :id mas não está em MONTAGEM: acrescente o prefixo e as rotas à varredura`);
    }
    const tabela = new Set(ROTAS.map((r) => `${r.metodo} ${r.caminho}`));
    expect([...declaradas].sort()).toEqual([...tabela].sort());
  });
});
