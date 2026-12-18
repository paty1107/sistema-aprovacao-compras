import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AcoesLista } from '@/components/acoes-lista';
import { SkeletonLista } from '@/components/estados-lista';
import { FiltrosSolicitacoes } from '@/components/filtros-solicitacoes';
import { ListaSolicitacoes } from '@/components/lista-solicitacoes';
import { clienteDoServidor, exigirAcesso } from '@/lib/api/servidor';
import { AtalhoAguardando } from '@/components/atalho-aguardando';
import { buscarDepartamentos, contarAguardandoAcao } from '@/lib/api/solicitacoes';
import type { DepartamentoResumo } from '@/lib/api/tipos';
import { perfilVeVariosDepartamentos } from '@/lib/perfis';
import { lerEstado, paraQuery, paraQueryFiltros } from '@/lib/filtros-lista';

export const metadata: Metadata = { title: 'Solicitações' };

export default async function PaginaSolicitacoes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const usuario = await exigirAcesso('/solicitacoes');
  const lido = lerEstado(await searchParams);
  // Solicitante e gestor não têm filtro de departamento (nem pela URL): só veem um departamento.
  const comDepartamentos = perfilVeVariosDepartamentos(usuario.perfil);
  const estado = comDepartamentos ? lido : { ...lido, departamentoId: undefined };
  const cliente = await clienteDoServidor();
  const comAtalho = usuario.perfil !== 'ADMIN'; // administrador não tem ação pendente por etapa

  // O filtro de departamento é opcional: se a consulta falhar, a página segue sem ele.
  const [departamentos, aguardando] = await Promise.all([
    !comDepartamentos
      ? Promise.resolve<DepartamentoResumo[]>([])
      : buscarDepartamentos(cliente).then((ds) => ds.map(({ id, nome }) => ({ id, nome }))).catch((): DepartamentoResumo[] => []),
    comAtalho ? contarAguardandoAcao(cliente).catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <section aria-labelledby="titulo-pagina" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 id="titulo-pagina" className="text-2xl font-semibold tracking-tight">
          Solicitações
        </h1>
        <AcoesLista perfil={usuario.perfil} queryFiltros={paraQueryFiltros(estado)} />
      </div>

      {comAtalho && <AtalhoAguardando estado={estado} quantidade={aguardando} />}

      <FiltrosSolicitacoes estado={estado} perfil={usuario.perfil} departamentos={departamentos} />

      {/* key = query: cada combinação de filtros mostra o esqueleto enquanto o servidor busca os dados. */}
      <Suspense key={paraQuery(estado)} fallback={<SkeletonLista />}>
        <ListaSolicitacoes estado={estado} />
      </Suspense>
    </section>
  );
}
