import type { PrismaClient } from '../generated/prisma/client.js';
import { relogioSistema, type Relogio } from '../lib/relogio.js';

export interface CriarCotacaoInput {
  solicitacaoId: string;
  fornecedor: string;
  valorTotal: number;
  prazoEntregaDias: number;
  observacao?: string;
  criadoPorId: string;
}

export interface AtualizarCotacaoInput {
  fornecedor?: string;
  valorTotal?: number;
  prazoEntregaDias?: number;
  observacao?: string;
}

export interface CotacaoRepository {
  listar(solicitacaoId: string): Promise<unknown[]>;
  criar(input: CriarCotacaoInput): Promise<unknown>;
  buscarPorId(id: string): Promise<{ id: string; solicitacaoId: string; selecionada: boolean } | null>;
  selecionar(solicitacaoId: string, cotacaoId: string): Promise<unknown>;
  atualizar(cotacaoId: string, dados: AtualizarCotacaoInput): Promise<unknown>;
}

export function criarCotacaoRepository(prisma: PrismaClient, relogio: Relogio = relogioSistema): CotacaoRepository {
  return {
    listar(solicitacaoId) {
      return prisma.cotacao.findMany({
        where: { solicitacaoId },
        include: { criadoPor: { select: { id: true, nome: true } } },
        orderBy: { criadoEm: 'asc' },
      });
    },

    criar({ solicitacaoId, fornecedor, valorTotal, prazoEntregaDias, observacao, criadoPorId }) {
      return prisma.cotacao.create({
        data: { solicitacaoId, fornecedor, valorTotal, prazoEntregaDias, observacao, criadoPorId, criadoEm: relogio() },
        include: { criadoPor: { select: { id: true, nome: true } } },
      });
    },

    buscarPorId(id) {
      return prisma.cotacao.findUnique({ where: { id }, select: { id: true, solicitacaoId: true, selecionada: true } });
    },

    atualizar(cotacaoId, dados) {
      return prisma.cotacao.update({
        where: { id: cotacaoId },
        data: dados,
        include: { criadoPor: { select: { id: true, nome: true } } },
      });
    },

    async selecionar(solicitacaoId, cotacaoId) {
      return prisma.$transaction(async (tx) => {
        await tx.cotacao.updateMany({ where: { solicitacaoId }, data: { selecionada: false } });
        return tx.cotacao.update({
          where: { id: cotacaoId },
          data: { selecionada: true },
          include: { criadoPor: { select: { id: true, nome: true } } },
        });
      });
    },
  };
}
