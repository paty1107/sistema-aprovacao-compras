import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { relogioSistema, type Relogio } from '../lib/relogio.js';

/** Valor em dinheiro como string decimal ("1234.56"): vai direto ao Decimal do banco, sem float. */
export type ValorDecimal = string | number;

export interface CriarCotacaoInput {
  solicitacaoId: string;
  fornecedor: string;
  valorTotal: ValorDecimal;
  prazoEntregaDias: number;
  observacao?: string;
  criadoPorId: string;
  /** Versão das cotações lida pelo cliente (opcional na criação: acrescentar não conflita com nada). */
  versaoEsperada?: number;
}

export interface AtualizarCotacaoInput {
  fornecedor?: string;
  valorTotal?: ValorDecimal;
  prazoEntregaDias?: number;
  observacao?: string;
}

/**
 * As cotações mudaram desde a versão que o cliente leu, ou a solicitação saiu da etapa COTACAO.
 * Lançado DENTRO da transação (desfaz tudo) e traduzido em 409 pelo service.
 */
export class CotacoesAlteradas extends Error {}

const INCLUDE_AUTOR = { criadoPor: { select: { id: true, nome: true } } } as const;

export interface CotacaoRepository {
  listar(solicitacaoId: string): Promise<unknown[]>;
  criar(input: CriarCotacaoInput): Promise<unknown>;
  buscarPorId(id: string): Promise<{ id: string; solicitacaoId: string; selecionada: boolean } | null>;
  atualizar(solicitacaoId: string, cotacaoId: string, dados: AtualizarCotacaoInput, versaoEsperada?: number): Promise<unknown>;
  /** Remove a cotação. Devolve false se ela não existe mais nesta solicitação. */
  remover(solicitacaoId: string, cotacaoId: string, versaoEsperada?: number): Promise<boolean>;
  /** Seleciona a vencedora e desmarca as demais NA MESMA transação (nunca há duas, nem zero no meio). */
  selecionar(solicitacaoId: string, cotacaoId: string, versaoEsperada?: number): Promise<unknown>;
}

/**
 * Porta de entrada de TODA alteração de cotação. Sobe a versão da solicitação, mas só se ela ainda está em
 * COTACAO e (quando o cliente informou) na versão que ele leu. Duas consequências:
 *  - conflito: quem leu uma versão velha recebe 409 em vez de sobrescrever o trabalho do outro;
 *  - serialização: o UPDATE trava a linha da solicitação até o fim da transação, então duas alterações
 *    simultâneas (inclusive duas seleções) acontecem uma depois da outra, nunca misturadas.
 */
async function reservarVersao(tx: Prisma.TransactionClient, solicitacaoId: string, versaoEsperada?: number): Promise<void> {
  const { count } = await tx.solicitacao.updateMany({
    where: { id: solicitacaoId, etapaAtual: 'COTACAO', ...(versaoEsperada !== undefined ? { versaoCotacoes: versaoEsperada } : {}) },
    data: { versaoCotacoes: { increment: 1 } },
  });
  if (count === 0) throw new CotacoesAlteradas();
}

export function criarCotacaoRepository(prisma: PrismaClient, relogio: Relogio = relogioSistema): CotacaoRepository {
  return {
    listar(solicitacaoId) {
      return prisma.cotacao.findMany({ where: { solicitacaoId }, include: INCLUDE_AUTOR, orderBy: { criadoEm: 'asc' } });
    },

    criar({ solicitacaoId, fornecedor, valorTotal, prazoEntregaDias, observacao, criadoPorId, versaoEsperada }) {
      return prisma.$transaction(async (tx) => {
        await reservarVersao(tx, solicitacaoId, versaoEsperada);
        return tx.cotacao.create({
          data: { solicitacaoId, fornecedor, valorTotal, prazoEntregaDias, observacao, criadoPorId, criadoEm: relogio() },
          include: INCLUDE_AUTOR,
        });
      });
    },

    buscarPorId(id) {
      return prisma.cotacao.findUnique({ where: { id }, select: { id: true, solicitacaoId: true, selecionada: true } });
    },

    atualizar(solicitacaoId, cotacaoId, dados, versaoEsperada) {
      return prisma.$transaction(async (tx) => {
        await reservarVersao(tx, solicitacaoId, versaoEsperada);
        return tx.cotacao.update({ where: { id: cotacaoId }, data: dados, include: INCLUDE_AUTOR });
      });
    },

    remover(solicitacaoId, cotacaoId, versaoEsperada) {
      return prisma.$transaction(async (tx) => {
        await reservarVersao(tx, solicitacaoId, versaoEsperada);
        const { count } = await tx.cotacao.deleteMany({ where: { id: cotacaoId, solicitacaoId } });
        return count > 0;
      });
    },

    selecionar(solicitacaoId, cotacaoId, versaoEsperada) {
      return prisma.$transaction(async (tx) => {
        await reservarVersao(tx, solicitacaoId, versaoEsperada);
        await tx.cotacao.updateMany({ where: { solicitacaoId }, data: { selecionada: false } });
        return tx.cotacao.update({ where: { id: cotacaoId }, data: { selecionada: true }, include: INCLUDE_AUTOR });
      });
    },
  };
}
