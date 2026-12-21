import type { Etapa } from '../etapas';
import type { Perfil } from '../perfis';

export interface UsuarioLogado {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
}

export interface RespostaLogin {
  token: string;
  usuario: UsuarioLogado;
}

/** Formato de erro da API: { erro: { codigo, mensagem, detalhes? } } */
export interface CorpoErroApi {
  erro?: { codigo?: string; mensagem?: string; detalhes?: unknown };
}

export interface SolicitacaoListagem {
  id: string;
  numero: number;
  titulo: string;
  etapaAtual: Etapa;
  criadoEm: string;
  prazoEtapaAtual: string | null;
  solicitante: { id: string; nome: string };
  departamento: { id: string; nome: string };
  /** Voltou ao rascunho por devolução do gestor. */
  devolvida: boolean;
  /** Soma dos itens (quantidade x valor unitário estimado). */
  valorEstimado: number;
  /** Valor da cotação selecionada; null enquanto não houver. */
  valorCotado: number | null;
  /** Contagem de itens e cotações registradas. */
  _count: { itens: number; cotacoes: number };
}

export interface PaginaSolicitacoes {
  data: SolicitacaoListagem[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface DepartamentoResumo {
  id: string;
  nome: string;
}

/** Ações que o BACK-END autoriza para o usuário logado em cada solicitação (o front só mostra estas). */
export type AcaoPermitida =
  | 'EDITAR'
  | 'GERENCIAR_COTACOES'
  | 'SUBMETER'
  | 'APROVAR_GESTOR'
  | 'DEVOLVER'
  | 'REPROVAR_GESTOR'
  | 'AVANCAR_COTACAO'
  | 'APROVAR_FINANCEIRO'
  | 'REPROVAR_FINANCEIRO'
  | 'CANCELAR';

export type AcaoTransicao = Exclude<AcaoPermitida, 'EDITAR' | 'GERENCIAR_COTACOES'>;

/** Ação a que o usuário tem direito, mas que falha por uma pré-condição; `motivo` é o texto para a tela. */
export interface AcaoIndisponivel {
  acao: AcaoTransicao;
  motivo: string;
}

export interface ItemDetalhe {
  id: string;
  descricao: string;
  quantidade: number;
  /** Decimal serializado como texto pela API (ex.: "6200"). */
  valorUnitarioEstimado: string;
}

export interface CotacaoDetalhe {
  id: string;
  fornecedor: string;
  valorTotal: string;
  prazoEntregaDias: number;
  observacao: string | null;
  selecionada: boolean;
  criadoEm: string;
}

export interface AnexoDetalhe {
  id: string;
  nomeOriginal: string;
  mimeType: string;
  tamanhoBytes: number;
  criadoEm: string;
}

export interface PassoHistorico {
  id: string;
  etapaOrigem: Etapa | null;
  etapaDestino: Etapa;
  comentario: string | null;
  criadoEm: string;
  usuario: { id: string; nome: string };
}

export interface SolicitacaoDetalhe {
  id: string;
  numero: number;
  titulo: string;
  justificativa: string;
  etapaAtual: Etapa;
  prazoEtapaAtual: string | null;
  motivoReprovacao: string | null;
  criadoEm: string;
  atualizadoEm: string;
  solicitante: { id: string; nome: string; email: string; perfil: Perfil };
  departamento: { id: string; nome: string };
  itens: ItemDetalhe[];
  cotacoes: CotacaoDetalhe[];
  anexos: AnexoDetalhe[];
  historico: PassoHistorico[];
  /** Voltou ao rascunho por devolução do gestor. */
  devolvida: boolean;
  acoesPermitidas: AcaoPermitida[];
  /** Para onde cada ação leva (ex.: AVANCAR_COTACAO → CONCLUIDA ou APROVACAO_FINANCEIRA). */
  destinoDasAcoes: Partial<Record<AcaoTransicao, Etapa>>;
  /** Ações que o usuário poderia fazer, mas falta uma pré-condição (a tela mostra o botão desabilitado com o motivo). */
  acoesIndisponiveis: AcaoIndisponivel[];
  /** Sobe a cada alteração das cotações; o front devolve a que leu (se mudou, a API responde 409). */
  versaoCotacoes: number;
  /** Limite (R$) até o qual a cotação selecionada dispensa a aprovação do financeiro. */
  limiteDispensa: number;
}

/** Resposta de GET /api/painel (mesma visibilidade por perfil da lista). */
export interface PainelMetricas {
  totalPorEtapa: { etapa: string; total: number }[];
  atrasadasPorEtapa: { etapa: string; total: number }[];
  /** Primeira submissão → conclusão, em horas; null se nenhuma foi concluída no período. */
  tempoMedioAprovacaoHoras: number | null;
  topDepartamentos: { id: string; nome: string; total: number }[];
  /** Valor das cotações selecionadas das solicitações concluídas criadas no período. */
  valorAprovadoPeriodo: number;
  /** Sempre 6 itens ("AAAA-MM", mês de conclusão em Brasília), independentes do período. */
  valorAprovadoUltimosMeses: { mes: string; total: number }[];
}
