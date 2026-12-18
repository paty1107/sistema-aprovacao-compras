import { BellRing } from 'lucide-react';
import Link from 'next/link';
import { paraQuery, type EstadoLista } from '@/lib/filtros-lista';
import { cn } from '@/lib/utils';

interface Props {
  estado: EstadoLista;
  /** Quantidade que aguarda a ação do usuário; null quando não foi possível consultar. */
  quantidade: number | null;
}

/**
 * Atalho "Aguardando minha ação": liga/desliga o recorte que a API calcula por perfil.
 * Ao ligar, a etapa escolhida à mão é descartada (o atalho já define a etapa); os demais filtros ficam.
 */
export function AtalhoAguardando({ estado, quantidade }: Props) {
  const ativo = estado.acao;
  const q = paraQuery(estado, ativo ? { acao: false, pagina: 1 } : { acao: true, etapa: [], pagina: 1 });
  return (
    <Link
      href={q ? `/solicitacoes?${q}` : '/solicitacoes'}
      aria-current={ativo ? 'true' : undefined}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-md border px-4 text-sm font-medium transition-colors',
        ativo ? 'border-destaque bg-destaque text-destaque-foreground hover:bg-destaque-hover' : 'bg-card hover:bg-accent',
      )}
    >
      <BellRing className="size-4" aria-hidden="true" />
      Aguardando minha ação
      {quantidade !== null && (
        <span
          className={cn(
            'min-w-6 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums',
            ativo ? 'bg-white/25 text-destaque-foreground' : 'bg-destaque text-destaque-foreground',
          )}
        >
          <span className="sr-only">: </span>
          {quantidade}
        </span>
      )}
    </Link>
  );
}
