import { describe, expect, it } from 'vitest';
import { ESTADO_PADRAO, lerEstado, paraQuery, paraQueryApi, paraQueryApiExportacao, paraQueryFiltros, proximaOrdem, temFiltrosAtivos } from '@/lib/filtros-lista';

const UUID = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b';

describe('lerEstado (URL → estado)', () => {
  it('sem parâmetros devolve o padrão', () => {
    expect(lerEstado({})).toEqual(ESTADO_PADRAO);
  });

  it('lê filtros, página, itens e ordenação', () => {
    const e = lerEstado({ etapa: ['COTACAO', 'CONCLUIDA'], departamento: UUID, de: '2026-01-05', ate: '2026-02-10', atrasadas: '1', busca: ' monitor ', pagina: '3', itens: '50', ordenarPor: 'numero', ordem: 'desc' });
    expect(e).toMatchObject({ etapa: ['COTACAO', 'CONCLUIDA'], departamentoId: UUID, de: '2026-01-05', ate: '2026-02-10', atrasadas: true, busca: 'monitor', pagina: 3, itens: 50, ordenarPor: 'numero', ordem: 'desc' });
  });

  it('aceita uma única etapa (string) e ignora etapas inválidas e repetidas', () => {
    expect(lerEstado({ etapa: 'COTACAO' }).etapa).toEqual(['COTACAO']);
    expect(lerEstado({ etapa: ['COTACAO', 'XYZ', 'COTACAO'] }).etapa).toEqual(['COTACAO']);
  });

  it('valores inválidos viram o padrão (a página nunca quebra)', () => {
    const e = lerEstado({ pagina: '-4', itens: '7', ordenarPor: 'titulo; DROP', ordem: 'sideways', de: '2026-13-45', departamento: 'nao-uuid', atrasadas: 'sim' });
    expect(e).toEqual(ESTADO_PADRAO);
  });

  it('ordenar só por campos permitidos pela API', () => {
    expect(lerEstado({ ordenarPor: 'titulo' }).ordenarPor).toBe('criadoEm');
    for (const campo of ['numero', 'prazoEtapaAtual', 'valorTotal', 'criadoEm']) expect(lerEstado({ ordenarPor: campo }).ordenarPor).toBe(campo);
  });
});

describe('paraQuery (estado → URL)', () => {
  it('omite os valores padrão', () => {
    expect(paraQuery(ESTADO_PADRAO)).toBe('');
  });

  it('inclui filtros e página, e volta ida-e-volta com lerEstado', () => {
    const estado = { ...ESTADO_PADRAO, etapa: ['COTACAO' as const, 'REPROVADA' as const], departamentoId: UUID, atrasadas: true, busca: 'cadeira', pagina: 2, itens: 10, ordenarPor: 'valorTotal' as const, ordem: 'desc' as const };
    const q = paraQuery(estado);
    expect(q).toContain('etapa=COTACAO&etapa=REPROVADA');
    expect(q).toContain('atrasadas=1');
    expect(q).toContain('pagina=2');
    expect(lerEstado(Object.fromEntries(new URLSearchParams(q).entries()) && Object.fromEntries([...new Set(new URLSearchParams(q).keys())].map((k) => [k, new URLSearchParams(q).getAll(k)])))).toEqual(estado);
  });

  it('paraQueryFiltros descarta página, itens e ordenação', () => {
    const q = paraQueryFiltros({ ...ESTADO_PADRAO, busca: 'x', pagina: 4, itens: 50, ordenarPor: 'numero', ordem: 'asc' });
    expect(q).toBe('busca=x');
  });
});

describe('parâmetros enviados à API', () => {
  it('traduz os nomes e o período em dia inteiro (Brasília)', () => {
    const q = paraQueryApi({ ...ESTADO_PADRAO, etapa: ['COTACAO'], departamentoId: UUID, de: '2026-03-01', ate: '2026-03-31', atrasadas: true, busca: 'mesa', pagina: 2, itens: 10, ordenarPor: 'prazoEtapaAtual', ordem: 'asc' });
    expect(q.getAll('etapa')).toEqual(['COTACAO']);
    expect(q.get('departamentoId')).toBe(UUID);
    expect(q.get('criadoDe')).toBe('2026-03-01T00:00:00-03:00');
    expect(q.get('criadoAte')).toBe('2026-03-31T23:59:59.999-03:00');
    expect(q.get('atrasadas')).toBe('true');
    expect(q.get('busca')).toBe('mesa');
    expect(q.get('page')).toBe('2');
    expect(q.get('pageSize')).toBe('10');
    expect(q.get('ordenarPor')).toBe('prazoEtapaAtual');
    expect(q.get('ordem')).toBe('asc');
  });

  it('o atalho vira aguardandoMinhaAcao na API, na lista e na exportação', () => {
    const estado = { ...ESTADO_PADRAO, acao: true };
    expect(paraQueryApi(estado).get('aguardandoMinhaAcao')).toBe('true');
    expect(paraQueryApiExportacao(estado).get('aguardandoMinhaAcao')).toBe('true');
    expect(paraQueryApi(ESTADO_PADRAO).has('aguardandoMinhaAcao')).toBe(false);
  });

  it('a exportação leva os mesmos filtros, mas sem paginação e ordenação', () => {
    const q = paraQueryApiExportacao({ ...ESTADO_PADRAO, busca: 'mesa', pagina: 5, itens: 50 });
    expect(q.get('busca')).toBe('mesa');
    expect(q.has('page')).toBe(false);
    expect(q.has('pageSize')).toBe(false);
    expect(q.has('ordenarPor')).toBe(false);
  });
});

describe('atalho na URL', () => {
  it('acao=1 vai e volta da URL e conta como filtro ativo', () => {
    expect(lerEstado({ acao: '1' }).acao).toBe(true);
    expect(lerEstado({ acao: 'sim' }).acao).toBe(false);
    expect(paraQuery({ ...ESTADO_PADRAO, acao: true })).toBe('acao=1');
    expect(paraQueryFiltros({ ...ESTADO_PADRAO, acao: true, pagina: 2 })).toBe('acao=1');
    expect(temFiltrosAtivos({ ...ESTADO_PADRAO, acao: true })).toBe(true);
  });
});

describe('proximaOrdem', () => {
  it('coluna nova começa ascendente; a atual alterna', () => {
    expect(proximaOrdem(ESTADO_PADRAO, 'numero')).toBe('asc');
    expect(proximaOrdem({ ...ESTADO_PADRAO, ordenarPor: 'numero', ordem: 'asc' }, 'numero')).toBe('desc');
    expect(proximaOrdem({ ...ESTADO_PADRAO, ordenarPor: 'numero', ordem: 'desc' }, 'numero')).toBe('asc');
  });
});
