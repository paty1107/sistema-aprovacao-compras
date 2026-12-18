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
  /** Soma dos itens (quantidade x valor unitário estimado). */
  valorEstimado: number;
  /** Valor da cotação selecionada; null enquanto não houver. */
  valorCotado: number | null;
}

export interface PaginaSolicitacoes {
  data: SolicitacaoListagem[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface DepartamentoResumo {
  id: string;
  nome: string;
}
