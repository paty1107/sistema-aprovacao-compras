import { ETAPAS, ROTULO_ETAPA, ehEtapa, type Etapa } from './etapas';
import { ESTADO_PADRAO, paraQuery, type EstadoLista } from './filtros-lista';

/**
 * Regras do painel que não dependem de tela: período (guardado na URL), links de drill-down e formatação.
 * O período filtra pela DATA DE CRIAÇÃO da solicitação, a mesma da lista, para que o número do card e o total da
 * lista aberta ao clicar nele sejam os mesmos.
 */

export type AtalhoPeriodo = '30d' | '90d' | 'ano' | 'custom';

export interface PeriodoPainel {
  atalho: AtalhoPeriodo;
  /** AAAA-MM-DD (dia inteiro, horário de Brasília). */
  de: string;
  ate: string;
}

export const ATALHOS: { id: Exclude<AtalhoPeriodo, 'custom'>; rotulo: string }[] = [
  { id: '30d', rotulo: 'Últimos 30 dias' },
  { id: '90d', rotulo: 'Últimos 90 dias' },
  { id: 'ano', rotulo: 'Este ano' },
];
export const ATALHO_PADRAO: AtalhoPeriodo = '30d';

/** Etapas "em andamento": já enviadas e ainda sem desfecho (rascunho não conta). */
export const ETAPAS_EM_ANDAMENTO: Etapa[] = ['APROVACAO_GESTOR', 'COTACAO', 'APROVACAO_FINANCEIRA'];

const REGEX_DATA = /^\d{4}-\d{2}-\d{2}$/;

function dataValida(v: string | undefined): v is string {
  if (!v || !REGEX_DATA.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** "Hoje" como AAAA-MM-DD no fuso de Brasília (o servidor pode estar em UTC). */
export function hojeEmSaoPaulo(agora: Date): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(agora);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

export function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function periodoDoAtalho(atalho: Exclude<AtalhoPeriodo, 'custom'>, agora: Date): PeriodoPainel {
  const hoje = hojeEmSaoPaulo(agora);
  if (atalho === '30d') return { atalho, de: somarDias(hoje, -29), ate: hoje };
  if (atalho === '90d') return { atalho, de: somarDias(hoje, -89), ate: hoje };
  return { atalho, de: `${hoje.slice(0, 4)}-01-01`, ate: hoje };
}

type Parametros = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Lê a URL com tolerância: qualquer valor inválido cai no período padrão (a página nunca quebra). */
export function lerPeriodo(params: Parametros, agora: Date): PeriodoPainel {
  const atalho = primeiro(params['periodo']);
  if (atalho === '90d' || atalho === 'ano' || atalho === '30d') return periodoDoAtalho(atalho, agora);
  if (atalho === 'custom') {
    const de = primeiro(params['de']);
    const ate = primeiro(params['ate']);
    if (dataValida(de) && dataValida(ate) && de <= ate) return { atalho: 'custom', de, ate };
  }
  return periodoDoAtalho(ATALHO_PADRAO as '30d', agora);
}

/** Query da URL do painel. O padrão é omitido (link curto e estável). */
export function paraQueryPeriodo(p: PeriodoPainel): string {
  if (p.atalho === 'custom') return new URLSearchParams({ periodo: 'custom', de: p.de, ate: p.ate }).toString();
  return p.atalho === ATALHO_PADRAO ? '' : new URLSearchParams({ periodo: p.atalho }).toString();
}

export function hrefPainel(p: PeriodoPainel): string {
  const q = paraQueryPeriodo(p);
  return q ? `/painel?${q}` : '/painel';
}

/** Parâmetros de GET /api/painel (dia inteiro em Brasília, como na lista). */
export function paramsApiPainel(p: PeriodoPainel): URLSearchParams {
  return new URLSearchParams({ criadoDe: `${p.de}T00:00:00-03:00`, criadoAte: `${p.ate}T23:59:59.999-03:00` });
}

/** Lista de solicitações já filtrada, com o MESMO período do painel. */
export function linkLista(p: PeriodoPainel, filtros: Partial<EstadoLista> = {}): string {
  const q = paraQuery({ ...ESTADO_PADRAO, de: p.de, ate: p.ate, ...filtros });
  return q ? `/solicitacoes?${q}` : '/solicitacoes';
}

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatarReais = (v: number) => MOEDA.format(v).replace(/\u00a0/g, ' ');
export const formatarInteiro = (v: number) => new Intl.NumberFormat('pt-BR').format(v);

/** 52,5 → "2 d 4 h"; 5 → "5 h"; 0,2 → "menos de 1 h"; null → "—". */
export function formatarDuracaoHoras(horas: number | null): string {
  if (horas === null) return '—';
  if (horas < 1) return 'menos de 1 h';
  const total = Math.round(horas);
  const dias = Math.floor(total / 24);
  const resto = total % 24;
  if (dias === 0) return `${resto} h`;
  return resto === 0 ? `${dias} d` : `${dias} d ${resto} h`;
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "2026-12" → { curto: "dez/26", longo: "dezembro de 2026" } */
export function rotuloMes(mes: string): { curto: string; longo: string } {
  const [ano = '', m = '1'] = mes.split('-');
  const i = Math.min(Math.max(Number(m) - 1, 0), 11);
  return { curto: `${MESES_CURTOS[i]}/${ano.slice(2)}`, longo: `${MESES_LONGOS[i]} de ${ano}` };
}

export function formatarDataCurta(data: string): string {
  const [a, m, d] = data.split('-');
  return `${d}/${m}/${a}`;
}

/** Soma das contagens de etapas. */
export const somar = (itens: { total: number }[]) => itens.reduce((acc, i) => acc + i.total, 0);

/** Todas as etapas, na ordem do fluxo, com a contagem (0 quando a API não trouxe a etapa). */
export function etapasComTotal(itens: { etapa: string; total: number }[]): { etapa: Etapa; total: number }[] {
  const mapa = new Map(itens.filter((i) => ehEtapa(i.etapa)).map((i) => [i.etapa, i.total]));
  return ETAPAS.map((etapa) => ({ etapa, total: mapa.get(etapa) ?? 0 }));
}

export const rotuloEtapa = (etapa: Etapa) => ROTULO_ETAPA[etapa];
