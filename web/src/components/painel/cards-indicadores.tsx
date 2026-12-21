import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { PainelMetricas } from '@/lib/api/tipos';
import {
  ETAPAS_EM_ANDAMENTO, formatarDuracaoHoras, formatarInteiro, formatarReais, linkLista, somar, type PeriodoPainel,
} from '@/lib/painel';
import { cn } from '@/lib/utils';

interface Indicador {
  id: string;
  titulo: string;
  valor: string;
  detalhe: string;
  /** Lista aberta ao clicar (drill-down). Sem link, o card é só informativo. */
  href?: string;
  destaque?: 'alerta';
}

export function indicadoresDoPainel(m: PainelMetricas, periodo: PeriodoPainel): Indicador[] {
  const emAndamento = somar(m.totalPorEtapa.filter((e) => (ETAPAS_EM_ANDAMENTO as string[]).includes(e.etapa)));
  const atrasadas = somar(m.atrasadasPorEtapa);
  return [
    {
      id: 'andamento', titulo: 'Em andamento', valor: formatarInteiro(emAndamento), detalhe: 'aguardando gestor, cotação ou financeiro',
      href: linkLista(periodo, { etapa: ETAPAS_EM_ANDAMENTO }),
    },
    {
      id: 'atrasadas', titulo: 'Atrasadas', valor: formatarInteiro(atrasadas), detalhe: 'com o prazo da etapa vencido',
      href: linkLista(periodo, { atrasadas: true }), destaque: atrasadas > 0 ? 'alerta' : undefined,
    },
    {
      id: 'tempo', titulo: 'Tempo médio de aprovação', valor: formatarDuracaoHoras(m.tempoMedioAprovacaoHoras),
      detalhe: m.tempoMedioAprovacaoHoras === null ? 'nenhuma concluída no período' : 'do envio à conclusão',
    },
    {
      id: 'valor', titulo: 'Valor aprovado (criadas no período)', valor: formatarReais(m.valorAprovadoPeriodo), detalhe: 'cotações selecionadas das concluídas, entre as solicitações criadas no período',
      href: linkLista(periodo, { etapa: ['CONCLUIDA'] }),
    },
  ];
}

export function CardsIndicadores({ metricas, periodo }: { metricas: PainelMetricas; periodo: PeriodoPainel }) {
  const indicadores = indicadoresDoPainel(metricas, periodo);
  return (
    <section aria-labelledby="titulo-indicadores">
      <h2 id="titulo-indicadores" className="sr-only">
        Indicadores
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {indicadores.map((i) => {
          const conteudo = (
            <>
              <p className="text-sm font-medium text-muted-foreground">{i.titulo}</p>
              <p className={cn('mt-1 text-3xl font-semibold tabular-nums', i.destaque === 'alerta' && 'text-red-800')}>{i.valor}</p>
              <p className="mt-1 text-xs text-muted-foreground">{i.detalhe}</p>
              {i.href && (
                <p className="mt-3 flex items-center gap-1 text-xs font-medium text-destaque">
                  Ver solicitações
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </p>
              )}
            </>
          );
          return (
            <li key={i.id}>
              {i.href ? (
                <Link
                  href={i.href}
                  data-indicador={i.id}
                  className="block h-full rounded-lg border bg-card p-4 shadow-xs transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {conteudo}
                </Link>
              ) : (
                <div data-indicador={i.id} className="h-full rounded-lg border bg-card p-4 shadow-xs">
                  {conteudo}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
