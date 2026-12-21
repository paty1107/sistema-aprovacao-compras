import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CotacoesPendentes } from '@/components/cotacoes-pendentes';
import { SkeletonLista } from '@/components/estados-lista';
import { exigirAcesso } from '@/lib/api/servidor';

export const metadata: Metadata = { title: 'Cotações' };

export default async function PaginaCotacoes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAcesso('/cotacoes');
  const bruto = (await searchParams)['pagina'];
  const pagina = Math.max(1, Number.parseInt((Array.isArray(bruto) ? bruto[0] : bruto) ?? '', 10) || 1);

  return (
    <section aria-labelledby="titulo-pagina" className="space-y-5">
      <div className="space-y-1">
        <h1 id="titulo-pagina" className="text-2xl font-semibold tracking-tight">
          Cotações
        </h1>
        <p className="text-sm text-muted-foreground">Solicitações aguardando cotação. Abra uma para registrar as cotações e selecionar a vencedora.</p>
      </div>
      <Suspense key={pagina} fallback={<SkeletonLista />}>
        <CotacoesPendentes pagina={pagina} />
      </Suspense>
    </section>
  );
}
