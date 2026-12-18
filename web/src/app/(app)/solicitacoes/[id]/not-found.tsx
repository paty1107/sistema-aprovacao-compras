import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function SolicitacaoNaoEncontrada() {
  return (
    <section aria-labelledby="titulo-pagina" className="rounded-lg border border-dashed bg-card p-8 text-center">
      <SearchX className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
      <h1 id="titulo-pagina" className="mt-3 text-xl font-semibold">
        Solicitação não encontrada
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Ela não existe ou você não tem permissão para vê-la. Confira o link ou volte para a lista.
      </p>
      <Link href="/solicitacoes" className={cn(buttonVariants(), 'mt-4 min-h-11')}>
        Voltar para a lista
      </Link>
    </section>
  );
}
