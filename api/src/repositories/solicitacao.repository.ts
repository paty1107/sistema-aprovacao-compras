import { Prisma } from '../generated/prisma/client.js';
import { escopoParaSql, type EscopoConsulta } from '../helpers/visibilidade.js';
import type { Etapa } from '../generated/prisma/enums.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';
import { relogioSistema, type Relogio } from '../lib/relogio.js';

export interface FiltrosListagem {
  /** Cláusula de visibilidade calculada pelo service (nunca vem do HTTP direto) */
  _whereVisibilidade?: Prisma.SolicitacaoWhereInput;
  /** Os mesmos recortes em formato estruturado, para a ordenação por valor feita em SQL. */
  _escopos?: EscopoConsulta[];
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
      { titulo: { contains: escaparCuringas(busca), mode: 'insensitive' } },
      { justificativa: { contains: escaparCuringas(busca), mode: 'insensitive' } },
    ];
    if (!isNaN(numBusca) && numBusca > 0) orConds.push({ numero: numBusca });
    conditions.push({ OR: orConds });
  }

  return conditions.length === 0 ? {}
    : conditions.length === 1 ? (conditions[0] ?? {})
    : { AND: conditions };
}

/**
 * O `contains` do Prisma NÃO escapa os curingas do LIKE (% e _): buscar "%" casaria com tudo.
 * Escapamos com barra invertida (o escape padrão do PostgreSQL) nos dois caminhos, Prisma e SQL.
 */
const escaparCuringas = (texto: string) => texto.replace(/[\\%_]/g, '\\$&');

/**
 * Os mesmos filtros de `construirWhere`, em SQL (alias `s` para `solicitacoes`).
 * Usado só na ordenação por valor; a equivalência com a versão Prisma é coberta por teste.
 */
function construirCondicoesSql(filtros: FiltrosExport, escopos: EscopoConsulta[]): Prisma.Sql {
  const c: Prisma.Sql[] = escopos.map(escopoParaSql);
  const { etapa, solicitanteId, departamentoId, criadoDe, criadoAte, atrasadas, busca } = filtros;
  if (etapa?.length) c.push(Prisma.sql`s."etapaAtual" = ANY(${etapa}::"Etapa"[])`);
  if (departamentoId) c.push(Prisma.sql`s."departamentoId" = ${departamentoId}`);
  if (solicitanteId) c.push(Prisma.sql`s."solicitanteId" = ${solicitanteId}`);
  if (criadoDe) c.push(Prisma.sql`s."criadoEm" >= ${criadoDe}`);
  if (criadoAte) c.push(Prisma.sql`s."criadoEm" <= ${criadoAte}`);
  if (atrasadas) c.push(Prisma.sql`s."prazoEtapaAtual" < ${new Date()}`);
  if (busca) {
    const padrao = `%${escaparCuringas(busca)}%`;
    const numero = parseInt(busca, 10);
    c.push(
      !isNaN(numero) && numero > 0
        ? Prisma.sql`(s.titulo ILIKE ${padrao} OR s.justificativa ILIKE ${padrao} OR s.numero = ${numero})`
        : Prisma.sql`(s.titulo ILIKE ${padrao} OR s.justificativa ILIKE ${padrao})`,
    );
  }
  return c.length === 0 ? Prisma.sql`TRUE` : Prisma.join(c, ' AND ');
}

/** Valor exibido na lista, em SQL: cotação selecionada, senão a soma dos itens (quantidade x valor unitário). */
const SQL_VALOR_EXIBIDO = Prisma.sql`COALESCE(
  (SELECT c."valorTotal" FROM cotacoes c WHERE c."solicitacaoId" = s.id AND c.selecionada ORDER BY c."criadoEm" LIMIT 1),
  (SELECT COALESCE(SUM(i.quantidade * i."valorUnitarioEstimado"), 0) FROM itens_solicitacao i WHERE i."solicitacaoId" = s.id)
)`;

