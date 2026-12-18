import { ESTADO_PADRAO, paraQueryApi, type EstadoLista } from '../filtros-lista';
import type { ClienteApi } from './cliente';
import type { DepartamentoResumo, PaginaSolicitacoes, SolicitacaoDetalhe } from './tipos';

export function buscarSolicitacoes(cliente: ClienteApi, estado: EstadoLista): Promise<PaginaSolicitacoes> {
  return cliente.requisicao<PaginaSolicitacoes>(`/api/solicitacoes?${paraQueryApi(estado).toString()}`);
}

export function buscarDepartamentos(cliente: ClienteApi): Promise<DepartamentoResumo[]> {
  return cliente.requisicao<DepartamentoResumo[]>('/api/departamentos');
}

/** Quantas solicitações aguardam ação do usuário (a API aplica a regra do perfil e a visibilidade). */
export async function contarAguardandoAcao(cliente: ClienteApi): Promise<number> {
  const pagina = await buscarSolicitacoes(cliente, { ...ESTADO_PADRAO, acao: true, itens: 10 });
  return pagina.meta.total;
}

/** Detalhe com as ações permitidas ao usuário logado. 404 (inexistente ou não visível) vira ApiError(404). */
export function buscarSolicitacao(cliente: ClienteApi, id: string): Promise<SolicitacaoDetalhe> {
  return cliente.requisicao<SolicitacaoDetalhe>(`/api/solicitacoes/${encodeURIComponent(id)}`);
}
