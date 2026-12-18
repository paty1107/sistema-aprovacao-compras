export const ETAPAS = [
  'RASCUNHO',
  'APROVACAO_GESTOR',
  'COTACAO',
  'APROVACAO_FINANCEIRA',
  'CONCLUIDA',
  'REPROVADA',
  'CANCELADA',
] as const;
export type Etapa = (typeof ETAPAS)[number];

export const ROTULO_ETAPA: Record<Etapa, string> = {
  RASCUNHO: 'Rascunho',
  APROVACAO_GESTOR: 'Aprovação do gestor',
  COTACAO: 'Cotação',
  APROVACAO_FINANCEIRA: 'Aprovação financeira',
  CONCLUIDA: 'Concluída',
  REPROVADA: 'Reprovada',
  CANCELADA: 'Cancelada',
};

export const ETAPAS_FINAIS: readonly Etapa[] = ['CONCLUIDA', 'REPROVADA', 'CANCELADA'];

export function ehEtapa(valor: unknown): valor is Etapa {
  return typeof valor === 'string' && (ETAPAS as readonly string[]).includes(valor);
}

/** Mesma regra da API: prazo da etapa vencido. Etapas finais nunca contam como atrasadas. */
export function estaAtrasada(etapa: Etapa, prazo: string | Date | null, agora: Date = new Date()): boolean {
  if (!prazo || ETAPAS_FINAIS.includes(etapa)) return false;
  return new Date(prazo).getTime() < agora.getTime();
}
