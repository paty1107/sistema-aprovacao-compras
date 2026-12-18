import { paraQueryApi, type EstadoLista } from '../filtros-lista';
import type { ClienteApi } from './cliente';
import type { DepartamentoResumo, PaginaSolicitacoes } from './tipos';

export function buscarSolicitacoes(cliente: ClienteApi, estado: EstadoLista): Promise<PaginaSolicitacoes> {
  return cliente.requisicao<PaginaSolicitacoes>(`/api/solicitacoes?${paraQueryApi(estado).toString()}`);
}

export function buscarDepartamentos(cliente: ClienteApi): Promise<DepartamentoResumo[]> {
  return cliente.requisicao<DepartamentoResumo[]>('/api/departamentos');
}
