import { describe, expect, it } from 'vitest';
import type { DadosSolicitacaoParaTransicao, EntradaTransicao } from '../src/services/maquina-estados.js';
import { resolverTransicao } from '../src/services/maquina-estados.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const BASE_SOL: DadosSolicitacaoParaTransicao = {
  etapaAtual: 'RASCUNHO',
  solicitanteId: 'alice',
  gestorDepartamentoId: 'bob',
  totalItens: 2,
  cotacaoSelecionadaValor: null,
};

const U = {
  alice: { id: 'alice', perfil: 'SOLICITANTE' as const },
  bob: { id: 'bob', perfil: 'GESTOR' as const },
  outroGestor: { id: 'outro', perfil: 'GESTOR' as const },
  carol: { id: 'carol', perfil: 'COMPRAS' as const },
  dan: { id: 'dan', perfil: 'FINANCEIRO' as const },
  admin: { id: 'admin', perfil: 'ADMIN' as const },
};

function ent(overrides: Partial<EntradaTransicao> = {}): EntradaTransicao {
  return { solicitacao: BASE_SOL, acao: 'SUBMETER', usuario: U.alice, limiteDispensa: 5000, ...overrides };
}

function sol(overrides: Partial<DadosSolicitacaoParaTransicao> = {}): DadosSolicitacaoParaTransicao {
  return { ...BASE_SOL, ...overrides };
}

function esperaAppError(codigo: string, statusCode?: number) {
  return expect.objectContaining({ codigo, ...(statusCode ? { statusCode } : {}) });
}

// ---------------------------------------------------------------------------
// SUBMETER
// ---------------------------------------------------------------------------
describe('SUBMETER', () => {
  it('solicitante dono, com itens → APROVACAO_GESTOR', () => {
    expect(resolverTransicao(ent())).toEqual({ novaEtapa: 'APROVACAO_GESTOR' });
  });

  it('solicitante dono, sem itens → 422 SEM_ITENS', () => {
    expect(() => resolverTransicao(ent({ solicitacao: sol({ totalItens: 0 }) }))).toThrow(
      esperaAppError('SEM_ITENS', 422),
    );
  });

  it('solicitante não-dono → 403', () => {
    const outra = { id: 'outra-alice', perfil: 'SOLICITANTE' as const };
    expect(() => resolverTransicao(ent({ usuario: outra }))).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('gestor tenta submeter → 403', () => {
    expect(() => resolverTransicao(ent({ usuario: U.bob }))).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('compras tenta submeter → 403', () => {
    expect(() => resolverTransicao(ent({ usuario: U.carol }))).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('solicitação em APROVACAO_GESTOR → 409 TRANSICAO_INVALIDA', () => {
    expect(() => resolverTransicao(ent({ solicitacao: sol({ etapaAtual: 'APROVACAO_GESTOR' }) }))).toThrow(
      esperaAppError('TRANSICAO_INVALIDA', 409),
    );
  });
});

// ---------------------------------------------------------------------------
// CANCELAR
// ---------------------------------------------------------------------------
describe('CANCELAR', () => {
  it('solicitante dono em RASCUNHO → CANCELADA', () => {
    expect(resolverTransicao(ent({ acao: 'CANCELAR' }))).toEqual({ novaEtapa: 'CANCELADA', comentario: undefined });
  });

  it('solicitante dono em APROVACAO_GESTOR → CANCELADA', () => {
    expect(
      resolverTransicao(ent({ acao: 'CANCELAR', solicitacao: sol({ etapaAtual: 'APROVACAO_GESTOR' }) })),
    ).toMatchObject({ novaEtapa: 'CANCELADA' });
  });

  it('admin cancela em COTACAO → CANCELADA', () => {
    expect(
      resolverTransicao(ent({ acao: 'CANCELAR', usuario: U.admin, solicitacao: sol({ etapaAtual: 'COTACAO' }) })),
    ).toMatchObject({ novaEtapa: 'CANCELADA' });
  });

  it('admin cancela em APROVACAO_FINANCEIRA → CANCELADA', () => {
    expect(
      resolverTransicao(
        ent({ acao: 'CANCELAR', usuario: U.admin, solicitacao: sol({ etapaAtual: 'APROVACAO_FINANCEIRA' }) }),
      ),
    ).toMatchObject({ novaEtapa: 'CANCELADA' });
  });

  it('solicitante dono tenta cancelar em COTACAO → 403', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'CANCELAR', solicitacao: sol({ etapaAtual: 'COTACAO' }) })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('gestor (não dono) tenta cancelar → 403', () => {
    expect(() => resolverTransicao(ent({ acao: 'CANCELAR', usuario: U.bob }))).toThrow(
      esperaAppError('ACESSO_NEGADO', 403),
    );
  });

  it('qualquer transição a partir de CONCLUIDA → 409', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'CANCELAR', usuario: U.admin, solicitacao: sol({ etapaAtual: 'CONCLUIDA' }) })),
    ).toThrow(esperaAppError('TRANSICAO_INVALIDA', 409));
  });

  it('qualquer transição a partir de REPROVADA → 409', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'CANCELAR', usuario: U.admin, solicitacao: sol({ etapaAtual: 'REPROVADA' }) })),
    ).toThrow(esperaAppError('TRANSICAO_INVALIDA', 409));
  });

  it('qualquer transição a partir de CANCELADA → 409', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'CANCELAR', usuario: U.admin, solicitacao: sol({ etapaAtual: 'CANCELADA' }) })),
    ).toThrow(esperaAppError('TRANSICAO_INVALIDA', 409));
  });
});

