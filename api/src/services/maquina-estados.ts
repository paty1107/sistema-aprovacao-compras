import type { Etapa, Perfil } from '../generated/prisma/enums.js';
import { MENSAGENS_PRECONDICAO } from '@flowdesk/contrato';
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
  /** Fornecedor da cotação selecionada (vai para o comentário de auditoria ao avançar a cotação). */
  cotacaoSelecionadaFornecedor?: string | null;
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

/**
 * Pré-condição não atendida: a pessoa TEM direito à ação (perfil e etapa certos), mas falta algo para executá-la.
 * Além da mensagem de erro (422), carrega o `motivo` em linguagem de tela, que a API informa em `acoesIndisponiveis`
 * para o front mostrar o botão desabilitado com a explicação, em vez de escondê-lo.
 */
export class PreCondicaoNaoAtendida extends AppError {
  /** Mesmo texto da mensagem do 422: a tela e a resposta de erro nunca divergem. */
  get motivo(): string {
    return this.message;
  }

  constructor(mensagem: string, codigo: string) {
    super(422, mensagem, codigo);
    this.name = 'PreCondicaoNaoAtendida';
  }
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
        throw new PreCondicaoNaoAtendida(MENSAGENS_PRECONDICAO.semItens, 'SEM_ITENS');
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
        throw new PreCondicaoNaoAtendida(MENSAGENS_PRECONDICAO.semCotacaoSelecionada, 'SEM_COTACAO_SELECIONADA');
      const dispensa = solicitacao.cotacaoSelecionadaValor <= limiteDispensa;
      const novaEtapa: Etapa = dispensa ? 'CONCLUIDA' : 'APROVACAO_FINANCEIRA';
      // Auditoria automática: o histórico registra qual cotação venceu e por que a solicitação foi para onde foi.
      return {
        novaEtapa,
        comentario: comentarioDoAvanco(dispensa, solicitacao.cotacaoSelecionadaFornecedor, solicitacao.cotacaoSelecionadaValor, limiteDispensa),
      };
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
const moeda = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v).replace(/\u00a0/g, ' ');

/**
 * Texto gravado no histórico ao avançar a cotação. Valor igual ao limite dispensa (a regra é "até o limite, inclusive").
 * Ex.: "Concluída por dispensa: cotação de Fornecedor C, R$ 4.800,00 (limite R$ 5.000,00)".
 */
export function comentarioDoAvanco(dispensa: boolean, fornecedor: string | null | undefined, valor: number, limite: number): string {
  const cotacao = `cotação de ${fornecedor?.trim() || 'fornecedor não informado'}, ${moeda(valor)}`;
  return dispensa
    ? `Concluída por dispensa: ${cotacao} (limite ${moeda(limite)})`
    : `Encaminhada ao financeiro: ${cotacao} (acima do limite de ${moeda(limite)})`;
}

const ORDEM_ACOES: AcaoTransicao[] = [
  'SUBMETER', 'APROVAR_GESTOR', 'DEVOLVER', 'REPROVAR_GESTOR',
  'AVANCAR_COTACAO', 'APROVAR_FINANCEIRO', 'REPROVAR_FINANCEIRO', 'CANCELAR',
];

/** Ações da tela que não são transições de etapa: editar o rascunho e gerenciar cotações. */
export type AcaoPermitida = AcaoTransicao | 'EDITAR' | 'GERENCIAR_COTACOES';

export interface AcaoIndisponivel {
  acao: AcaoTransicao;
  /** Por que não dá para executar agora, em linguagem de tela (ex.: "Selecione uma cotação para continuar."). */
  motivo: string;
}

export interface AcoesDoUsuario {
  /** Ações que o usuário pode executar agora (e só elas). Inclui 'EDITAR' (dono, em rascunho) e 'GERENCIAR_COTACOES' (COMPRAS, em cotação). */
  acoesPermitidas: AcaoPermitida[];
  /** Para onde cada ação transicional leva (ex.: AVANCAR_COTACAO → CONCLUIDA ou APROVACAO_FINANCEIRA). */
  destinoDasAcoes: Partial<Record<AcaoTransicao, Etapa>>;
  /** Ações a que o usuário tem direito, mas que falham por pré-condição (ex.: avançar sem cotação selecionada). */
  acoesIndisponiveis: AcaoIndisponivel[];
}

/**
 * Ações do usuário, calculadas pela MESMA função que executa as transições (`resolverTransicao`), em três grupos:
 *  - permitida: a transição seria aceita;
 *  - indisponível: o usuário tem direito, mas falta uma pré-condição (`PreCondicaoNaoAtendida`) — vem com o motivo;
 *  - nenhuma das duas: perfil, etapa ou regra de negócio não permitem (o botão nem aparece).
 * Motivo e comentário entram como preenchidos, pois são só validação de entrada (o diálogo do front os exige).
 * Assim não existe uma segunda cópia das regras para ficar desatualizada.
 */
export function calcularAcoesPermitidas(
  entrada: Omit<EntradaTransicao, 'acao' | 'motivo' | 'comentario'>,
): AcoesDoUsuario {
  const acoesPermitidas: AcaoPermitida[] = [];
  const destinoDasAcoes: Partial<Record<AcaoTransicao, Etapa>> = {};
  const acoesIndisponiveis: AcaoIndisponivel[] = [];

  for (const acao of ORDEM_ACOES) {
    try {
      const saida = resolverTransicao({ ...entrada, acao, motivo: 'validação', comentario: 'validação' });
      acoesPermitidas.push(acao);
      destinoDasAcoes[acao] = saida.novaEtapa;
    } catch (erro) {
      if (erro instanceof PreCondicaoNaoAtendida) acoesIndisponiveis.push({ acao, motivo: erro.motivo });
      else if (!(erro instanceof AppError)) throw erro; // só recusas de negócio significam "não permitido"
    }
  }

  const { solicitacao, usuario } = entrada;
  // Editar não é uma transição: só o dono, e só enquanto é rascunho (mesma regra de adicionar/remover itens).
  if (solicitacao.etapaAtual === 'RASCUNHO' && usuario.id === solicitacao.solicitanteId) acoesPermitidas.unshift('EDITAR');
  // Cotações: só COMPRAS, só na etapa COTACAO (mesma regra do CotacaoService).
  if (solicitacao.etapaAtual === 'COTACAO' && usuario.perfil === 'COMPRAS') acoesPermitidas.unshift('GERENCIAR_COTACOES');

  return { acoesPermitidas, destinoDasAcoes, acoesIndisponiveis };
}
