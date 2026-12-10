import type { Prisma } from '../generated/prisma/client.js';
import type { Etapa } from '../generated/prisma/enums.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';

export interface FiltrosListagem {
  etapa?: Etapa;
  solicitanteId?: string;
  departamentoId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginaListagem {
  dados: unknown[];
  total: number;
  pagina: number;
  totalPaginas: number;
}

export interface CriarSolicitacaoInput {
  titulo: string;
  justificativa: string;
  solicitanteId: string;
  departamentoId: string;
  itens: { descricao: string; quantidade: number; valorUnitarioEstimado: number }[];
}

export interface TransicionarParams {
  id: string;
  etapaEsperada: Etapa;
  novaEtapa: Etapa;
  usuarioId: string;
  motivoReprovacao?: string;
  comentario?: string;
}

const INCLUDE_DETALHES = {
  solicitante: { select: { id: true, nome: true, email: true, perfil: true } },
  departamento: { select: { id: true, nome: true, gestorId: true } },
  itens: true,
  cotacoes: { orderBy: { criadoEm: 'asc' as const } },
  historico: {
    orderBy: { criadoEm: 'asc' as const },
    include: { usuario: { select: { id: true, nome: true } } },
  },
} as const;

/** Sentinel usado para sinalizar concorrência dentro de uma transaction. */
class ConcorrenciaDetectada extends Error {}

export type SolicitacaoComDetalhes = NonNullable<
  Awaited<ReturnType<InstanceType<typeof PrismaClient>['solicitacao']['findUnique']>> & {
    solicitante: { id: string; nome: string; email: string; perfil: string };
    departamento: { id: string; nome: string; gestorId: string | null };
    itens: unknown[];
    cotacoes: unknown[];
    historico: unknown[];
  }
>;

export interface SolicitacaoRepository {
  criar(input: CriarSolicitacaoInput): Promise<unknown>;
  buscarComDetalhes(id: string): Promise<unknown | null>;
  buscarParaTransicao(id: string): Promise<{
    etapaAtual: Etapa;
    solicitanteId: string;
    departamento: { gestorId: string | null };
    _count: { itens: number };
    cotacoes: { valorTotal: unknown }[];
  } | null>;
  listar(filtros?: FiltrosListagem): Promise<PaginaListagem>;
  transicionar(params: TransicionarParams): Promise<unknown | null>;
  buscarLimiteDispensa(): Promise<number>;
  adicionarItem(solicitacaoId: string, item: { descricao: string; quantidade: number; valorUnitarioEstimado: number }): Promise<unknown>;
  removerItem(solicitacaoId: string, itemId: string): Promise<void>;
  contarItens(solicitacaoId: string): Promise<number>;
  buscarItemDaSolicitacao(solicitacaoId: string, itemId: string): Promise<{ id: string } | null>;
}

export function criarSolicitacaoRepository(prisma: PrismaClient): SolicitacaoRepository {
  return {
    async criar({ titulo, justificativa, solicitanteId, departamentoId, itens }) {
      return prisma.$transaction(async (tx) => {
        const sol = await tx.solicitacao.create({
          data: {
            titulo,
            justificativa,
            solicitanteId,
            departamentoId,
            itens: { create: itens },
          },
        });
        await tx.historicoEtapa.create({
          data: {
            solicitacaoId: sol.id,
            etapaOrigem: null,
            etapaDestino: 'RASCUNHO',
            usuarioId: solicitanteId,
          },
        });
        return tx.solicitacao.findUnique({ where: { id: sol.id }, include: INCLUDE_DETALHES });
      });
    },

    buscarComDetalhes(id) {
      return prisma.solicitacao.findUnique({ where: { id }, include: INCLUDE_DETALHES });
    },

    buscarParaTransicao(id) {
      return prisma.solicitacao.findUnique({
        where: { id },
        select: {
          etapaAtual: true,
          solicitanteId: true,
          departamento: { select: { gestorId: true } },
          _count: { select: { itens: true } },
          cotacoes: { where: { selecionada: true }, select: { valorTotal: true } },
        },
      });
    },

    async listar({ etapa, solicitanteId, departamentoId, q, page = 1, pageSize = 20 } = {}) {
      const where: Prisma.SolicitacaoWhereInput = {
        ...(etapa ? { etapaAtual: etapa } : {}),
        ...(solicitanteId ? { solicitanteId } : {}),
        ...(departamentoId ? { departamentoId } : {}),
        ...(q ? { OR: [{ titulo: { contains: q, mode: 'insensitive' } }, { justificativa: { contains: q, mode: 'insensitive' } }] } : {}),
      };

      const skip = (page - 1) * pageSize;
      const include = {
        solicitante: { select: { id: true, nome: true } },
        departamento: { select: { id: true, nome: true } },
        _count: { select: { itens: true, cotacoes: true } },
      };

      const [dados, total] = await prisma.$transaction([
        prisma.solicitacao.findMany({ where, include, orderBy: { criadoEm: 'desc' }, skip, take: pageSize }),
        prisma.solicitacao.count({ where }),
      ]);

      return { dados, total, pagina: page, totalPaginas: Math.ceil(total / pageSize) || 1 };
    },

    async transicionar({ id, etapaEsperada, novaEtapa, usuarioId, motivoReprovacao, comentario }) {
      try {
        return await prisma.$transaction(async (tx) => {
          const { count } = await tx.solicitacao.updateMany({
            where: { id, etapaAtual: etapaEsperada },
            data: {
              etapaAtual: novaEtapa,
              etapaIniciadaEm: new Date(),
              ...(motivoReprovacao != null ? { motivoReprovacao } : {}),
            },
          });

          if (count === 0) throw new ConcorrenciaDetectada();

          await tx.historicoEtapa.create({
            data: {
              solicitacaoId: id,
              etapaOrigem: etapaEsperada,
              etapaDestino: novaEtapa,
              usuarioId,
              comentario,
            },
          });

          return tx.solicitacao.findUnique({ where: { id }, include: INCLUDE_DETALHES });
        });
      } catch (err) {
        if (err instanceof ConcorrenciaDetectada) return null;
        throw err;
      }
    },

    async buscarLimiteDispensa() {
      const config = await prisma.configuracaoSistema.findUnique({ where: { id: 1 } });
      return Number(config?.limiteDispensaAprovacaoFinanceira ?? 5000);
    },

    async adicionarItem(solicitacaoId, item) {
      const sol = await prisma.solicitacao.findUnique({
        where: { id: solicitacaoId },
        include: { itens: true },
      });
      if (!sol) return null;
      await prisma.itemSolicitacao.create({ data: { ...item, solicitacaoId } });
      return prisma.solicitacao.findUnique({ where: { id: solicitacaoId }, include: INCLUDE_DETALHES });
    },

    async removerItem(solicitacaoId, itemId) {
      await prisma.itemSolicitacao.delete({ where: { id: itemId } });
    },

    contarItens(solicitacaoId) {
      return prisma.itemSolicitacao.count({ where: { solicitacaoId } });
    },

    buscarItemDaSolicitacao(solicitacaoId, itemId) {
      return prisma.itemSolicitacao.findFirst({ where: { id: itemId, solicitacaoId }, select: { id: true } });
    },
  };
}

export function erroNaoEncontrado(): AppError {
  return new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
}
