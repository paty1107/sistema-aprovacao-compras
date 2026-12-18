import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AcoesLista } from '@/components/acoes-lista';
import { SkeletonLista } from '@/components/estados-lista';
import { FiltrosSolicitacoes } from '@/components/filtros-solicitacoes';
import { ListaSolicitacoes } from '@/components/lista-solicitacoes';
import { clienteDoServidor, exigirAcesso } from '@/lib/api/servidor';
import { buscarDepartamentos } from '@/lib/api/solicitacoes';
import type { DepartamentoResumo } from '@/lib/api/tipos';
import { lerEstado, paraQuery, paraQueryFiltros } from '@/lib/filtros-lista';

export const metadata: Metadata = { title: 'Solicitações' };

export default async function PaginaSolicitacoes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const usuario = await exigirAcesso('/solicitacoes');
  const estado = lerEstado(await searchParams);

  // O filtro de departamento é opcional: se a consulta falhar, a página segue sem ele.
  let departamentos: DepartamentoResumo[] = [];
  try {
    departamentos = (await buscarDepartamentos(await clienteDoServidor())).map(({ id, nome }) => ({ id, nome }));
  } catch {
    departamentos = [];
  }

  return (
    <section aria-labelledby="titulo-pagina" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 id="titulo-pagina" className="text-2xl font-semibold tracking-tight">
          Solicitações
        </h1>
        <AcoesLista perfil={usuario.perfil} queryFiltros={paraQueryFiltros(estado)} />
      </div>

      <FiltrosSolicitacoes estado={estado} departamentos={departamentos} />

      {/* key = query: cada combinação de filtros mostra o esqueleto enquanto o servidor busca os dados. */}
      <Suspense key={paraQuery(estado)} fallback={<SkeletonLista />}>
        <ListaSolicitacoes estado={estado} />
      </Suspense>
    </section>
  );
}
