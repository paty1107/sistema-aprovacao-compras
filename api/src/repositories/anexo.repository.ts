import type { PrismaClient } from '../generated/prisma/client.js';

export interface CriarAnexoInput {
  solicitacaoId: string;
  nomeOriginal: string;
  nomeArquivo: string;
  mimeType: string;
  tamanhoBytes: number;
  enviadoPorId: string;
}

export interface AnexoRepository {
  criar(input: CriarAnexoInput): Promise<unknown>;
  buscarPorId(id: string): Promise<{ id: string; nomeOriginal: string; nomeArquivo: string; mimeType: string; tamanhoBytes: number; solicitacaoId: string } | null>;
  remover(id: string): Promise<void>;
  contarPorSolicitacao(solicitacaoId: string): Promise<number>;
}

export function criarAnexoRepository(prisma: PrismaClient): AnexoRepository {
  return {
    async criar(input) {
      return prisma.anexo.create({
        data: input,
        select: { id: true, nomeOriginal: true, mimeType: true, tamanhoBytes: true, criadoEm: true, solicitacaoId: true },
      });
    },

    async buscarPorId(id) {
      return prisma.anexo.findUnique({
        where: { id },
        select: { id: true, nomeOriginal: true, nomeArquivo: true, mimeType: true, tamanhoBytes: true, solicitacaoId: true },
      });
    },

    async remover(id) {
      await prisma.anexo.delete({ where: { id } });
    },

    async contarPorSolicitacao(solicitacaoId) {
      return prisma.anexo.count({ where: { solicitacaoId } });
    },
  };
}
