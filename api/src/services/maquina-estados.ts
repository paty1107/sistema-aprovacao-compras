import type { Etapa, Perfil } from '../generated/prisma/enums.js';
import { AppError } from '../errors/app-error.js';

export type AcaoTransicao =
  | 'SUBMETER'
  | 'CANCELAR'
  | 'DEVOLVER'
  | 'APROVAR_GESTOR'
  | 'REPROVAR_GESTOR'
  | 'AVANCAR_COTACAO'
  | 'APROVAR_FINANCEIRO'
  | 'REPROVAR_FINANCEIRO';

export interface DadosSolicitacaoParaTransicao {
  etapaAtual: Etapa;
  solicitanteId: string;
  gestorDepartamentoId: string | null;
  totalItens: number;
  cotacaoSelecionadaValor: number | null;
}

export interface EntradaTransicao {
  solicitacao: DadosSolicitacaoParaTransicao;
  acao: AcaoTransicao;
  usuario: { id: string; perfil: Perfil };
  motivo?: string;
  comentario?: string;
  limiteDispensa: number;
}

export interface SaidaTransicao {
  novaEtapa: Etapa;
  motivoReprovacao?: string;
  comentario?: string;
}

const ETAPAS_TERMINAIS: Etapa[] = ['CONCLUIDA', 'REPROVADA', 'CANCELADA'];

function proibido(): AppError {
  return new AppError(403, 'Acesso não autorizado', 'ACESSO_NEGADO');
}

export function resolverTransicao(entrada: EntradaTransicao): SaidaTransicao {
  const { solicitacao, acao, usuario, motivo, comentario, limiteDispensa } = entrada;
  const { etapaAtual } = solicitacao;

  if (ETAPAS_TERMINAIS.includes(etapaAtual)) {
    throw new AppError(409, `Nenhuma transição permitida a partir de ${etapaAtual}`, 'TRANSICAO_INVALIDA');
  }

  const invalida = (para: string) =>
    new AppError(409, `Transição inválida: ${etapaAtual} → ${para}`, 'TRANSICAO_INVALIDA');

  switch (acao) {
    case 'SUBMETER': {
      if (etapaAtual !== 'RASCUNHO') throw invalida('APROVACAO_GESTOR');
      if (usuario.perfil !== 'SOLICITANTE' || usuario.id !== solicitacao.solicitanteId) throw proibido();
      if (solicitacao.totalItens === 0)
        throw new AppError(422, 'A solicitação deve ter ao menos um item', 'SEM_ITENS');
      return { novaEtapa: 'APROVACAO_GESTOR' };
    }

    case 'CANCELAR': {
      const isAdmin = usuario.perfil === 'ADMIN';
      const isDono = usuario.id === solicitacao.solicitanteId;
      const etapasPermitidaDono: Etapa[] = ['RASCUNHO', 'APROVACAO_GESTOR'];
      if (!isAdmin && !(isDono && etapasPermitidaDono.includes(etapaAtual))) throw proibido();
      return { novaEtapa: 'CANCELADA', comentario };
    }

    case 'DEVOLVER': {
      if (etapaAtual !== 'APROVACAO_GESTOR') throw invalida('RASCUNHO');
      if (usuario.perfil !== 'GESTOR' || usuario.id !== solicitacao.gestorDepartamentoId) throw proibido();
      if (usuario.id === solicitacao.solicitanteId) throw proibido();
      if (!comentario?.trim())
        throw new AppError(422, 'Comentário obrigatório ao devolver para ajuste', 'COMENTARIO_OBRIGATORIO');
      return { novaEtapa: 'RASCUNHO', comentario };
    }

    case 'APROVAR_GESTOR': {
      if (etapaAtual !== 'APROVACAO_GESTOR') throw invalida('COTACAO');
      if (usuario.perfil !== 'GESTOR' || usuario.id !== solicitacao.gestorDepartamentoId) throw proibido();
      if (usuario.id === solicitacao.solicitanteId) throw proibido();
      return { novaEtapa: 'COTACAO' };
    }

    case 'REPROVAR_GESTOR': {
      if (etapaAtual !== 'APROVACAO_GESTOR') throw invalida('REPROVADA');
      if (usuario.perfil !== 'GESTOR' || usuario.id !== solicitacao.gestorDepartamentoId) throw proibido();
      if (usuario.id === solicitacao.solicitanteId) throw proibido();
      if (!motivo?.trim()) throw new AppError(422, 'Motivo obrigatório ao reprovar', 'MOTIVO_OBRIGATORIO');
      return { novaEtapa: 'REPROVADA', motivoReprovacao: motivo };
    }

    case 'AVANCAR_COTACAO': {
      if (etapaAtual !== 'COTACAO') throw invalida('APROVACAO_FINANCEIRA');
      if (usuario.perfil !== 'COMPRAS') throw proibido();
      if (solicitacao.cotacaoSelecionadaValor === null)
        throw new AppError(422, 'Nenhuma cotação selecionada', 'SEM_COTACAO_SELECIONADA');
      const novaEtapa: Etapa =
        solicitacao.cotacaoSelecionadaValor <= limiteDispensa ? 'CONCLUIDA' : 'APROVACAO_FINANCEIRA';
      return { novaEtapa };
    }

    case 'APROVAR_FINANCEIRO': {
      if (etapaAtual !== 'APROVACAO_FINANCEIRA') throw invalida('CONCLUIDA');
      if (usuario.perfil !== 'FINANCEIRO') throw proibido();
      if (usuario.id === solicitacao.solicitanteId) throw proibido();
      return { novaEtapa: 'CONCLUIDA' };
    }

    case 'REPROVAR_FINANCEIRO': {
      if (etapaAtual !== 'APROVACAO_FINANCEIRA') throw invalida('REPROVADA');
      if (usuario.perfil !== 'FINANCEIRO') throw proibido();
      if (usuario.id === solicitacao.solicitanteId) throw proibido();
      if (!motivo?.trim()) throw new AppError(422, 'Motivo obrigatório ao reprovar', 'MOTIVO_OBRIGATORIO');
      return { novaEtapa: 'REPROVADA', motivoReprovacao: motivo };
    }

    default: {
      const _: never = acao;
      void _;
      throw new AppError(422, 'Ação desconhecida', 'ACAO_INVALIDA');
    }
  }
}