export interface PaginaListagem {
  data: unknown[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface CriarSolicitacaoInput {
  titulo: string;
  justificativa: string;
  solicitanteId: string;
  departamentoId: string;
  itens: ItemPersistencia[];
}

/** Valor em dinheiro como string decimal ("1234.56"): vai direto ao Decimal do banco, sem passar por float. */
export interface ItemPersistencia {
  descricao: string;
  quantidade: number;
  valorUnitarioEstimado: string | number;
}

export interface AtualizarRascunhoParams {
  id: string;
  titulo: string;
  justificativa: string;
  itens: ItemPersistencia[];
  /** Versão lida pelo cliente (atualizadoEm); se informada e diferente da atual, nada é salvo. */
  atualizadoEmEsperado?: Date;
}

export interface TransicionarParams {
  id: string;
  etapaEsperada: Etapa;
  novaEtapa: Etapa;
  usuarioId: string;
  motivoReprovacao?: string;
  comentario?: string;
  /** Se informada, a transição só vale com as cotações exatamente nesta versão (senão, conflito). */
  versaoCotacoesEsperada?: number;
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
  // Só para o rótulo "Devolvida": existe uma devolução do gestor no histórico?
  historico: { where: { etapaOrigem: 'APROVACAO_GESTOR' as const, etapaDestino: 'RASCUNHO' as const }, select: { id: true }, take: 1 },
} as const;

/**
 * Linha da listagem: troca os arrays auxiliares por dois valores prontos.
 * valorEstimado = soma dos itens; valorCotado = cotação selecionada (null se não houver).
 */
function resumirParaListagem<
  T extends {
    etapaAtual: string;
    itens: { quantidade: number; valorUnitarioEstimado: { toNumber(): number } }[];
    cotacoes: { valorTotal: { toNumber(): number } }[];
    historico: { id: string }[];
  },
>({ itens, cotacoes, historico, ...resto }: T) {
  const estimado = itens.reduce((acc, i) => acc + i.valorUnitarioEstimado.toNumber() * i.quantidade, 0);
  return {
    ...resto,
    valorEstimado: Math.round(estimado * 100) / 100,
    valorCotado: cotacoes[0]?.valorTotal.toNumber() ?? null,
    /** Voltou ao rascunho por devolução do gestor. */
    devolvida: resto.etapaAtual === 'RASCUNHO' && historico.length > 0,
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
  /** A solicitação existe E cabe no recorte de visibilidade informado? (consulta leve, só o id) */
  existeVisivel(id: string, whereVisibilidade: Prisma.SolicitacaoWhereInput): Promise<boolean>;
  buscarParaTransicao(id: string): Promise<{
    etapaAtual: Etapa;
    solicitanteId: string;
    departamento: { gestorId: string | null };
    _count: { itens: number };
    cotacoes: { valorTotal: unknown; fornecedor: string }[];
  } | null>;
  listar(filtros?: FiltrosListagem): Promise<PaginaListagem>;
  listarParaExport(
    filtros: FiltrosExport,
    whereVisibilidade: Prisma.SolicitacaoWhereInput,
    limite: number,
  ): Promise<SolicitacaoResumoExport[]>;
  transicionar(params: TransicionarParams): Promise<unknown | null>;
  buscarLimiteDispensa(): Promise<number>;
  /**
   * Salva título, justificativa e itens numa ÚNICA transação (tudo ou nada). Devolve null se a solicitação
   * deixou de ser rascunho ou foi alterada desde a versão lida (concorrência).
   */
  atualizarRascunho(params: AtualizarRascunhoParams): Promise<unknown | null>;
  adicionarItem(solicitacaoId: string, item: ItemPersistencia): Promise<unknown>;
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

    async existeVisivel(id, whereVisibilidade) {
      return (await prisma.solicitacao.findFirst({ where: { id, ...whereVisibilidade }, select: { id: true } })) !== null;
    },

    buscarParaTransicao(id) {
      return prisma.solicitacao.findUnique({
        where: { id },
        select: {
          etapaAtual: true,
          solicitanteId: true,
          departamento: { select: { gestorId: true } },
          _count: { select: { itens: true } },
          cotacoes: { where: { selecionada: true }, select: { valorTotal: true, fornecedor: true } },
        },
      });
    },

    async listar({
      _whereVisibilidade,
      _escopos,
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

      // Ordenação por valor: ORDER BY do MESMO valor exibido na lista (cotado, senão estimado), depois pelo
      // número (desempate estável). Ordenação, LIMIT e OFFSET acontecem no banco; só a página volta.
      if (ordenarPor === 'valorTotal') {
        const condicoes = construirCondicoesSql(
          { etapa, solicitanteId, departamentoId, criadoDe, criadoAte, atrasadas, busca },
          _escopos ?? [],
        );
        const sentido = ordem === 'asc' ? Prisma.raw('ASC') : Prisma.raw('DESC');
        const [linhas, contagem] = await prisma.$transaction([
          prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
            SELECT s.id FROM solicitacoes s
            WHERE ${condicoes}
            ORDER BY ${SQL_VALOR_EXIBIDO} ${sentido}, s.numero ASC
            LIMIT ${pageSize} OFFSET ${skip}`),
          prisma.$queryRaw<{ total: bigint }[]>(Prisma.sql`SELECT COUNT(*) AS total FROM solicitacoes s WHERE ${condicoes}`),
        ]);
        const total = Number(contagem[0]?.total ?? 0);
        const pageIds = linhas.map((l) => l.id);
        const meta = { page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 };
        if (pageIds.length === 0) return { data: [], meta };

        const registros = await prisma.solicitacao.findMany({ where: { id: { in: pageIds } }, include: INCLUDE_LISTAGEM });
        const posicao = new Map(pageIds.map((id, i) => [id, i]));
        const data = registros
          .sort((x, y) => (posicao.get(x.id) ?? 0) - (posicao.get(y.id) ?? 0))
          .map(resumirParaListagem);
        return { data, meta };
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

    async atualizarRascunho({ id, titulo, justificativa, itens, atualizadoEmEsperado }) {
      const agora = relogio();
      try {
        await prisma.$transaction(async (tx) => {
          // Guarda de concorrência: só atualiza se ainda é rascunho e (se informado) na mesma versão.
          const { count } = await tx.solicitacao.updateMany({
            where: { id, etapaAtual: 'RASCUNHO', ...(atualizadoEmEsperado ? { atualizadoEm: atualizadoEmEsperado } : {}) },
            data: { titulo, justificativa, atualizadoEm: agora },
          });
          if (count === 0) throw new ConcorrenciaDetectada();
          // Itens: substitui o conjunto inteiro. Se qualquer passo falhar, a transação desfaz TUDO.
          await tx.itemSolicitacao.deleteMany({ where: { solicitacaoId: id } });
          if (itens.length > 0) {
            await tx.itemSolicitacao.createMany({ data: itens.map((i) => ({ ...i, solicitacaoId: id })) });
          }
        });
      } catch (err) {
        if (err instanceof ConcorrenciaDetectada) return null;
        throw err;
      }
      return prisma.solicitacao.findUnique({ where: { id }, include: INCLUDE_DETALHES });
    },

    async transicionar({ id, etapaEsperada, novaEtapa, usuarioId, motivoReprovacao, comentario, versaoCotacoesEsperada }) {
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
            where: { id, etapaAtual: etapaEsperada, ...(versaoCotacoesEsperada !== undefined ? { versaoCotacoes: versaoCotacoesEsperada } : {}) },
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
              // Na reprovação o motivo também entra na linha do tempo (o histórico mostra por que parou ali).
              comentario: comentario ?? motivoReprovacao,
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
