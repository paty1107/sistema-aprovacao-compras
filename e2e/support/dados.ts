import { request, type APIRequestContext } from '@playwright/test';
import { PESSOAS, SENHA, URL_API, type Pessoa } from './ambiente';

/**
 * Cria os dados de cada teste DIRETO na API (rápido e sem depender da interface); o que está sob teste é feito pela tela.
 * Cada teste cria as suas próprias solicitações, com título único, por isso os testes rodam em paralelo sem se pisar.
 */
let contador = 0;
export const tituloUnico = (prefixo: string) => `${prefixo} ${Date.now().toString(36)}${(contador++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export interface ClienteApi {
  token: string;
  contexto: APIRequestContext;
}

export async function entrarNaApi(pessoa: Pessoa): Promise<ClienteApi> {
  const contexto = await request.newContext({ baseURL: URL_API });
  const resposta = await contexto.post('/api/auth/login', { data: { email: PESSOAS[pessoa].email, senha: SENHA } });
  if (!resposta.ok()) throw new Error(`Login de ${pessoa} na API falhou: ${resposta.status()}`);
  const { token } = (await resposta.json()) as { token: string };
  return { token, contexto };
}

async function chamar<T>(c: ClienteApi, metodo: 'post' | 'put' | 'patch', caminho: string, data?: unknown): Promise<T> {
  const resposta = await c.contexto[metodo](caminho, { data, headers: { Authorization: `Bearer ${c.token}` } });
  if (!resposta.ok()) throw new Error(`${metodo.toUpperCase()} ${caminho} → ${resposta.status()}: ${await resposta.text()}`);
  return (await resposta.json()) as T;
}

export interface ItemEntrada {
  descricao: string;
  quantidade: number;
  valorUnitarioEstimado: string;
}

export const ITENS_PADRAO: ItemEntrada[] = [
  { descricao: 'Notebook 14 polegadas', quantidade: 2, valorUnitarioEstimado: '4000.00' },
  { descricao: 'Mouse sem fio', quantidade: 5, valorUnitarioEstimado: '100.00' },
];

export interface SolicitacaoCriada {
  id: string;
  numero: number;
  titulo: string;
}

export async function criarRascunho(c: ClienteApi, titulo = tituloUnico('Compra de equipamentos'), itens: ItemEntrada[] = ITENS_PADRAO): Promise<SolicitacaoCriada> {
  const sol = await chamar<{ id: string; numero: number }>(c, 'post', '/api/solicitacoes', {
    titulo,
    justificativa: 'Necessário para a equipe cumprir a meta do trimestre.',
    itens,
  });
  return { id: sol.id, numero: sol.numero, titulo };
}

export const transicionar = (c: ClienteApi, id: string, acao: string, extra: Record<string, string> = {}) =>
  chamar(c, 'patch', `/api/solicitacoes/${id}/transicao`, { acao, ...extra });

export async function cadastrarCotacao(c: ClienteApi, id: string, fornecedor: string, valorTotal: string, prazoEntregaDias = 5): Promise<{ id: string }> {
  return chamar<{ id: string }>(c, 'post', `/api/solicitacoes/${id}/cotacoes`, { fornecedor, valorTotal, prazoEntregaDias });
}

export const selecionarCotacao = (c: ClienteApi, id: string, cotacaoId: string) => chamar(c, 'patch', `/api/solicitacoes/${id}/cotacoes/${cotacaoId}/selecionar`, {});

/** Leva uma solicitação (por padrão, de Alice) até a etapa pedida, pela API: RASCUNHO → APROVACAO_GESTOR → COTACAO. */
export async function criarAte(
  etapa: 'RASCUNHO' | 'APROVACAO_GESTOR' | 'COTACAO',
  titulo?: string,
  itens?: ItemEntrada[],
  quem: { solicitante: Pessoa; gestor: Pessoa } = { solicitante: 'alice', gestor: 'bob' },
): Promise<SolicitacaoCriada> {
  const alice = await entrarNaApi(quem.solicitante);
  const sol = await criarRascunho(alice, titulo, itens);
  if (etapa !== 'RASCUNHO') await transicionar(alice, sol.id, 'SUBMETER');
  if (etapa === 'COTACAO') {
    const bob = await entrarNaApi(quem.gestor);
    await transicionar(bob, sol.id, 'APROVAR_GESTOR');
    await bob.contexto.dispose();
  }
  await alice.contexto.dispose();
  return sol;
}

/** Conclui uma solicitação inteira pela API (usada no teste do painel, que só quer números para conferir). */
export async function concluirPelaApi(c: { solicitante: Pessoa; gestor: Pessoa }, titulo: string, valorCotacao: string): Promise<SolicitacaoCriada> {
  const solicitante = await entrarNaApi(c.solicitante);
  const gestor = await entrarNaApi(c.gestor);
  const compras = await entrarNaApi('carol');
  const sol = await criarRascunho(solicitante, titulo);
  await transicionar(solicitante, sol.id, 'SUBMETER');
  await transicionar(gestor, sol.id, 'APROVAR_GESTOR');
  const cot = await cadastrarCotacao(compras, sol.id, 'Fornecedor Único', valorCotacao);
  await selecionarCotacao(compras, sol.id, cot.id);
  await transicionar(compras, sol.id, 'AVANCAR_COTACAO');
  await Promise.all([solicitante, gestor, compras].map((x) => x.contexto.dispose()));
  return sol;
}
