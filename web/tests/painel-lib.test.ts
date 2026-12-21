import { describe, expect, it } from 'vitest';
import { lerEstado } from '@/lib/filtros-lista';
import { rotaPermitida } from '@/lib/perfis';
import {
  etapasComTotal, formatarDuracaoHoras, formatarReais, hojeEmSaoPaulo, hrefPainel, lerPeriodo, linkLista, paraQueryPeriodo, paramsApiPainel, rotuloMes, somarDias,
} from '@/lib/painel';

const AGORA = new Date('2026-12-21T15:00:00Z'); // 12:00 em Brasília

describe('período do painel (guardado na URL)', () => {
  it('sem parâmetros: últimos 30 dias (inclui hoje)', () => {
    expect(lerPeriodo({}, AGORA)).toEqual({ atalho: '30d', de: '2026-11-22', ate: '2026-12-21' });
  });

  it('atalhos: 90 dias e este ano', () => {
    expect(lerPeriodo({ periodo: '90d' }, AGORA)).toEqual({ atalho: '90d', de: '2026-09-23', ate: '2026-12-21' });
    expect(lerPeriodo({ periodo: 'ano' }, AGORA)).toEqual({ atalho: 'ano', de: '2026-01-01', ate: '2026-12-21' });
  });

  it('personalizado válido vale como veio', () => {
    expect(lerPeriodo({ periodo: 'custom', de: '2026-03-01', ate: '2026-03-31' }, AGORA)).toEqual({ atalho: 'custom', de: '2026-03-01', ate: '2026-03-31' });
  });

  it.each([
    ['sem datas', { periodo: 'custom' }],
    ['data impossível', { periodo: 'custom', de: '2026-02-30', ate: '2026-03-31' }],
    ['formato errado', { periodo: 'custom', de: '01/03/2026', ate: '2026-03-31' }],
    ['de depois de até', { periodo: 'custom', de: '2026-04-01', ate: '2026-03-31' }],
    ['atalho desconhecido', { periodo: 'sempre' }],
    ['lixo', { periodo: ['x'], de: 'y' }],
  ])('valor inválido (%s) cai no padrão sem quebrar', (_n, params) => {
    expect(lerPeriodo(params, AGORA).atalho).toBe('30d');
  });

  it('"hoje" usa o fuso de Brasília: 01:00 UTC de 22/12 ainda é 21/12 em Brasília', () => {
    expect(hojeEmSaoPaulo(new Date('2026-12-22T01:00:00Z'))).toBe('2026-12-21');
    expect(hojeEmSaoPaulo(new Date('2026-12-22T03:00:00Z'))).toBe('2026-12-22');
    expect(lerPeriodo({}, new Date('2026-12-22T01:00:00Z')).ate).toBe('2026-12-21');
  });

  it('somarDias atravessa mês e ano', () => {
    expect(somarDias('2026-01-01', -1)).toBe('2025-12-31');
    expect(somarDias('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('URL: o padrão é omitido; os outros e o personalizado vão na query', () => {
    expect(paraQueryPeriodo(lerPeriodo({}, AGORA))).toBe('');
    expect(hrefPainel(lerPeriodo({}, AGORA))).toBe('/painel');
    expect(hrefPainel(lerPeriodo({ periodo: '90d' }, AGORA))).toBe('/painel?periodo=90d');
    expect(hrefPainel({ atalho: 'custom', de: '2026-03-01', ate: '2026-03-31' })).toBe('/painel?periodo=custom&de=2026-03-01&ate=2026-03-31');
  });

  it('API: dia inteiro no horário de Brasília', () => {
    const q = paramsApiPainel({ atalho: 'custom', de: '2026-03-01', ate: '2026-03-31' });
    expect(q.get('criadoDe')).toBe('2026-03-01T00:00:00-03:00');
    expect(q.get('criadoAte')).toBe('2026-03-31T23:59:59.999-03:00');
  });
});

describe('links de drill-down: a lista abre filtrada com o MESMO período', () => {
  const p = { atalho: 'custom' as const, de: '2026-03-01', ate: '2026-03-31' };

  it('atrasadas', () => {
    const estado = lerEstado(Object.fromEntries(new URL(linkLista(p, { atrasadas: true }), 'http://x').searchParams));
    expect(estado).toMatchObject({ atrasadas: true, de: '2026-03-01', ate: '2026-03-31' });
  });

  it('etapa (uma ou várias) e departamento', () => {
    expect(linkLista(p, { etapa: ['COTACAO'] })).toBe('/solicitacoes?etapa=COTACAO&de=2026-03-01&ate=2026-03-31');
    expect(linkLista(p, { etapa: ['APROVACAO_GESTOR', 'COTACAO'] })).toContain('etapa=APROVACAO_GESTOR&etapa=COTACAO');
    expect(linkLista(p, { departamentoId: 'abc', etapa: ['CONCLUIDA'] })).toContain('departamento=abc');
  });
});

describe('formatação', () => {
  it('duração em horas', () => {
    expect(formatarDuracaoHoras(null)).toBe('—');
    expect(formatarDuracaoHoras(0.2)).toBe('menos de 1 h');
    expect(formatarDuracaoHoras(5)).toBe('5 h');
    expect(formatarDuracaoHoras(52.4)).toBe('2 d 4 h');
    expect(formatarDuracaoHoras(48)).toBe('2 d');
  });

  it('reais com espaço comum; mês em português', () => {
    expect(formatarReais(4800)).toBe('R$ 4.800,00');
    expect(formatarReais(0)).toBe('R$ 0,00');
    expect(rotuloMes('2026-12')).toEqual({ curto: 'dez/26', longo: 'dezembro de 2026' });
    expect(rotuloMes('2026-03').longo).toBe('março de 2026');
  });

  it('etapas na ordem do fluxo, com zero quando a API não traz a etapa', () => {
    const r = etapasComTotal([{ etapa: 'COTACAO', total: 3 }, { etapa: 'DESCONHECIDA', total: 9 }]);
    expect(r.find((e) => e.etapa === 'COTACAO')!.total).toBe(3);
    expect(r.find((e) => e.etapa === 'RASCUNHO')!.total).toBe(0);
    expect(r.some((e) => (e.etapa as string) === 'DESCONHECIDA')).toBe(false);
  });
});

describe('acesso à rota /painel', () => {
  it.each(['GESTOR', 'FINANCEIRO', 'ADMIN'] as const)('%s pode', (perfil) => {
    expect(rotaPermitida('/painel', perfil)).toBe(true);
  });
  it.each(['SOLICITANTE', 'COMPRAS'] as const)('%s não pode (a página redireciona para a lista)', (perfil) => {
    expect(rotaPermitida('/painel', perfil)).toBe(false);
  });
});