// ---------------------------------------------------------------------------
// DEVOLVER
// ---------------------------------------------------------------------------
describe('DEVOLVER', () => {
  const emAprovacaoGestor = sol({ etapaAtual: 'APROVACAO_GESTOR' });

  it('gestor do departamento, com comentário → RASCUNHO', () => {
    expect(
      resolverTransicao(ent({ acao: 'DEVOLVER', usuario: U.bob, solicitacao: emAprovacaoGestor, comentario: 'Ajuste X' })),
    ).toEqual({ novaEtapa: 'RASCUNHO', comentario: 'Ajuste X' });
  });

  it('gestor sem comentário → 422 COMENTARIO_OBRIGATORIO', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'DEVOLVER', usuario: U.bob, solicitacao: emAprovacaoGestor })),
    ).toThrow(esperaAppError('COMENTARIO_OBRIGATORIO', 422));
  });

  it('gestor de outro departamento → 403', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'DEVOLVER', usuario: U.outroGestor, solicitacao: emAprovacaoGestor, comentario: 'x' })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('gestor que é o próprio solicitante → 403', () => {
    const solGestorEhDono = sol({ etapaAtual: 'APROVACAO_GESTOR', solicitanteId: 'bob' });
    expect(() =>
      resolverTransicao(ent({ acao: 'DEVOLVER', usuario: U.bob, solicitacao: solGestorEhDono, comentario: 'x' })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('em RASCUNHO (transição inválida) → 409', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'DEVOLVER', usuario: U.bob, comentario: 'x' })),
    ).toThrow(esperaAppError('TRANSICAO_INVALIDA', 409));
  });
});

// ---------------------------------------------------------------------------
// APROVAR_GESTOR
// ---------------------------------------------------------------------------
describe('APROVAR_GESTOR', () => {
  const emAprovacaoGestor = sol({ etapaAtual: 'APROVACAO_GESTOR' });

  it('gestor do departamento → COTACAO', () => {
    expect(resolverTransicao(ent({ acao: 'APROVAR_GESTOR', usuario: U.bob, solicitacao: emAprovacaoGestor }))).toEqual({
      novaEtapa: 'COTACAO',
    });
  });

  it('gestor de outro departamento → 403', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'APROVAR_GESTOR', usuario: U.outroGestor, solicitacao: emAprovacaoGestor })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('gestor que é o próprio solicitante → 403', () => {
    const solGestorEhDono = sol({ etapaAtual: 'APROVACAO_GESTOR', solicitanteId: 'bob' });
    expect(() =>
      resolverTransicao(ent({ acao: 'APROVAR_GESTOR', usuario: U.bob, solicitacao: solGestorEhDono })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('admin tenta aprovar como gestor → 403', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'APROVAR_GESTOR', usuario: U.admin, solicitacao: emAprovacaoGestor })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('em RASCUNHO → 409', () => {
    expect(() => resolverTransicao(ent({ acao: 'APROVAR_GESTOR', usuario: U.bob }))).toThrow(
      esperaAppError('TRANSICAO_INVALIDA', 409),
    );
  });
});

// ---------------------------------------------------------------------------
// REPROVAR_GESTOR
// ---------------------------------------------------------------------------
describe('REPROVAR_GESTOR', () => {
  const emAprovacaoGestor = sol({ etapaAtual: 'APROVACAO_GESTOR' });

  it('gestor do departamento, com motivo → REPROVADA', () => {
    expect(
      resolverTransicao(ent({ acao: 'REPROVAR_GESTOR', usuario: U.bob, solicitacao: emAprovacaoGestor, motivo: 'Sem orçamento' })),
    ).toEqual({ novaEtapa: 'REPROVADA', motivoReprovacao: 'Sem orçamento' });
  });

  it('gestor sem motivo → 422 MOTIVO_OBRIGATORIO', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'REPROVAR_GESTOR', usuario: U.bob, solicitacao: emAprovacaoGestor })),
    ).toThrow(esperaAppError('MOTIVO_OBRIGATORIO', 422));
  });

  it('gestor que é o próprio solicitante → 403', () => {
    const solGestorEhDono = sol({ etapaAtual: 'APROVACAO_GESTOR', solicitanteId: 'bob' });
    expect(() =>
      resolverTransicao(ent({ acao: 'REPROVAR_GESTOR', usuario: U.bob, solicitacao: solGestorEhDono, motivo: 'x' })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('em COTACAO (transição inválida) → 409', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'REPROVAR_GESTOR', usuario: U.bob, solicitacao: sol({ etapaAtual: 'COTACAO' }), motivo: 'x' })),
    ).toThrow(esperaAppError('TRANSICAO_INVALIDA', 409));
  });
});

