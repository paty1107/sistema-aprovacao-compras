import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PainelConteudo } from '@/components/painel/painel-conteudo';
import { SeletorPeriodo } from '@/components/painel/seletor-periodo';
import { SkeletonPainel } from '@/components/painel/skeleton-painel';
import { exigirAcesso } from '@/lib/api/servidor';
import { lerPeriodo, paraQueryPeriodo } from '@/lib/painel';

export const metadata: Metadata = { title: 'Painel' };

export default async function PaginaPainel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAcesso('/painel');
  const agora = new Date();
  const periodo = lerPeriodo(await searchParams, agora);

  return (
    <section aria-labelledby="titulo-pagina" className="space-y-5">
      <h1 id="titulo-pagina" className="text-2xl font-semibold tracking-tight">
        Painel
      </h1>
      <SeletorPeriodo periodo={periodo} agora={agora} />
      {/* key = período: cada mudança de filtro mostra o esqueleto enquanto o servidor busca. */}
      <Suspense key={`${periodo.de}|${periodo.ate}|${paraQueryPeriodo(periodo)}`} fallback={<SkeletonPainel />}>
        <PainelConteudo periodo={periodo} />
      </Suspense>
    </section>
  );
}
