import { CircleCheck } from 'lucide-react';
import { compararCotacoes, estimadoDosItens, type ComparativoCotacao } from '@flowdesk/contrato';
import { Badge } from '@/components/ui/badge';
import type { CotacaoDetalhe, SolicitacaoDetalhe } from '@/lib/api/tipos';
import { formatarCentavos } from '@/lib/formulario';
import { formatarMoeda } from '@/lib/formatacao';
import { cn } from '@/lib/utils';

/** "−R$ 905,00 (−4,75%)": diferença para o valor estimado, calculada em centavos. */
export function textoDiferenca(c: ComparativoCotacao): string | null {
  if (c.diferencaCentavos === null) return null;
  if (c.diferencaCentavos === 0n) return 'Igual ao estimado';
  const abaixo = c.diferencaCentavos < 0n;
  const valor = formatarCentavos(abaixo ? -c.diferencaCentavos : c.diferencaCentavos);
  const pct = c.diferencaPercentual === null ? '' : ` (${abaixo ? '−' : '+'}${Math.abs(c.diferencaPercentual).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%)`;
  return `${abaixo ? '−' : '+'}${valor}${pct} ${abaixo ? 'abaixo' : 'acima'} do estimado`;
}

interface Props {
  sol: Pick<SolicitacaoDetalhe, 'itens' | 'cotacoes'>;
  /** Botões de cada cotação (só para quem gerencia). */
  acoes?: (cotacao: CotacaoDetalhe) => React.ReactNode;
}

/**
 * Cotações lado a lado, com o comparativo: destaca o MENOR VALOR e o MENOR PRAZO (a informação não depende só de cor:
 * há selo com texto) e mostra a diferença de cada uma para o valor estimado da solicitação.
 */
export function ListaCotacoes({ sol, acoes }: Props) {
  const estimado = estimadoDosItens(sol.itens);
  const comparativo = new Map(compararCotacoes(sol.cotacoes, estimado).map((c) => [c.id, c]));
  const comparar = sol.cotacoes.length > 1;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Valor estimado da solicitação: <strong className="tabular-nums text-foreground">{formatarCentavos(estimado)}</strong>
      </p>
      <ul className="space-y-3">
        {sol.cotacoes.map((c) => {
          const cmp = comparativo.get(c.id);
          const diferenca = cmp ? textoDiferenca(cmp) : null;
          return (
            <li
              key={c.id}
              className={cn('rounded-md border p-3', c.selecionada && 'border-2 border-destaque bg-destaque/5')}
              aria-label={c.selecionada ? `${c.fornecedor} (cotação selecionada)` : undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium break-words">{c.fornecedor}</p>
                <div className="flex flex-wrap gap-1.5">
                  {c.selecionada && (
                    <Badge className="gap-1 bg-destaque text-destaque-foreground">
                      <CircleCheck className="size-3" aria-hidden="true" />
                      Selecionada
                    </Badge>
                  )}
                  {comparar && cmp?.menorValor && <Badge variant="outline" className="border-emerald-400 bg-emerald-50 text-emerald-950">Menor valor</Badge>}
                  {comparar && cmp?.menorPrazo && <Badge variant="outline" className="border-sky-400 bg-sky-50 text-sky-950">Menor prazo</Badge>}
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Valor total</dt>
                  <dd className="font-semibold tabular-nums">{formatarMoeda(Number(c.valorTotal))}</dd>
                  {diferenca && <dd className="text-xs text-muted-foreground">{diferenca}</dd>}
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Prazo de entrega</dt>
                  <dd>
                    {c.prazoEntregaDias} {c.prazoEntregaDias === 1 ? 'dia' : 'dias'}
                  </dd>
                </div>
                {c.observacao && (
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Observação</dt>
                    <dd className="break-words">{c.observacao}</dd>
                  </div>
                )}
              </dl>
              {acoes && <div className="mt-3 flex flex-wrap gap-2">{acoes(c)}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
