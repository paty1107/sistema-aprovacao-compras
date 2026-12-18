import { ehEtapa, type Etapa } from './etapas';

/** Campos que a API aceita em `ordenarPor` na listagem. */
export const CAMPOS_ORDENAVEIS = ['numero', 'prazoEtapaAtual', 'valorTotal', 'criadoEm'] as const;
export type CampoOrdenacao = (typeof CAMPOS_ORDENAVEIS)[number];
export type Ordem = 'asc' | 'desc';

export const OPCOES_POR_PAGINA = [10, 20, 50, 100] as const;
export const POR_PAGINA_PADRAO = 20;

/** Estado completo da lista. Tudo isto vive na URL (query string). */
export interface EstadoLista {
  etapa: Etapa[];
  departamentoId?: string;
  /** Datas no formato AAAA-MM-DD (dia inteiro, horário de Brasília). */
  de?: string;
  ate?: string;
  atrasadas: boolean;
  /** Atalho "Aguardando minha ação": a API decide, por perfil, o que depende do usuário. */
  acao: boolean;
  busca?: string;
  pagina: number;
  itens: number;
  ordenarPor: CampoOrdenacao;
  ordem: Ordem;
}

export const ESTADO_PADRAO: EstadoLista = {
  etapa: [],
  atrasadas: false,
  acao: false,
  pagina: 1,
  itens: POR_PAGINA_PADRAO,
  ordenarPor: 'criadoEm',
  ordem: 'desc',
};

type Parametros = Record<string, string | string[] | undefined>;

const REGEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function primeiro(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function dataValida(v: string | undefined): string | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v;
}

/** Lê a query string com tolerância: valor inválido vira o padrão (nunca quebra a página). */
export function lerEstado(params: Parametros): EstadoLista {
  const etapas = ([] as string[]).concat(params['etapa'] ?? []).filter(ehEtapa);
  const departamento = primeiro(params['departamento']);
  const busca = primeiro(params['busca'])?.trim().slice(0, 200);
  const pagina = Number.parseInt(primeiro(params['pagina']) ?? '', 10);
  const itens = Number.parseInt(primeiro(params['itens']) ?? '', 10);
  const campo = primeiro(params['ordenarPor']);
  const ordenarPor = (CAMPOS_ORDENAVEIS as readonly string[]).includes(campo ?? '')
    ? (campo as CampoOrdenacao)
    : ESTADO_PADRAO.ordenarPor;
  const ordemParam = primeiro(params['ordem']);
  const ordem: Ordem = ordemParam === 'asc' || ordemParam === 'desc' ? ordemParam : ordenarPor === 'criadoEm' ? 'desc' : 'asc';

  return {
    etapa: [...new Set(etapas as Etapa[])],
    departamentoId: departamento && REGEX_UUID.test(departamento) ? departamento : undefined,
    de: dataValida(primeiro(params['de'])),
    ate: dataValida(primeiro(params['ate'])),
    atrasadas: primeiro(params['atrasadas']) === '1',
    acao: primeiro(params['acao']) === '1',
    busca: busca || undefined,
    pagina: Number.isInteger(pagina) && pagina >= 1 ? pagina : 1,
    itens: (OPCOES_POR_PAGINA as readonly number[]).includes(itens) ? itens : POR_PAGINA_PADRAO,
    ordenarPor,
    ordem,
  };
}

export function lerEstadoDeSearchParams(sp: URLSearchParams): EstadoLista {
  const params: Parametros = {};
  for (const chave of new Set(sp.keys())) params[chave] = sp.getAll(chave);
  return lerEstado(params);
}

/** Query string da URL do front (omite os valores padrão, para links curtos e estáveis). */
export function paraQuery(base: EstadoLista, mudancas: Partial<EstadoLista> = {}): string {
  const e = { ...base, ...mudancas };
  const q = new URLSearchParams();
  for (const etapa of e.etapa) q.append('etapa', etapa);
  if (e.departamentoId) q.set('departamento', e.departamentoId);
  if (e.de) q.set('de', e.de);
  if (e.ate) q.set('ate', e.ate);
  if (e.atrasadas) q.set('atrasadas', '1');
  if (e.acao) q.set('acao', '1');
  if (e.busca) q.set('busca', e.busca);
  if (e.ordenarPor !== ESTADO_PADRAO.ordenarPor || e.ordem !== ESTADO_PADRAO.ordem) {
    q.set('ordenarPor', e.ordenarPor);
    q.set('ordem', e.ordem);
  }
  if (e.itens !== POR_PAGINA_PADRAO) q.set('itens', String(e.itens));
  if (e.pagina > 1) q.set('pagina', String(e.pagina));
  return q.toString();
}

/** Só os filtros (sem página, itens e ordenação): usado na exportação. */
export function paraQueryFiltros(e: EstadoLista): string {
  return paraQuery({ ...ESTADO_PADRAO, etapa: e.etapa, departamentoId: e.departamentoId, de: e.de, ate: e.ate, atrasadas: e.atrasadas, acao: e.acao, busca: e.busca });
}

function filtrosDaApi(e: EstadoLista, q: URLSearchParams) {
  for (const etapa of e.etapa) q.append('etapa', etapa);
  if (e.departamentoId) q.set('departamentoId', e.departamentoId);
  // O período é por dia inteiro no horário de Brasília (UTC-3, sem horário de verão desde 2019).
  if (e.de) q.set('criadoDe', `${e.de}T00:00:00-03:00`);
  if (e.ate) q.set('criadoAte', `${e.ate}T23:59:59.999-03:00`);
  if (e.atrasadas) q.set('atrasadas', 'true');
  if (e.acao) q.set('aguardandoMinhaAcao', 'true');
  if (e.busca) q.set('busca', e.busca);
}

/** Parâmetros de GET /api/solicitacoes. */
export function paraQueryApi(e: EstadoLista): URLSearchParams {
  const q = new URLSearchParams();
  filtrosDaApi(e, q);
  q.set('page', String(e.pagina));
  q.set('pageSize', String(e.itens));
  q.set('ordenarPor', e.ordenarPor);
  q.set('ordem', e.ordem);
  return q;
}

/** Parâmetros de GET /api/solicitacoes/exportar.xlsx (mesmos filtros, sem paginação). */
export function paraQueryApiExportacao(e: EstadoLista): URLSearchParams {
  const q = new URLSearchParams();
  filtrosDaApi(e, q);
  return q;
}

export function temFiltrosAtivos(e: EstadoLista): boolean {
  return e.etapa.length > 0 || Boolean(e.departamentoId || e.de || e.ate || e.busca) || e.atrasadas || e.acao;
}

/** Ordem do próximo clique no cabeçalho: coluna nova começa em ascendente; a atual alterna. */
export function proximaOrdem(e: EstadoLista, campo: CampoOrdenacao): Ordem {
  if (e.ordenarPor !== campo) return 'asc';
  return e.ordem === 'asc' ? 'desc' : 'asc';
}
