import { Skeleton } from '@/components/ui/skeleton';

export function SkeletonPainel() {
  return (
    <div role="status" aria-live="polite" aria-label="Carregando o painel" className="space-y-5">
      <span className="sr-only">Carregando o painel…</span>
      <div aria-hidden="true" className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-72 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}
