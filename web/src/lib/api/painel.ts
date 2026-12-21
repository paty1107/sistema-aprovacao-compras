import type { PeriodoPainel } from '../painel';
import { paramsApiPainel } from '../painel';
import type { ClienteApi } from './cliente';
import type { PainelMetricas } from './tipos';

/** Métricas do painel: as agregações são calculadas no banco; a API aplica a visibilidade do perfil. */
export function buscarPainel(cliente: ClienteApi, periodo: PeriodoPainel): Promise<PainelMetricas> {
  return cliente.requisicao<PainelMetricas>(`/api/painel?${paramsApiPainel(periodo).toString()}`);
}
