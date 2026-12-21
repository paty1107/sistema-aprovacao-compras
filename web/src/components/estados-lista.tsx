'use client';

import { AlertCircle, SearchX } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { buttonVariants, Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export function SkeletonLista() {
  return (
    <div role="status" aria-live="polite" aria-label="Carregando solicitações" className="space-y-3">
      <span className="sr-only">Carregando solicitações…</span>
      <div aria-hidden="true" className="space-y-3">
        <Skeleton className="h-11 w-full" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </div>
  );
}

export function ListaVazia({ filtrosAtivos }: { filtrosAtivos: boolean }) {
  return (
    <div role="status" className="rounded-lg border border-dashed bg-card p-8 text-center">
      <SearchX className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-semibold">Nenhuma solicitação encontrada</h2>
      {filtrosAtivos ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">Nenhum resultado para os filtros aplicados. Tente remover algum filtro ou limpar todos.</p>
          <Link href="/solicitacoes" className={cn(buttonVariants({ variant: 'outline' }), 'mt-4 min-h-11')}>
            Limpar filtros
          </Link>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">Ainda não há solicitações para exibir.</p>
      )}
    </div>
  );
}

export function ErroLista({ mensagem, titulo = 'Não foi possível carregar as solicitações' }: { mensagem: string; titulo?: string }) {
  const router = useRouter();
  return (
    <div role="alert" className="rounded-lg border border-destructive/40 bg-card p-8 text-center">
      <AlertCircle className="mx-auto size-8 text-destructive" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-semibold">{titulo}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{mensagem}</p>
      <Button type="button" className="mt-4 min-h-11" onClick={() => router.refresh()}>
        Tentar novamente
      </Button>
    </div>
  );
}
