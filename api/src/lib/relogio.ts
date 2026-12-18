/** Fonte de "agora" injetável: permite fixar o tempo em testes e no seed. */
export type Relogio = () => Date;

export const relogioSistema: Relogio = () => new Date();

/** Relógio manual: o tempo só muda quando `definir` é chamado. */
export interface RelogioControlado {
  agora: Relogio;
  definir(instante: Date): void;
}

export function criarRelogioControlado(inicial: Date): RelogioControlado {
  let atual = inicial;
  return {
    agora: () => new Date(atual.getTime()),
    definir: (instante) => { atual = instante; },
  };
}
