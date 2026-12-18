import { Plus } from 'lucide-react';
import Link from 'next/link';
import { BotaoExportar } from '@/components/botao-exportar';
import { buttonVariants } from '@/components/ui/button';
import type { Perfil } from '@/lib/perfis';
import { cn } from '@/lib/utils';

interface Props {
  perfil: Perfil;
  /** Query string dos filtros atuais (sem página/ordenação), repassada à exportação. */
  queryFiltros: string;
}

export function AcoesLista({ perfil, queryFiltros }: Props) {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <BotaoExportar query={queryFiltros} />
      {perfil === 'SOLICITANTE' && (
        <Link href="/solicitacoes/nova" className={cn(buttonVariants(), 'min-h-11')}>
          <Plus aria-hidden="true" />
          Nova solicitação
        </Link>
      )}
    </div>
  );
}
