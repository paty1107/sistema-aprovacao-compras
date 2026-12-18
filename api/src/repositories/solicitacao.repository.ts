import type { Prisma } from '../generated/prisma/client.js';
import type { Etapa } from '../generated/prisma/enums.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';
import { relogioSistema, type Relogio } from '../lib/relogio.js';

export interface FiltrosListagem {
  /** Cláusula de visibilidade calculada pelo service (nunca vem do HTTP direto) */
  _whereVisibilidade?: Prisma.SolicitacaoWhereInput;
  etapa?: Etapa[];
  solicitanteId?: string;
  departamentoId?: string;
  criadoDe?: Date;
  criadoAte?: Date;
  atrasadas?: boolean;
  /** Recorte "aguardando minha ação": o service o traduz em where (por perfil) e o junta à visibilidade. */
  aguardandoMinhaAcao?: boolean;
  busca?: string;
  page?: number;
  pageSize?: number;
  ordenarPor?: 'criadoEm' | 'numero' | 'valorTotal' | 'prazoEtapaAtual';
  ordem?: 'asc' | 'desc';
}

export type FiltrosExport = Omit<FiltrosListagem, '_whereVisibilidade' | 'page' | 'pageSize' | 'ordenarPor' | 'ordem'>;

/** Monta o where comum à listagem e à exportação (mesmos filtros, mesma semântica). */
function construirWhere(
  filtros: FiltrosExport,
  whereVisibilidade?: Prisma.SolicitacaoWhereInput,
): Prisma.SolicitacaoWhereInput {
  const conditions: Prisma.SolicitacaoWhereInput[] = [];
  if (whereVisibilidade && Object.keys(whereVisibilidade).length > 0) conditions.push(whereVisibilidade);

  const { etapa, solicitanteId, departamentoId, criadoDe, criadoAte, atrasadas, busca } = filtros;
  if (etapa?.length) conditions.push({ etapaAtual: { in: etapa } });
  if (departamentoId) conditions.push({ departamentoId });
  if (solicitanteId) conditions.push({ solicitanteId });
  if (criadoDe ?? criadoAte) {
    conditions.push({
      criadoEm: {
        ...(criadoDe ? { gte: criadoDe } : {}),
        ...(criadoAte ? { lte: criadoAte } : {}),
      },
    });
  }
  if (atrasadas) conditions.push({ prazoEtapaAtual: { lt: new Date() } });
  if (busca) {
    const numBusca = parseInt(busca, 10);
    const orConds: Prisma.SolicitacaoWhereInput[] = [
      { titulo: { contains: busca, mode: 'insensitive' } },
      { justificativa: { contains: busca, mode: 'insensitive' } },
    ];
    if (!isNaN(numBusca) && numBusca > 0) orConds.push({ numero: numBusca });
    conditions.push({ OR: orConds });
  }

  return conditions.length === 0 ? {}
    : conditions.length === 1 ? (conditions[0] ?? {})
    : { AND: conditions };
}

