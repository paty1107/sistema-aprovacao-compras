import { describe, expect, it } from 'vitest';
import {
  LIMITES_COTACAO, MENSAGENS, MENSAGENS_COTACAO, atualizarCotacaoSchema, compararCotacoes, corpoAtualizarCotacaoSchema, corpoCotacaoSchema,
  cotacaoSchema, estimadoDosItens,
} from '../src/index.js';

const valida = { fornecedor: 'TecnoMais', valorTotal: '18150', prazoEntregaDias: 7 };
const primeiras = (r: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) => {
  const m: Record<string, string> = {};
  for (const i of r.error?.issues ?? []) m[i.path.join('.')] ??= i.message;
  return m;
};

describe('cotacaoSchema', () => {
  it('aceita e normaliza (valor em string com 2 casas, observação vazia some, textos aparados)', () => {
    const r = cotacaoSchema.parse({ ...valida, fornecedor: '  TecnoMais  ', observacao: '   ' });
    expect(r).toEqual({ fornecedor: 'TecnoMais', valorTotal: '18150.00', prazoEntregaDias: 7, observacao: undefined });
    expect(cotacaoSchema.parse({ ...valida, valorTotal: 99.9, observacao: ' Frete incluso ' })).toMatchObject({ valorTotal: '99.90', observacao: 'Frete incluso' });
  });

  it('fornecedor obrigatório e com limite', () => {
    expect(primeiras(cotacaoSchema.safeParse({ ...valida, fornecedor: '  ' }))['fornecedor']).toBe(MENSAGENS_COTACAO.fornecedorObrigatorio);
    expect(primeiras(cotacaoSchema.safeParse({ ...valida, fornecedor: undefined }))['fornecedor']).toBe(MENSAGENS_COTACAO.fornecedorObrigatorio);
    expect(primeiras(cotacaoSchema.safeParse({ ...valida, fornecedor: 'x'.repeat(LIMITES_COTACAO.fornecedorMax + 1) }))['fornecedor']).toBe(MENSAGENS_COTACAO.fornecedorLongo);
  });

  it('valor total: vazio, zero, formato e float com ruído têm mensagens próprias', () => {
    const v = (valorTotal: unknown) => primeiras(cotacaoSchema.safeParse({ ...valida, valorTotal }))['valorTotal'];
    expect(v('')).toBe(MENSAGENS_COTACAO.valorObrigatorio);
    expect(v(undefined)).toBe(MENSAGENS_COTACAO.valorObrigatorio);
    expect(v('0.00')).toBe(MENSAGENS.valorMinimo);
    expect(v('10.999')).toBe(MENSAGENS.valorInvalido);
    expect(v(0.1 + 0.2)).toBe(MENSAGENS.valorInvalido);
    expect(v('99999999999.00')).toBe(MENSAGENS.valorInvalido);
  });

  it('prazo: inteiro de 1 a 3650 dias', () => {
    const p = (prazoEntregaDias: unknown) => primeiras(cotacaoSchema.safeParse({ ...valida, prazoEntregaDias }))['prazoEntregaDias'];
    expect(p(0)).toBe(MENSAGENS_COTACAO.prazoMinimo);
    expect(p(-3)).toBe(MENSAGENS_COTACAO.prazoMinimo);
    expect(p(1.5)).toBe(MENSAGENS_COTACAO.prazoInvalido);
    expect(p('7')).toBe(MENSAGENS_COTACAO.prazoInvalido);
    expect(p(undefined)).toBe(MENSAGENS_COTACAO.prazoObrigatorio);
    expect(p(LIMITES_COTACAO.prazoMaxDias + 1)).toBe(MENSAGENS_COTACAO.prazoMaximo);
    expect(p(1)).toBeUndefined();
    expect(p(LIMITES_COTACAO.prazoMaxDias)).toBeUndefined();
  });

  it('observação com limite', () => {
    expect(primeiras(cotacaoSchema.safeParse({ ...valida, observacao: 'x'.repeat(501) }))['observacao']).toBe(MENSAGENS_COTACAO.observacaoLonga);
  });
});

