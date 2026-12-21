import { z } from 'zod';
import { CENTAVOS_MAXIMO, centavosParaDecimal, decimalParaCentavos } from './dinheiro.js';

/**
 * Schemas de criação/edição de solicitação: a MESMA definição (regras e mensagens) valida o formulário no
 * navegador e a API. A API continua sendo a autoridade; o navegador só antecipa o aviso.
 */

export const LIMITES = {
  tituloMin: 3,
  tituloMax: 120,
  justificativaMin: 10,
  justificativaMax: 1000,
  descricaoItemMax: 200,
  quantidadeMax: 100_000,
  itensMax: 100,
} as const;

export const MENSAGENS = {
  tituloObrigatorio: 'Informe o título.',
  tituloCurto: `O título deve ter ao menos ${LIMITES.tituloMin} caracteres.`,
  tituloLongo: `O título deve ter no máximo ${LIMITES.tituloMax} caracteres.`,
  justificativaObrigatoria: 'Informe a justificativa.',
  justificativaCurta: `A justificativa deve ter ao menos ${LIMITES.justificativaMin} caracteres.`,
  justificativaLonga: `A justificativa deve ter no máximo ${LIMITES.justificativaMax} caracteres.`,
  descricaoObrigatoria: 'Informe a descrição do item.',
  descricaoLonga: `A descrição deve ter no máximo ${LIMITES.descricaoItemMax} caracteres.`,
  quantidadeInvalida: 'A quantidade deve ser um número inteiro.',
  quantidadeMinima: 'A quantidade deve ser pelo menos 1.',
  quantidadeMaxima: `A quantidade deve ser no máximo ${LIMITES.quantidadeMax.toLocaleString('pt-BR')}.`,
  valorObrigatorio: 'Informe o valor unitário.',
  valorInvalido: 'Formato de valor inválido. Use até 2 casas decimais (ex.: R$ 1.234,56).',
  valorMinimo: 'O valor deve ser maior que zero.',
  valorMaximo: 'O valor unitário é alto demais.',
  semItens: 'Informe ao menos um item.',
  itensDemais: `Informe no máximo ${LIMITES.itensMax} itens.`,
} as const;

/** Texto: apara as pontas ANTES de contar (só espaços não vale como preenchido). */
const texto = (obrigatoria: string, curta: string, min: number, longa: string, max: number) =>
  (min > 1 ? z.string({ error: obrigatoria }).trim().min(1, obrigatoria).min(min, curta) : z.string({ error: obrigatoria }).trim().min(1, obrigatoria)).max(max, longa);

export const tituloSchema = texto(MENSAGENS.tituloObrigatorio, MENSAGENS.tituloCurto, LIMITES.tituloMin, MENSAGENS.tituloLongo, LIMITES.tituloMax);
export const justificativaSchema = texto(
  MENSAGENS.justificativaObrigatoria,
  MENSAGENS.justificativaCurta,
  LIMITES.justificativaMin,
  MENSAGENS.justificativaLonga,
  LIMITES.justificativaMax,
);

/**
 * Valor em dinheiro: string decimal ("1234.56") ou número vindo de clientes antigos. Sai SEMPRE como string
 * canônica com 2 casas ("1234.50"), sem passar por float no caminho. Vazio, zero e formato ruim têm mensagens próprias.
 */
export function valorMonetarioSchema(obrigatorio: string) {
  return z
    .union([z.string(), z.number()], { error: (i) => (i.input === undefined || i.input === null ? obrigatorio : MENSAGENS.valorInvalido) })
    .transform((v, ctx) => {
      if (typeof v === 'string' && v.trim() === '') {
        ctx.addIssue({ code: 'custom', message: obrigatorio });
        return z.NEVER;
      }
      const centavos = decimalParaCentavos(v);
      if (centavos === null) {
        ctx.addIssue({ code: 'custom', message: MENSAGENS.valorInvalido });
        return z.NEVER;
      }
      if (centavos <= 0n) {
        ctx.addIssue({ code: 'custom', message: MENSAGENS.valorMinimo });
        return z.NEVER;
      }
      if (centavos > CENTAVOS_MAXIMO) {
        ctx.addIssue({ code: 'custom', message: MENSAGENS.valorMaximo });
        return z.NEVER;
      }
      return centavosParaDecimal(centavos);
    });
}

export const valorUnitarioSchema = valorMonetarioSchema(MENSAGENS.valorObrigatorio);

export const itemSchema = z.object({
  descricao: texto(MENSAGENS.descricaoObrigatoria, MENSAGENS.descricaoObrigatoria, 1, MENSAGENS.descricaoLonga, LIMITES.descricaoItemMax),
  quantidade: z
    .number({ error: MENSAGENS.quantidadeInvalida })
    .int(MENSAGENS.quantidadeInvalida)
    .min(1, MENSAGENS.quantidadeMinima)
    .max(LIMITES.quantidadeMax, MENSAGENS.quantidadeMaxima),
  valorUnitarioEstimado: valorUnitarioSchema,
});

/** Salvar rascunho: título e justificativa válidos; os itens, se houver, precisam estar corretos. */
export const rascunhoSchema = z.object({
  titulo: tituloSchema,
  justificativa: justificativaSchema,
  itens: z.array(itemSchema).max(LIMITES.itensMax, MENSAGENS.itensDemais),
});

/** Enviar para aprovação: o mesmo, mais pelo menos 1 item. */
export const envioSchema = rascunhoSchema.extend({
  itens: z.array(itemSchema).min(1, MENSAGENS.semItens).max(LIMITES.itensMax, MENSAGENS.itensDemais),
});

/** Edição: o rascunho mais a "versão" lida (atualizadoEm) para detectar alteração por outra pessoa/aba. */
export const edicaoSchema = rascunhoSchema.extend({
  atualizadoEm: z.iso.datetime({ error: 'Versão inválida.' }).optional(),
});

export type ItemEntrada = z.input<typeof itemSchema>;
export type ItemValidado = z.output<typeof itemSchema>;
export type RascunhoValidado = z.output<typeof rascunhoSchema>;
export type EdicaoValidada = z.output<typeof edicaoSchema>;

/**
 * Textos das PRÉ-CONDIÇÕES de ações da solicitação. Um texto só serve às duas pontas: é a mensagem do 422 quando a
 * ação é forçada e o `motivo` de `acoesIndisponiveis` que a tela mostra sob o botão desabilitado.
 */
export const MENSAGENS_PRECONDICAO = {
  semItens: 'Adicione ao menos um item para enviar.',
  semCotacaoSelecionada: 'Selecione uma cotação para continuar.',
} as const;
