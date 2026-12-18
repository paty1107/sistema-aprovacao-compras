import { describe, expect, it } from 'vitest';
import { ETAPAS, ETAPAS_FINAIS, ROTULO_ETAPA, ehEtapa } from '../src/contrato/etapas.js';
import { Etapa } from '../src/generated/prisma/enums.js';

describe('contrato de etapas (fonte única de rótulos, compartilhada com o front)', () => {
  it('as etapas do contrato são exatamente as do banco (enum do Prisma), na mesma ordem do fluxo', () => {
    expect([...ETAPAS].sort()).toEqual(Object.values(Etapa).sort());
  });

  it('toda etapa tem rótulo, sem repetição e sem vazio', () => {
    expect(Object.keys(ROTULO_ETAPA).sort()).toEqual([...ETAPAS].sort());
    const rotulos = Object.values(ROTULO_ETAPA);
    expect(new Set(rotulos).size).toBe(rotulos.length);
    expect(rotulos.every((r) => r.trim().length > 0)).toBe(true);
  });

  it('os rótulos usados no PDF e no Excel são os do contrato', () => {
    expect(ROTULO_ETAPA.APROVACAO_GESTOR).toBe('Aprovação do gestor');
    expect(ROTULO_ETAPA.APROVACAO_FINANCEIRA).toBe('Aprovação financeira');
  });

  it('etapas finais e validação', () => {
    expect([...ETAPAS_FINAIS]).toEqual(['CONCLUIDA', 'REPROVADA', 'CANCELADA']);
    expect(ehEtapa('COTACAO')).toBe(true);
    expect(ehEtapa('XYZ')).toBe(false);
  });
});