export interface PaginaListagem {
  data: unknown[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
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
  // nomeArquivo (caminho interno) é omitido propositalmente — nunca expor o path de storage
  anexos: {
    select: { id: true, nomeOriginal: true, mimeType: true, tamanhoBytes: true, criadoEm: true },
    orderBy: { criadoEm: 'asc' as const },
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

const INCLUDE_LISTAGEM = {
  solicitante: { select: { id: true, nome: true } },
  departamento: { select: { id: true, nome: true } },
  _count: { select: { itens: true, cotacoes: true } },
  // Só para calcular os valores da listagem; os arrays não saem na resposta.
  itens: { select: { quantidade: true, valorUnitarioEstimado: true } },
  cotacoes: { where: { selecionada: true }, select: { valorTotal: true }, take: 1 },
} as const;

/** Valor exibido na lista e usado na ordenação: cotação selecionada, senão a soma estimada dos itens. */
function valorExibido(s: {
  itens: { quantidade: number; valorUnitarioEstimado: { toNumber(): number } }[];
  cotacoes: { valorTotal: { toNumber(): number } }[];
}): number {
  const { valorEstimado, valorCotado } = resumirParaListagem({ itens: s.itens, cotacoes: s.cotacoes });
  return valorCotado ?? valorEstimado;
}

/**
 * Linha da listagem: troca os arrays auxiliares por dois valores prontos.
 * valorEstimado = soma dos itens; valorCotado = cotação selecionada (null se não houver).
 */
function resumirParaListagem<
  T extends {
    itens: { quantidade: number; valorUnitarioEstimado: { toNumber(): number } }[];
    cotacoes: { valorTotal: { toNumber(): number } }[];
  },
>({ itens, cotacoes, ...resto }: T) {
  const estimado = itens.reduce((acc, i) => acc + i.valorUnitarioEstimado.toNumber() * i.quantidade, 0);
  return {
    ...resto,
    valorEstimado: Math.round(estimado * 100) / 100,
    valorCotado: cotacoes[0]?.valorTotal.toNumber() ?? null,
  };
}


export interface SolicitacaoResumoExport {
  id: string;
  numero: number;
  titulo: string;
  etapaAtual: Etapa;
  criadoEm: Date;
  prazoEtapaAtual: Date | null;
  solicitante: { nome: string };
  departamento: { nome: string };
  itens: { quantidade: number; valorUnitarioEstimado: { toNumber(): number } }[];
  cotacaoSelecionada: { valorTotal: { toNumber(): number } } | null;
}

export interface SolicitacaoRepository {
  criar(input: CriarSolicitacaoInput): Promise<unknown>;
  buscarComDetalhes(id: string, whereAdicional?: Prisma.SolicitacaoWhereInput): Promise<unknown | null>;
  buscarParaTransicao(id: string): Promise<{
    etapaAtual: Etapa;
    solicitanteId: string;
    departamento: { gestorId: string | null };
    _count: { itens: number };
    cotacoes: { valorTotal: unknown }[];
  } | null>;
  listar(filtros?: FiltrosListagem): Promise<PaginaListagem>;
  listarParaExport(
    filtros: FiltrosExport,
    whereVisibilidade: Prisma.SolicitacaoWhereInput,
    limite: number,
  ): Promise<SolicitacaoResumoExport[]>;
  transicionar(params: TransicionarParams): Promise<unknown | null>;
  buscarLimiteDispensa(): Promise<number>;
  adicionarItem(solicitacaoId: string, item: { descricao: string; quantidade: number; valorUnitarioEstimado: number }): Promise<unknown>;
  removerItem(solicitacaoId: string, itemId: string): Promise<void>;
  contarItens(solicitacaoId: string): Promise<number>;
  buscarItemDaSolicitacao(solicitacaoId: string, itemId: string): Promise<{ id: string } | null>;
}

export function criarSolicitacaoRepository(prisma: PrismaClient, relogio: Relogio = relogioSistema): SolicitacaoRepository {
  return {
    async criar({ titulo, justificativa, solicitanteId, departamentoId, itens }) {
      // A transação contém apenas writes. O findUnique com includes fica fora
      // para evitar que o Prisma execute os sub-queries de includes em paralelo
      // no mesmo PoolClient da transação (o que gera DeprecationWarning no pg@8).
      const agora = relogio();
      const { id } = await prisma.$transaction(async (tx) => {
        const sol = await tx.solicitacao.create({
          data: {
            titulo,
            justificativa,
            solicitanteId,
            departamentoId,
            criadoEm: agora,
            etapaIniciadaEm: agora,
            atualizadoEm: agora,
            itens: { create: itens },
          },
          select: { id: true },
        });
        await tx.historicoEtapa.create({
          data: {
            solicitacaoId: sol.id,
            etapaOrigem: null,
            etapaDestino: 'RASCUNHO',
            usuarioId: solicitanteId,
            criadoEm: agora,
          },
        });
        return sol;
      });
      return prisma.solicitacao.findUnique({ where: { id }, include: INCLUDE_DETALHES });
    },

    buscarComDetalhes(id, whereAdicional) {
      return prisma.solicitacao.findFirst({
        where: { id, ...whereAdicional },
        include: INCLUDE_DETALHES,
      });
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

    async listar({
      _whereVisibilidade,
      etapa,
      solicitanteId,
      departamentoId,
      criadoDe,
      criadoAte,
      atrasadas,
      busca,
      page = 1,
      pageSize = 20,
      ordenarPor = 'criadoEm',
      ordem = 'desc',
    } = {}) {
      const where = construirWhere(
        { etapa, solicitanteId, departamentoId, criadoDe, criadoAte, atrasadas, busca },
        _whereVisibilidade,
      );

      const skip = (page - 1) * pageSize;

      // Ordenação por valor: o MESMO valor exibido na lista (cotado, senão estimado).
      // Calculada em memória sobre os resultados filtrados; o desempate por número deixa a paginação estável.
      if (ordenarPor === 'valorTotal') {
        const todasBrutas = await prisma.solicitacao.findMany({
          where,
          select: {
            id: true,
            numero: true,
            itens: { select: { quantidade: true, valorUnitarioEstimado: true } },
            cotacoes: { where: { selecionada: true }, select: { valorTotal: true }, take: 1 },
          },
        });
        const todasParaOrdenar = todasBrutas.map((s) => ({ id: s.id, numero: s.numero, valor: valorExibido(s) }));

        todasParaOrdenar.sort((a, b) => {
          const dif = ordem === 'asc' ? a.valor - b.valor : b.valor - a.valor;
          return dif !== 0 ? dif : a.numero - b.numero;
        });

        const total = todasParaOrdenar.length;
        const pageIds = todasParaOrdenar.slice(skip, skip + pageSize).map((s) => s.id);

        if (pageIds.length === 0) {
          return { data: [], meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 } };
        }

        const unordered = await prisma.solicitacao.findMany({
          where: { id: { in: pageIds } },
          include: INCLUDE_LISTAGEM,
        });
        const idIdx = new Map(pageIds.map((id, i) => [id, i]));
        const data = [...unordered]
          .sort((a, b) => (idIdx.get(a.id) ?? 0) - (idIdx.get(b.id) ?? 0))
          .map(resumirParaListagem);

        return { data, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 } };
      }

      const orderByMap: Record<string, Prisma.SolicitacaoOrderByWithRelationInput> = {
        criadoEm: { criadoEm: ordem },
        numero: { numero: ordem },
        prazoEtapaAtual: { prazoEtapaAtual: ordem },
      };
      const orderBy = orderByMap[ordenarPor] ?? { criadoEm: 'desc' as const };

      const [data, total] = await prisma.$transaction([
        prisma.solicitacao.findMany({ where, include: INCLUDE_LISTAGEM, orderBy, skip, take: pageSize }),
        prisma.solicitacao.count({ where }),
      ]);

      return { data: data.map(resumirParaListagem), meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 } };
    },

    async listarParaExport(filtros, whereVisibilidade, limite) {
      const where = construirWhere(filtros, whereVisibilidade);

      return prisma.solicitacao.findMany({
        where,
        take: limite,
        orderBy: { numero: 'asc' },
        select: {
          id: true,
          numero: true,
          titulo: true,
          etapaAtual: true,
          criadoEm: true,
          prazoEtapaAtual: true,
          solicitante: { select: { nome: true } },
          departamento: { select: { nome: true } },
          itens: { select: { quantidade: true, valorUnitarioEstimado: true } },
          cotacoes: {
            where: { selecionada: true },
            select: { valorTotal: true },
            take: 1,
          },
        },
      }).then((rows) =>
        rows.map(({ cotacoes, ...r }) => ({
          ...r,
          cotacaoSelecionada: cotacoes[0] ?? null,
        })),
      );
    },

    async transicionar({ id, etapaEsperada, novaEtapa, usuarioId, motivoReprovacao, comentario }) {
      const ETAPAS_TERMINAIS: Etapa[] = ['CONCLUIDA', 'REPROVADA', 'CANCELADA'];
      // Busca SLA fora da transação (leitura segura)
      const slaConfig = (!ETAPAS_TERMINAIS.includes(novaEtapa) && novaEtapa !== 'RASCUNHO')
        ? await prisma.configuracaoSLA.findUnique({ where: { etapa: novaEtapa } })
        : null;
      const agora = relogio();
      const prazoEtapaAtual = slaConfig
        ? new Date(agora.getTime() + slaConfig.prazoHoras * 3_600_000)
        : null;

      try {
        await prisma.$transaction(async (tx) => {
          const { count } = await tx.solicitacao.updateMany({
            where: { id, etapaAtual: etapaEsperada },
            data: {
              etapaAtual: novaEtapa,
              etapaIniciadaEm: agora,
              atualizadoEm: agora,
              prazoEtapaAtual,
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
              criadoEm: agora,
            },
          });
        });
      } catch (err) {
        if (err instanceof ConcorrenciaDetectada) return null;
        throw err;
      }
      // findUnique com includes fica fora da transação para evitar sub-queries
      // paralelos no mesmo PoolClient (DeprecationWarning no pg@8).
      return prisma.solicitacao.findUnique({ where: { id }, include: INCLUDE_DETALHES });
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
