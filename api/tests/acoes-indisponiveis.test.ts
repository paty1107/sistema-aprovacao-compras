import { describe, expect, it } from 'vitest';
import { PreCondicaoNaoAtendida, calcularAcoesPermitidas, resolverTransicao, type EntradaTransicao } from '../src/services/maquina-estados.js';

const base = (parcial: Partial<EntradaTransicao['solicitacao']>, usuario: EntradaTransicao['usuario']) => ({
  solicitacao: { etapaAtual: 'RASCUNHO' as const, solicitanteId: 'alice', gestorDepartamentoId: 'bob', totalItens: 1, cotacaoSelecionadaValor: null, ...parcial },
  usuario,
  limiteDispensa: 5000,
});
const alice = { id: 'alice', perfil: 'SOLICITANTE' as const };
const carol = { id: 'carol', perfil: 'COMPRAS' as const };

describe('acoesIndisponiveis (mesma resolverTransicao, sem regra duplicada)', () => {
  it('rascunho sem itens: enviar fica indisponível, com o motivo; o dono continua podendo editar e cancelar', () => {
    const r = calcularAcoesPermitidas(base({ totalItens: 0 }, alice));
    expect(r.acoesIndisponiveis).toEqual([{ acao: 'SUBMETER', motivo: 'Adicione ao menos um item para enviar.' }]);
    expect(r.acoesPermitidas).toEqual(['EDITAR', 'CANCELAR']);
    expect(r.destinoDasAcoes.SUBMETER).toBeUndefined();
  });

  it('rascunho com itens: enviar é permitido e nada fica indisponível', () => {
    const r = calcularAcoesPermitidas(base({ totalItens: 2 }, alice));
    expect(r.acoesPermitidas).toEqual(['EDITAR', 'SUBMETER', 'CANCELAR']);
    expect(r.acoesIndisponiveis).toEqual([]);
  });

  it('cotação sem selecionada: avançar fica indisponível para COMPRAS, que gerencia as cotações', () => {
    const r = calcularAcoesPermitidas(base({ etapaAtual: 'COTACAO' }, carol));
    expect(r.acoesIndisponiveis).toEqual([{ acao: 'AVANCAR_COTACAO', motivo: 'Selecione uma cotação para continuar.' }]);
    expect(r.acoesPermitidas).toEqual(['GERENCIAR_COTACOES']);
  });

  it('cotação selecionada: avançar passa a permitida e sai das indisponíveis', () => {
    const r = calcularAcoesPermitidas(base({ etapaAtual: 'COTACAO', cotacaoSelecionadaValor: 100 }, carol));
    expect(r.acoesPermitidas).toEqual(['GERENCIAR_COTACOES', 'AVANCAR_COTACAO']);
    expect(r.acoesIndisponiveis).toEqual([]);
  });

  it('quem NÃO tem direito à ação não recebe motivo (nem o botão): outros perfis e outros donos', () => {
    // solicitante em cotação, gestor em cotação, financeiro em cotação, outro solicitante em rascunho vazio
    for (const usuario of [alice, { id: 'bob', perfil: 'GESTOR' as const }, { id: 'dan', perfil: 'FINANCEIRO' as const }]) {
      const r = calcularAcoesPermitidas(base({ etapaAtual: 'COTACAO' }, usuario));
      expect(r.acoesIndisponiveis).toEqual([]);
      expect(r.acoesPermitidas).not.toContain('GERENCIAR_COTACOES');
    }
    const outro = calcularAcoesPermitidas(base({ totalItens: 0 }, { id: 'zeca', perfil: 'SOLICITANTE' }));
    expect(outro.acoesIndisponiveis).toEqual([]);
    expect(outro.acoesPermitidas).toEqual([]);
  });

  it('etapas em que a ação não existe não geram motivo (ex.: avançar cotação em rascunho)', () => {
    expect(calcularAcoesPermitidas(base({ totalItens: 0 }, carol)).acoesIndisponiveis).toEqual([]);
  });

  it('o motivo vem da MESMA exceção que a transição lança (a execução continua recusando com 422)', () => {
    const entrada: EntradaTransicao = { ...base({ etapaAtual: 'COTACAO' }, carol), acao: 'AVANCAR_COTACAO' };
    expect(() => resolverTransicao(entrada)).toThrow(PreCondicaoNaoAtendida);
    try {
      resolverTransicao(entrada);
    } catch (e) {
      expect(e).toMatchObject({ statusCode: 422, codigo: 'SEM_COTACAO_SELECIONADA', motivo: 'Selecione uma cotação para continuar.' });
    }
  });

  it('destino do avanço: valor igual ao limite dispensa o financeiro; um centavo acima não', () => {
    const destino = (valor: number) => calcularAcoesPermitidas(base({ etapaAtual: 'COTACAO', cotacaoSelecionadaValor: valor }, carol)).destinoDasAcoes.AVANCAR_COTACAO;
    expect(destino(4999.99)).toBe('CONCLUIDA');
    expect(destino(5000)).toBe('CONCLUIDA'); // igual ao limite: dispensa (<=)
    expect(destino(5000.01)).toBe('APROVACAO_FINANCEIRA');
  });
});

describe('comentário de auditoria ao avançar a cotação', () => {
  const avancar = (valor: number, fornecedor: string | null) =>
    resolverTransicao({
      ...base({ etapaAtual: 'COTACAO', cotacaoSelecionadaValor: valor, cotacaoSelecionadaFornecedor: fornecedor }, carol),
      acao: 'AVANCAR_COTACAO',
    });

  it('dispensa: informa a cotação vencedora e o limite', () => {
    const s = avancar(4800, 'Fornecedor C');
    expect(s).toMatchObject({ novaEtapa: 'CONCLUIDA', comentario: 'Concluída por dispensa: cotação de Fornecedor C, R$ 4.800,00 (limite R$ 5.000,00)' });
  });

  it('acima do limite: informa que foi ao financeiro', () => {
    const s = avancar(12000, 'Fornecedor A');
    expect(s).toMatchObject({ novaEtapa: 'APROVACAO_FINANCEIRA', comentario: 'Encaminhada ao financeiro: cotação de Fornecedor A, R$ 12.000,00 (acima do limite de R$ 5.000,00)' });
  });

  it('valor igual ao limite é dispensa; um centavo acima vai ao financeiro', () => {
    expect(avancar(5000, 'X').comentario).toBe('Concluída por dispensa: cotação de X, R$ 5.000,00 (limite R$ 5.000,00)');
    expect(avancar(5000.01, 'X').comentario).toBe('Encaminhada ao financeiro: cotação de X, R$ 5.000,01 (acima do limite de R$ 5.000,00)');
  });

  it('o espaço do "R$" é comum (não o espaço sem quebra), para PDF e e-mail', () => {
    expect(avancar(4800, 'F').comentario).not.toContain('\u00a0');
  });

  it('sem nome de fornecedor conhecido, o texto continua válido', () => {
    expect(avancar(100, null).comentario).toContain('cotação de fornecedor não informado, R$ 100,00');
  });
});
