import { Undo2 } from 'lucide-react';
import { BadgeEtapa } from '@/components/badge-etapa';
import { Badge } from '@/components/ui/badge';
import type { Etapa } from '@/lib/etapas';
import { cn } from '@/lib/utils';

/** Badge da etapa e, quando a solicitação voltou ao rascunho por devolução do gestor, o rótulo "Devolvida". */
export function EtapaComRotulo({ etapa, devolvida, className }: { etapa: Etapa; devolvida: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      <BadgeEtapa etapa={etapa} />
      {devolvida && (
        <Badge variant="outline" className="gap-1 border-orange-300 bg-orange-100 whitespace-nowrap text-orange-950">
          <Undo2 className="size-3" aria-hidden="true" />
          Devolvida
        </Badge>
      )}
    </span>
  );
}
