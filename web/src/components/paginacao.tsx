import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { SeletorItensPorPagina } from '@/components/seletor-itens-por-pagina';
import { paraQuery, type EstadoLista } from '@/lib/filtros-lista';
import { cn } from '@/lib/utils';

interface Props {
  estado: EstadoLista;
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

/** Janela de páginas: primeira, última e duas de cada lado da atual ("…" nas lacunas). */
export function janelaDePaginas(atual: number, total: number): (number | 'lacuna')[] {
  const paginas = new Set([1, total, atual - 2, atual - 1, atual, atual + 1, atual + 2].filter((p) => p >= 1 && p <= total));
  const ordenadas = [...paginas].sort((a, b) => a - b);
  const saida: (number | 'lacuna')[] = [];
  ordenadas.forEach((p, i) => {
    const anterior = ordenadas[i - 1];
    if (anterior !== undefined && p - anterior > 1) saida.push('lacuna');
    saida.push(p);
  });
  return saida;
}

const href = (estado: EstadoLista, pagina: number) => {
  const q = paraQuery(estado, { pagina });
  return q ? `/solicitacoes?${q}` : '/solicitacoes';
};

const estiloBotao =
  'inline-flex min-h-10 min-w-10 items-center justify-center rounded-md border bg-card px-3 text-sm font-medium transition-colors hover:bg-accent';

export function Paginacao({ estado, meta }: Props) {
  const { page, pageSize, total, totalPages } = meta;
  const inicio = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const fim = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Mostrando <strong className="text-foreground">{inicio}–{fim}</strong> de{' '}
        <strong className="text-foreground">{total}</strong> {total === 1 ? 'resultado' : 'resultados'}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <SeletorItensPorPagina estado={estado} />
        <nav aria-label="Paginação">
          <ul className="flex flex-wrap items-center gap-1">
            <li>
              {page > 1 ? (
                <Link href={href(estado, page - 1)} className={estiloBotao} rel="prev">
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only sm:ml-1">Anterior</span>
                </Link>
              ) : (
                <span className={cn(estiloBotao, 'cursor-not-allowed opacity-50')} aria-disabled="true">
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only sm:ml-1">Anterior</span>
                </span>
              )}
            </li>
            {janelaDePaginas(page, totalPages).map((p, i) =>
              p === 'lacuna' ? (
                <li key={`lacuna-${i}`} aria-hidden="true" className="px-1 text-muted-foreground">
                  …
                </li>
              ) : (
                <li key={p}>
                  <Link
                    href={href(estado, p)}
                    aria-current={p === page ? 'page' : undefined}
                    aria-label={`Página ${p}`}
                    className={cn(estiloBotao, p === page && 'border-destaque bg-destaque text-destaque-foreground hover:bg-destaque-hover')}
                  >
                    {p}
                  </Link>
                </li>
              ),
            )}
            <li>
              {page < totalPages ? (
                <Link href={href(estado, page + 1)} className={estiloBotao} rel="next">
                  <span className="sr-only sm:not-sr-only sm:mr-1">Próxima</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Link>
              ) : (
                <span className={cn(estiloBotao, 'cursor-not-allowed opacity-50')} aria-disabled="true">
                  <span className="sr-only sm:not-sr-only sm:mr-1">Próxima</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </span>
              )}
            </li>
          </ul>
        </nav>
      </div>
    </div>
  );
}