describe('edição parcial e versão', () => {
  it('PATCH: só os campos enviados são validados; pelo menos um', () => {
    expect(atualizarCotacaoSchema.parse({ prazoEntregaDias: 3 })).toEqual({ prazoEntregaDias: 3 });
    expect(atualizarCotacaoSchema.safeParse({}).success).toBe(false);
    expect(primeiras(atualizarCotacaoSchema.safeParse({ valorTotal: '0' }))['valorTotal']).toBe(MENSAGENS.valorMinimo);
  });

  it('a versão das cotações é opcional e inteira ≥ 0; sozinha não basta para editar', () => {
    expect(corpoCotacaoSchema.parse({ ...valida, versaoCotacoes: 4 }).versaoCotacoes).toBe(4);
    expect(corpoCotacaoSchema.safeParse({ ...valida, versaoCotacoes: -1 }).success).toBe(false);
    expect(corpoCotacaoSchema.safeParse({ ...valida, versaoCotacoes: 1.5 }).success).toBe(false);
    expect(corpoAtualizarCotacaoSchema.safeParse({ versaoCotacoes: 2 }).success).toBe(false);
    expect(corpoAtualizarCotacaoSchema.safeParse({ fornecedor: 'X', versaoCotacoes: 2 }).success).toBe(true);
  });
});

describe('comparativo', () => {
  const estimado = estimadoDosItens([{ quantidade: 3, valorUnitarioEstimado: '6200.00' }, { quantidade: 10, valorUnitarioEstimado: '45.50' }]); // 19.055,00

  it('estimado = soma dos itens em centavos (sem float)', () => {
    expect(estimado).toBe(1_905_500n);
    expect(estimadoDosItens([{ quantidade: 3, valorUnitarioEstimado: '0.10' }])).toBe(30n);
  });

  it('destaca o menor valor e o menor prazo e calcula a diferença em R$ e %', () => {
    const c = compararCotacoes(
      [
        { id: 'a', valorTotal: '18150.00', prazoEntregaDias: 7 },
        { id: 'b', valorTotal: '17890.00', prazoEntregaDias: 10 },
        { id: 'c', valorTotal: '20000.00', prazoEntregaDias: 3 },
      ],
      estimado,
    );
    expect(c.map((x) => [x.id, x.menorValor, x.menorPrazo])).toEqual([['a', false, false], ['b', true, false], ['c', false, true]]);
    expect(c[0]!.diferencaCentavos).toBe(-90_500n); // 18.150 − 19.055
    expect(c[0]!.diferencaPercentual).toBeCloseTo(-4.75, 2);
    expect(c[2]!.diferencaCentavos).toBe(94_500n);
    expect(c[2]!.diferencaPercentual).toBeCloseTo(4.96, 2);
  });

  it('empate no menor valor ou prazo: todas as empatadas ficam destacadas', () => {
    const c = compararCotacoes([{ id: 'a', valorTotal: '10.00', prazoEntregaDias: 5 }, { id: 'b', valorTotal: '10.00', prazoEntregaDias: 5 }, { id: 'c', valorTotal: '11.00', prazoEntregaDias: 9 }], 1000n);
    expect(c.map((x) => x.menorValor)).toEqual([true, true, false]);
    expect(c.map((x) => x.menorPrazo)).toEqual([true, true, false]);
  });

  it('uma só cotação é, ao mesmo tempo, o menor valor e o menor prazo', () => {
    const [c] = compararCotacoes([{ id: 'a', valorTotal: '10.00', prazoEntregaDias: 5 }], 1000n);
    expect(c).toMatchObject({ menorValor: true, menorPrazo: true, diferencaCentavos: 0n, diferencaPercentual: 0 });
  });

  it('igual ao estimado = 0%; sem estimado (zero) não há percentual; lista vazia', () => {
    expect(compararCotacoes([{ id: 'a', valorTotal: '100.00', prazoEntregaDias: 1 }], 10_000n)[0]).toMatchObject({ diferencaCentavos: 0n, diferencaPercentual: 0 });
    expect(compararCotacoes([{ id: 'a', valorTotal: '100.00', prazoEntregaDias: 1 }], 0n)[0]).toMatchObject({ diferencaCentavos: 10_000n, diferencaPercentual: null });
    expect(compararCotacoes([], 100n)).toEqual([]);
  });

  it('valor ilegível não quebra nem ganha destaque de menor valor', () => {
    const c = compararCotacoes([{ id: 'a', valorTotal: 'abc', prazoEntregaDias: 1 }, { id: 'b', valorTotal: '5.00', prazoEntregaDias: 2 }], 100n);
    expect(c[0]).toMatchObject({ menorValor: false, diferencaCentavos: null, diferencaPercentual: null });
    expect(c[1]!.menorValor).toBe(true);
  });
});
