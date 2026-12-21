import { Prisma, type PrismaClient } from '../generated/prisma/client.js';

export type FiltroVisibilidade =
  | { tipo: 'admin' }
  | { tipo: 'solicitante'; id: string }
  | { tipo: 'departamento'; id: string }
  | { tipo: 'compras' }
  | { tipo: 'financeiro' }
  | { tipo: 'nenhum' };

export interface FiltrosPainel {
  visibilidade: FiltroVisibilidade;
  criadoDe?: Date;
  criadoAte?: Date;
}

export interface PainelMetricas {
  totalPorEtapa: { etapa: string; total: number }[];
  atrasadasPorEtapa: { etapa: string; total: number }[];
  tempoMedioAprovacaoHoras: number | null;
  valorAprovadoPorMes: { mes: string; total: number }[];
  topDepartamentos: { id: string; nome: string; total: number }[];
  /** Soma das cotações selecionadas das solicitações CONCLUÍDAS criadas no período (ou de todas, sem período). */
  valorAprovadoPeriodo: number;
  /**
   * Valor aprovado nos 6 últimos meses (o atual e os 5 anteriores), sempre 6 itens (mês sem aprovação = 0).
   * Independe do filtro de período. O mês é o da CONCLUSÃO, no fuso America/Sao_Paulo.
   */
  valorAprovadoUltimosMeses: { mes: string; total: number }[];
}

const FUSO = 'America/Sao_Paulo';

/** Os 6 rótulos "AAAA-MM" terminando no mês de `agora` (no fuso de São Paulo). */
export function ultimosSeisMeses(agora: Date): string[] {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit' }).formatToParts(agora);
  const ano = Number(partes.find((p) => p.type === 'year')!.value);
  const mes = Number(partes.find((p) => p.type === 'month')!.value);
  return Array.from({ length: 6 }, (_, i) => {
    const total = ano * 12 + (mes - 1) - (5 - i);
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
  });
}

export interface PainelRepository {
  buscarMetricas(filtros: FiltrosPainel, agora?: Date): Promise<PainelMetricas>;
}

function sqlVis(vis: FiltroVisibilidade): Prisma.Sql {
  if (vis.tipo === 'admin') return Prisma.sql``;
  if (vis.tipo === 'solicitante') return Prisma.sql`AND s."solicitanteId" = ${vis.id}`;
  // Gestor: só o que já passou por APROVACAO_GESTOR (rascunhos nunca enviados ficam de fora)
  if (vis.tipo === 'departamento') return Prisma.sql`AND s."departamentoId" = ${vis.id} AND EXISTS (SELECT 1 FROM historico_etapas h WHERE h."solicitacaoId" = s.id AND h."etapaDestino" = 'APROVACAO_GESTOR')`;
  if (vis.tipo === 'compras') return Prisma.sql`AND EXISTS (SELECT 1 FROM historico_etapas h WHERE h."solicitacaoId" = s.id AND h."etapaDestino" = 'COTACAO')`;
  if (vis.tipo === 'financeiro') return Prisma.sql`AND EXISTS (SELECT 1 FROM historico_etapas h WHERE h."solicitacaoId" = s.id AND h."etapaDestino" = 'APROVACAO_FINANCEIRA')`;
  return Prisma.sql`AND 1=0`; // 'nenhum'
}

function sqlPeriodo(criadoDe?: Date, criadoAte?: Date): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (criadoDe) parts.push(Prisma.sql`AND s."criadoEm" >= ${criadoDe}`);
  if (criadoAte) parts.push(Prisma.sql`AND s."criadoEm" <= ${criadoAte}`);
  return parts.length > 0 ? Prisma.join(parts, ' ') : Prisma.sql``;
}

