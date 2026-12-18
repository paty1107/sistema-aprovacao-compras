import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { estaAtrasada, type Etapa } from '@/lib/etapas';
import { formatarDataHora } from '@/lib/formatacao';

interface Props {
  etapa: Etapa;
  prazo: string | null;
  agora: Date;
}

export function PrazoSolicitacao({ etapa, prazo, agora }: Props) {
  if (!prazo) return <span aria-label="Sem prazo">—</span>;
  const atrasada = estaAtrasada(etapa, prazo, agora);
  return (
    <span className="flex flex-col items-start gap-1">
      <time dateTime={prazo}>{formatarDataHora(prazo)}</time>
      {atrasada && (
        <Badge className="gap-1 border-red-300 bg-red-100 text-red-950" variant="outline">
          <AlertTriangle className="size-3" aria-hidden="true" />
          Atrasada
        </Badge>
      )}
    </span>
  );
}
