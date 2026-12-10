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