export function criarPainelRepository(prisma: PrismaClient): PainelRepository {
  return {
    async buscarMetricas({ visibilidade, criadoDe, criadoAte }, agora = new Date()) {
      const vis = sqlVis(visibilidade);
      const periodo = sqlPeriodo(criadoDe, criadoAte);

      // Padrão para valorAprovadoPorMes quando não há filtro: últimos 6 meses
      const inicioValorMensal = criadoDe ?? new Date(Date.now() - 6 * 30 * 24 * 60 * 60 * 1000);
      const fimValorMensal = criadoAte ?? new Date();

      const meses = ultimosSeisMeses(agora);
      const inicioSeisMeses = new Date(`${meses[0]}-01T00:00:00-03:00`);

      const [
        totalPorEtapaRaw,
        atrasadasPorEtapaRaw,
        tempoMedioRaw,
        valorMensalRaw,
        topDeptsRaw,
        valorPeriodoRaw,
        ultimosMesesRaw,
      ] = await Promise.all([
        // 1. Total por etapa
        prisma.$queryRaw<{ etapaAtual: string; count: bigint }[]>`
          SELECT s."etapaAtual", COUNT(*) AS count
          FROM solicitacoes s
          WHERE 1=1
          ${vis}
          ${periodo}
          GROUP BY s."etapaAtual"
          ORDER BY s."etapaAtual"
        `,

        // 2. Atrasadas por etapa — usa prazoEtapaAtual (fixado na transição, indexado)
        prisma.$queryRaw<{ etapaAtual: string; count: bigint }[]>`
          SELECT s."etapaAtual", COUNT(*) AS count
          FROM solicitacoes s
          WHERE s."prazoEtapaAtual" < NOW()
          ${vis}
          ${periodo}
          GROUP BY s."etapaAtual"
          ORDER BY s."etapaAtual"
        `,

        // 3. Tempo médio de aprovação: primeira submissão → conclusão (em horas)
        prisma.$queryRaw<{ horas: number | null }[]>`
          SELECT AVG(
            EXTRACT(EPOCH FROM (h_fim."criadoEm" - h_ini."criadoEm")) / 3600.0
          ) AS horas
          FROM solicitacoes s
          JOIN historico_etapas h_ini
            ON h_ini."solicitacaoId" = s.id
            AND h_ini."etapaOrigem" = 'RASCUNHO'
            AND h_ini."etapaDestino" = 'APROVACAO_GESTOR'
          JOIN historico_etapas h_fim
            ON h_fim."solicitacaoId" = s.id
            AND h_fim."etapaDestino" = 'CONCLUIDA'
          WHERE s."etapaAtual" = 'CONCLUIDA'
          ${vis}
          ${periodo}
        `,

        // 4. Valor aprovado por mês nos últimos 6 meses (ou período do filtro)
        prisma.$queryRaw<{ mes: Date; total: unknown }[]>`
          SELECT DATE_TRUNC('month', s."criadoEm") AS mes,
                 SUM(c."valorTotal") AS total
          FROM solicitacoes s
          JOIN cotacoes c ON c."solicitacaoId" = s.id AND c.selecionada = true
          WHERE s."etapaAtual" = 'CONCLUIDA'
            AND s."criadoEm" BETWEEN ${inicioValorMensal} AND ${fimValorMensal}
          ${vis}
          GROUP BY mes
          ORDER BY mes ASC
        `,

        // 5. Top 5 departamentos por valor aprovado
        prisma.$queryRaw<{ id: string; nome: string; total: unknown }[]>`
          SELECT d.id, d.nome, SUM(c."valorTotal") AS total
          FROM solicitacoes s
          JOIN departamentos d ON d.id = s."departamentoId"
          JOIN cotacoes c ON c."solicitacaoId" = s.id AND c.selecionada = true
          WHERE s."etapaAtual" = 'CONCLUIDA'
          ${vis}
          ${periodo}
          GROUP BY d.id, d.nome
          ORDER BY total DESC
          LIMIT 5
        `,

        // 6. Valor aprovado no período (soma das cotações selecionadas das CONCLUÍDAS criadas no período)
        prisma.$queryRaw<{ total: unknown }[]>`
          SELECT COALESCE(SUM(c."valorTotal"), 0) AS total
          FROM solicitacoes s
          JOIN cotacoes c ON c."solicitacaoId" = s.id AND c.selecionada = true
          WHERE s."etapaAtual" = 'CONCLUIDA'
          ${vis}
          ${periodo}
        `,

        // 7. Valor aprovado por mês de CONCLUSÃO nos 6 últimos meses (fuso de São Paulo; independe do período)
        prisma.$queryRaw<{ mes: string; total: unknown }[]>`
          SELECT to_char(date_trunc('month', h."criadoEm" AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM') AS mes,
                 SUM(c."valorTotal") AS total
          FROM solicitacoes s
          JOIN historico_etapas h ON h."solicitacaoId" = s.id AND h."etapaDestino" = 'CONCLUIDA'
          JOIN cotacoes c ON c."solicitacaoId" = s.id AND c.selecionada = true
          WHERE s."etapaAtual" = 'CONCLUIDA'
            AND h."criadoEm" >= ${inicioSeisMeses}
          ${vis}
          GROUP BY 1
        `,
      ]);

      const porMes = new Map(ultimosMesesRaw.map((r) => [r.mes, Number(r.total)]));

      return {
        totalPorEtapa: totalPorEtapaRaw.map((r) => ({ etapa: r.etapaAtual, total: Number(r.count) })),
        atrasadasPorEtapa: atrasadasPorEtapaRaw.map((r) => ({ etapa: r.etapaAtual, total: Number(r.count) })),
        tempoMedioAprovacaoHoras: tempoMedioRaw[0]?.horas != null ? Number(tempoMedioRaw[0].horas) : null,
        valorAprovadoPorMes: valorMensalRaw.map((r) => ({
          mes: (r.mes as Date).toISOString().slice(0, 7),
          total: Number(r.total),
        })),
        topDepartamentos: topDeptsRaw.map((r) => ({
          id: r.id,
          nome: r.nome,
          total: Number(r.total),
        })),
        valorAprovadoPeriodo: Number(valorPeriodoRaw[0]?.total ?? 0),
        valorAprovadoUltimosMeses: meses.map((mes) => ({ mes, total: porMes.get(mes) ?? 0 })),
      };
    },
  };
}