/** Ordem estável em que as ações aparecem para o front. */
const ORDEM_ACOES: AcaoTransicao[] = [
  'SUBMETER', 'APROVAR_GESTOR', 'DEVOLVER', 'REPROVAR_GESTOR',
  'AVANCAR_COTACAO', 'APROVAR_FINANCEIRO', 'REPROVAR_FINANCEIRO', 'CANCELAR',
];

export type AcaoPermitida = AcaoTransicao | 'EDITAR';

export interface AcoesDoUsuario {
  /** Ações que o usuário pode executar agora (e só elas). Inclui 'EDITAR' (dono, em rascunho). */
  acoesPermitidas: AcaoPermitida[];
  /** Para onde cada ação transicional leva (ex.: AVANCAR_COTACAO → CONCLUIDA ou APROVACAO_FINANCEIRA). */
  destinoDasAcoes: Partial<Record<AcaoTransicao, Etapa>>;
}

/**
 * Ações permitidas ao usuário, calculadas pela MESMA função que executa as transições (`resolverTransicao`):
 * uma ação é permitida se a transição não seria recusada por perfil, etapa ou pré-condição.
 * Motivo e comentário entram como preenchidos, pois são só validação de entrada (o diálogo do front os exige).
 * Assim não existe uma segunda cópia das regras para ficar desatualizada.
 */
export function calcularAcoesPermitidas(
  entrada: Omit<EntradaTransicao, 'acao' | 'motivo' | 'comentario'>,
): AcoesDoUsuario {
  const acoesPermitidas: AcaoPermitida[] = [];
  const destinoDasAcoes: Partial<Record<AcaoTransicao, Etapa>> = {};

  for (const acao of ORDEM_ACOES) {
    try {
      const saida = resolverTransicao({ ...entrada, acao, motivo: 'validação', comentario: 'validação' });
      acoesPermitidas.push(acao);
      destinoDasAcoes[acao] = saida.novaEtapa;
    } catch (erro) {
      if (!(erro instanceof AppError)) throw erro; // só recusas de negócio significam "não permitido"
    }
  }

  // Editar não é uma transição: só o dono, e só enquanto é rascunho (mesma regra de adicionar/remover itens).
  const { solicitacao, usuario } = entrada;
  if (solicitacao.etapaAtual === 'RASCUNHO' && usuario.id === solicitacao.solicitanteId) acoesPermitidas.unshift('EDITAR');

  return { acoesPermitidas, destinoDasAcoes };
}
