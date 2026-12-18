import { formatarMoeda } from '@/lib/formatacao';

/** Mostra o valor cotado quando existe; senão o estimado (com o rótulo dizendo qual é). */
export function ValorSolicitacao({ valorCotado, valorEstimado }: { valorCotado: number | null; valorEstimado: number }) {
  const cotado = valorCotado !== null;
  return (
    <span className="flex flex-col">
      <span className="font-medium tabular-nums">{formatarMoeda(cotado ? valorCotado : valorEstimado)}</span>
      <span className="text-xs text-muted-foreground">{cotado ? 'cotado' : 'estimado'}</span>
    </span>
  );
}
