/**
 * CONTRATO entre a API e o front-end: as etapas e os rótulos exibidos ao usuário.
 *
 * Este é o ÚNICO lugar onde os nomes das etapas são escritos. A API (PDF, Excel) e o front (lista,
 * detalhe, filtros) importam este arquivo; o front o enxerga pelo alias `@contrato/*`.
 * Regra: sem dependências (nem Prisma, nem Express, nem React), para poder ser usado dos dois lados.
 */
export const ETAPAS = [
  'RASCUNHO',
  'APROVACAO_GESTOR',
  'COTACAO',
  'APROVACAO_FINANCEIRA',
  'CONCLUIDA',
  'REPROVADA',
  'CANCELADA',
] as const;

export type EtapaContrato = (typeof ETAPAS)[number];

export const ROTULO_ETAPA: Record<EtapaContrato, string> = {
  RASCUNHO: 'Rascunho',
  APROVACAO_GESTOR: 'Aprovação do gestor',
  COTACAO: 'Cotação',
  APROVACAO_FINANCEIRA: 'Aprovação financeira',
  CONCLUIDA: 'Concluída',
  REPROVADA: 'Reprovada',
  CANCELADA: 'Cancelada',
};

/** Etapas em que a solicitação não avança mais. */
export const ETAPAS_FINAIS: readonly EtapaContrato[] = ['CONCLUIDA', 'REPROVADA', 'CANCELADA'];

export function ehEtapa(valor: unknown): valor is EtapaContrato {
  return typeof valor === 'string' && (ETAPAS as readonly string[]).includes(valor);
}
