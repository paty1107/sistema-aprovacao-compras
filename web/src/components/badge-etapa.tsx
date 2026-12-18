import { Badge } from '@/components/ui/badge';
import { ROTULO_ETAPA, type Etapa } from '@/lib/etapas';
import { cn } from '@/lib/utils';

/** Cor + texto (nunca só cor). Pares 100/900 garantem contraste acima de 7:1. */
const ESTILO: Record<Etapa, string> = {
  RASCUNHO: 'bg-slate-100 text-slate-900 border-slate-300',
  APROVACAO_GESTOR: 'bg-amber-100 text-amber-950 border-amber-300',
  COTACAO: 'bg-sky-100 text-sky-950 border-sky-300',
  APROVACAO_FINANCEIRA: 'bg-violet-100 text-violet-950 border-violet-300',
  CONCLUIDA: 'bg-green-100 text-green-950 border-green-300',
  REPROVADA: 'bg-red-100 text-red-950 border-red-300',
  CANCELADA: 'bg-zinc-200 text-zinc-900 border-zinc-400',
};

export function BadgeEtapa({ etapa, className }: { etapa: Etapa; className?: string }) {
  return (
    <Badge variant="outline" className={cn('whitespace-nowrap font-medium', ESTILO[etapa], className)} data-etapa={etapa}>
      {ROTULO_ETAPA[etapa]}
    </Badge>
  );
}
