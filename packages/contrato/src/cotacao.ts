import { z } from 'zod';
import { decimalParaCentavos } from './dinheiro.js';
import { valorMonetarioSchema } from './solicitacao.js';

/** Schemas e regras de COTAÇÃO, compartilhados entre a API e o formulário (mesmas regras, mesmas mensagens). */

export const LIMITES_COTACAO = { fornecedorMax: 120, prazoMaxDias: 3650, observacaoMax: 500 } as const;

export const MENSAGENS_COTACAO = {
  fornecedorObrigatorio: 'Informe o fornecedor.',
  fornecedorLongo: `O fornecedor deve ter no máximo ${LIMITES_COTACAO.fornecedorMax} caracteres.`,
  valorObrigatorio: 'Informe o valor total.',
  prazoObrigatorio: 'Informe o prazo de entrega em dias.',
  prazoInvalido: 'O prazo deve ser um número inteiro de dias.',
  prazoMinimo: 'O prazo deve ser de pelo menos 1 dia.',
  prazoMaximo: `O prazo deve ser de no máximo ${LIMITES_COTACAO.prazoMaxDias.toLocaleString('pt-BR')} dias.`,
  observacaoLonga: `A observação deve ter no máximo ${LIMITES_COTACAO.observacaoMax} caracteres.`,
  nadaParaAtualizar: 'Informe ao menos um campo para atualizar.',
  versaoInvalida: 'Versão das cotações inválida.',
} as const;

const fornecedor = z
  .string({ error: MENSAGENS_COTACAO.fornecedorObrigatorio })
  .trim()
  .min(1, MENSAGENS_COTACAO.fornecedorObrigatorio)
  .max(LIMITES_COTACAO.fornecedorMax, MENSAGENS_COTACAO.fornecedorLongo);

const prazo = z
  .number({ error: (i) => (i.input === undefined || i.input === null ? MENSAGENS_COTACAO.prazoObrigatorio : MENSAGENS_COTACAO.prazoInvalido) })
  .int(MENSAGENS_COTACAO.prazoInvalido)
  .min(1, MENSAGENS_COTACAO.prazoMinimo)
  .max(LIMITES_COTACAO.prazoMaxDias, MENSAGENS_COTACAO.prazoMaximo);

/** Observação opcional: vazia vira "ausente". */
const observacao = z
  .string()
  .trim()
  .max(LIMITES_COTACAO.observacaoMax, MENSAGENS_COTACAO.observacaoLonga)
  .transform((v) => (v === '' ? undefined : v))
  .optional();

export const cotacaoSchema = z.object({
  fornecedor,
  valorTotal: valorMonetarioSchema(MENSAGENS_COTACAO.valorObrigatorio),
  prazoEntregaDias: prazo,
  observacao,
});

/** Edição parcial (PATCH): só os campos enviados mudam; pelo menos um. */
export const atualizarCotacaoSchema = cotacaoSchema
  .partial()
  .refine((d) => Object.values(d).some((v) => v !== undefined), { message: MENSAGENS_COTACAO.nadaParaAtualizar });

/**
 * Versão das cotações da solicitação (contador que sobe a cada alteração). O cliente devolve a que leu;
 * se mudou, outra pessoa mexeu nas cotações no meio tempo e a API responde 409.
 */
export const versaoCotacoesSchema = z.int({ error: MENSAGENS_COTACAO.versaoInvalida }).min(0, MENSAGENS_COTACAO.versaoInvalida);

export const corpoCotacaoSchema = cotacaoSchema.extend({ versaoCotacoes: versaoCotacoesSchema.optional() });
export const corpoAtualizarCotacaoSchema = cotacaoSchema
  .partial()
  .extend({ versaoCotacoes: versaoCotacoesSchema.optional() })
  .refine((d) => Object.entries(d).some(([k, v]) => k !== 'versaoCotacoes' && v !== undefined), { message: MENSAGENS_COTACAO.nadaParaAtualizar });
export const corpoVersaoSchema = z.object({ versaoCotacoes: versaoCotacoesSchema.optional() });

export type CotacaoValidada = z.output<typeof cotacaoSchema>;

// --- comparativo ---------------------------------------------------------------------------------------------

export interface CotacaoParaComparar {
  id: string;
  valorTotal: string | number;
  prazoEntregaDias: number;
}

export interface ComparativoCotacao {
  id: string;
  /** Tem o menor valor entre as cotações (empates: todas as empatadas). */
  menorValor: boolean;
  /** Tem o menor prazo de entrega (empates: todas as empatadas). */
  menorPrazo: boolean;
  /** valor da cotação − valor estimado, em centavos (negativo = abaixo do estimado). null se o valor é ilegível. */
  diferencaCentavos: bigint | null;
  /** diferença em % do valor estimado; null quando não há estimado (zero) ou valor ilegível. */
  diferencaPercentual: number | null;
}

/**
 * Compara as cotações entre si (menor valor, menor prazo) e com o valor estimado da solicitação.
 * Contas em centavos (BigInt); só o percentual, que é para exibição, usa número.
 */
export function compararCotacoes(cotacoes: CotacaoParaComparar[], estimadoCentavos: bigint): ComparativoCotacao[] {
  const valores = cotacoes.map((c) => decimalParaCentavos(c.valorTotal));
  const validos = valores.filter((v): v is bigint => v !== null);
  const menorV = validos.length ? validos.reduce((a, b) => (b < a ? b : a)) : null;
  const menorP = cotacoes.length ? Math.min(...cotacoes.map((c) => c.prazoEntregaDias)) : null;
  return cotacoes.map((c, i) => {
    const v = valores[i] ?? null;
    const diff = v === null ? null : v - estimadoCentavos;
    return {
      id: c.id,
      menorValor: v !== null && v === menorV,
      menorPrazo: c.prazoEntregaDias === menorP,
      diferencaCentavos: diff,
      diferencaPercentual: diff === null || estimadoCentavos === 0n ? null : (Number(diff) / Number(estimadoCentavos)) * 100,
    };
  });
}

/** Valor estimado da solicitação: soma de quantidade × valor unitário dos itens, em centavos. */
export function estimadoDosItens(itens: { quantidade: number; valorUnitarioEstimado: string | number }[]): bigint {
  return itens.reduce((acc, i) => {
    const unit = decimalParaCentavos(i.valorUnitarioEstimado);
    return unit === null ? acc : acc + unit * BigInt(i.quantidade);
  }, 0n);
}

