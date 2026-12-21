import type { AnexoDetalhe, SolicitacaoDetalhe } from './tipos';

/**
 * Chamadas do NAVEGADOR aos route handlers do Next (mesma origem; o token fica no cookie httpOnly).
 * Nunca lança: devolve `{ ok: false, ... }` para a tela decidir a mensagem de cada caso (401, 403, 409, 422...).
 */
export type ResultadoChamada<T> =
  | { ok: true; dados: T }
  | { ok: false; status: number; mensagem: string; codigo?: string; detalhes?: { campo: string; mensagem: string }[] };

async function chamar<T>(url: string, init: RequestInit): Promise<ResultadoChamada<T>> {
  let resposta: Response;
  try {
    resposta = await fetch(url, { ...init, cache: 'no-store' });
  } catch {
    return { ok: false, status: 0, mensagem: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.', codigo: 'SEM_CONEXAO' };
  }
  // Sessão expirada no meio do caminho: o proxy redireciona para o login.
  if (resposta.status === 401 || resposta.redirected) return { ok: false, status: 401, mensagem: 'Sessão expirada. Entre novamente.', codigo: 'SESSAO_EXPIRADA' };
  if (resposta.ok) return { ok: true, dados: (resposta.status === 204 ? undefined : await resposta.json().catch(() => undefined)) as T };
  const corpo = (await resposta.json().catch(() => null)) as { mensagem?: string; codigo?: string; detalhes?: { campo: string; mensagem: string }[] } | null;
  return {
    ok: false,
    status: resposta.status,
    mensagem: corpo?.mensagem ?? 'Não foi possível concluir agora. Tente novamente.',
    codigo: corpo?.codigo,
    detalhes: corpo?.detalhes,
  };
}

export interface CorpoSolicitacao {
  titulo: string;
  justificativa: string;
  itens: { descricao: string; quantidade: number; valorUnitarioEstimado: string }[];
  /** Versão (atualizadoEm) lida; só na edição. */
  atualizadoEm?: string;
}

const json = (corpo: unknown): RequestInit => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });

export const criarRascunho = (corpo: CorpoSolicitacao) => chamar<SolicitacaoDetalhe>('/api/solicitacoes', { method: 'POST', ...json(corpo) });

export const salvarRascunho = (id: string, corpo: CorpoSolicitacao) =>
  chamar<SolicitacaoDetalhe>(`/api/solicitacoes/${id}`, { method: 'PUT', ...json(corpo) });

export const enviarParaAprovacao = (id: string) =>
  chamar<SolicitacaoDetalhe>(`/api/solicitacoes/${id}/transicao`, { method: 'POST', ...json({ acao: 'SUBMETER' }) });

export function enviarAnexo(id: string, arquivo: File) {
  const dados = new FormData();
  dados.append('arquivo', arquivo, arquivo.name);
  return chamar<AnexoDetalhe>(`/api/solicitacoes/${id}/anexos`, { method: 'POST', body: dados });
}

export const removerAnexo = (id: string, anexoId: string) => chamar<undefined>(`/api/solicitacoes/${id}/anexos/${anexoId}`, { method: 'DELETE' });

/** Corpo de uma cotação: valor em string decimal ("1500.50"); a versão é a das cotações lida pela tela. */
export interface CorpoCotacao {
  fornecedor: string;
  valorTotal: string;
  prazoEntregaDias: number;
  observacao?: string;
}

// As operações de cotação devolvem o DETALHE já atualizado (com a nova versão e as ações), para a tela trocar na hora.
const rotaCotacoes = (id: string) => `/api/solicitacoes/${id}/cotacoes`;

export const criarCotacao = (id: string, corpo: CorpoCotacao, versaoCotacoes: number) =>
  chamar<SolicitacaoDetalhe>(rotaCotacoes(id), { method: 'POST', ...json({ ...corpo, versaoCotacoes }) });

export const editarCotacao = (id: string, cotacaoId: string, corpo: CorpoCotacao, versaoCotacoes: number) =>
  chamar<SolicitacaoDetalhe>(`${rotaCotacoes(id)}/${cotacaoId}`, { method: 'PATCH', ...json({ ...corpo, versaoCotacoes }) });

export const removerCotacao = (id: string, cotacaoId: string, versaoCotacoes: number) =>
  chamar<SolicitacaoDetalhe>(`${rotaCotacoes(id)}/${cotacaoId}`, { method: 'DELETE', ...json({ versaoCotacoes }) });

export const selecionarCotacao = (id: string, cotacaoId: string, versaoCotacoes: number) =>
  chamar<SolicitacaoDetalhe>(`${rotaCotacoes(id)}/${cotacaoId}/selecionar`, { method: 'POST', ...json({ versaoCotacoes }) });
