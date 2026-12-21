// Etapas e rótulos vêm do pacote @flowdesk/contrato, compartilhado com a API (a mesma fonte usa o PDF e o Excel).
import { ETAPAS, ETAPAS_FINAIS, ROTULO_ETAPA, ehEtapa, type EtapaContrato } from '@flowdesk/contrato';

export type Etapa = EtapaContrato;
export { ETAPAS, ETAPAS_FINAIS, ROTULO_ETAPA, ehEtapa };

/** Mesma regra da API: prazo da etapa vencido. Etapas finais nunca contam como atrasadas. */
export function estaAtrasada(etapa: Etapa, prazo: string | Date | null, agora: Date = new Date()): boolean {
  if (!prazo || ETAPAS_FINAIS.includes(etapa)) return false;
  return new Date(prazo).getTime() < agora.getTime();
}