// ---------------------------------------------------------------------------
// AVANCAR_COTACAO
// ---------------------------------------------------------------------------
describe('AVANCAR_COTACAO', () => {
  const emCotacao = sol({ etapaAtual: 'COTACAO' });

  it('cotação selecionada acima do limite → APROVACAO_FINANCEIRA', () => {
    expect(
      resolverTransicao(ent({ acao: 'AVANCAR_COTACAO', usuario: U.carol, solicitacao: sol({ etapaAtual: 'COTACAO', cotacaoSelecionadaValor: 10000 }) })),
    ).toMatchObject({ novaEtapa: 'APROVACAO_FINANCEIRA' });
  });

  it('cotação selecionada abaixo do limite → CONCLUIDA (dispensa)', () => {
    expect(
      resolverTransicao(ent({ acao: 'AVANCAR_COTACAO', usuario: U.carol, solicitacao: sol({ etapaAtual: 'COTACAO', cotacaoSelecionadaValor: 3000 }) })),
    ).toMatchObject({ novaEtapa: 'CONCLUIDA' });
  });

  it('cotação selecionada exatamente igual ao limite → CONCLUIDA', () => {
    expect(
      resolverTransicao(ent({ acao: 'AVANCAR_COTACAO', usuario: U.carol, solicitacao: sol({ etapaAtual: 'COTACAO', cotacaoSelecionadaValor: 5000 }) })),
    ).toMatchObject({ novaEtapa: 'CONCLUIDA' });
  });

  it('sem cotação selecionada → 422 SEM_COTACAO_SELECIONADA', () => {
    expect(() => resolverTransicao(ent({ acao: 'AVANCAR_COTACAO', usuario: U.carol, solicitacao: emCotacao }))).toThrow(
      esperaAppError('SEM_COTACAO_SELECIONADA', 422),
    );
  });

  it('financeiro tenta avançar → 403', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'AVANCAR_COTACAO', usuario: U.dan, solicitacao: sol({ etapaAtual: 'COTACAO', cotacaoSelecionadaValor: 100 }) })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('em APROVACAO_GESTOR → 409', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'AVANCAR_COTACAO', usuario: U.carol, solicitacao: sol({ etapaAtual: 'APROVACAO_GESTOR', cotacaoSelecionadaValor: 100 }) })),
    ).toThrow(esperaAppError('TRANSICAO_INVALIDA', 409));
  });
});

// ---------------------------------------------------------------------------
// APROVAR_FINANCEIRO
// ---------------------------------------------------------------------------
describe('APROVAR_FINANCEIRO', () => {
  const emAprovacaoFinanceira = sol({ etapaAtual: 'APROVACAO_FINANCEIRA' });

  it('financeiro → CONCLUIDA', () => {
    expect(resolverTransicao(ent({ acao: 'APROVAR_FINANCEIRO', usuario: U.dan, solicitacao: emAprovacaoFinanceira }))).toEqual(
      { novaEtapa: 'CONCLUIDA' },
    );
  });

  it('compras tenta aprovar → 403', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'APROVAR_FINANCEIRO', usuario: U.carol, solicitacao: emAprovacaoFinanceira })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('financeiro que é o próprio solicitante → 403', () => {
    const solFinanceiroEhDono = sol({ etapaAtual: 'APROVACAO_FINANCEIRA', solicitanteId: 'dan' });
    expect(() =>
      resolverTransicao(ent({ acao: 'APROVAR_FINANCEIRO', usuario: U.dan, solicitacao: solFinanceiroEhDono })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });

  it('em COTACAO → 409', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'APROVAR_FINANCEIRO', usuario: U.dan, solicitacao: sol({ etapaAtual: 'COTACAO' }) })),
    ).toThrow(esperaAppError('TRANSICAO_INVALIDA', 409));
  });
});

// ---------------------------------------------------------------------------
// REPROVAR_FINANCEIRO
// ---------------------------------------------------------------------------
describe('REPROVAR_FINANCEIRO', () => {
  const emAprovacaoFinanceira = sol({ etapaAtual: 'APROVACAO_FINANCEIRA' });

  it('financeiro, com motivo → REPROVADA', () => {
    expect(
      resolverTransicao(ent({ acao: 'REPROVAR_FINANCEIRO', usuario: U.dan, solicitacao: emAprovacaoFinanceira, motivo: 'Valor alto demais' })),
    ).toEqual({ novaEtapa: 'REPROVADA', motivoReprovacao: 'Valor alto demais' });
  });

  it('financeiro sem motivo → 422 MOTIVO_OBRIGATORIO', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'REPROVAR_FINANCEIRO', usuario: U.dan, solicitacao: emAprovacaoFinanceira })),
    ).toThrow(esperaAppError('MOTIVO_OBRIGATORIO', 422));
  });

  it('gestor tenta reprovar → 403', () => {
    expect(() =>
      resolverTransicao(ent({ acao: 'REPROVAR_FINANCEIRO', usuario: U.bob, solicitacao: emAprovacaoFinanceira, motivo: 'x' })),
    ).toThrow(esperaAppError('ACESSO_NEGADO', 403));
  });
});
