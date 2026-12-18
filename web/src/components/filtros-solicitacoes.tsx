'use client';

import { ChevronDown, FilterX, Search } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDebounce } from '@/hooks/use-debounce';
import { ETAPAS, ROTULO_ETAPA, type Etapa } from '@/lib/etapas';
import type { Perfil } from '@/lib/perfis';
import { paraQuery, temFiltrosAtivos, type EstadoLista } from '@/lib/filtros-lista';

export const ATRASO_BUSCA_MS = 300;

interface Props {
  estado: EstadoLista;
  perfil: Perfil;
  departamentos: { id: string; nome: string }[];
}

const campoBase = 'h-11 w-full rounded-md border border-input bg-card px-3 text-sm';

/**
 * Filtros controlados pela URL: cada mudança monta a nova query string e navega (router.push).
 * Quem lê a URL e busca os dados é o Server Component da página; aqui só se escreve na URL.
 */
export function FiltrosSolicitacoes({ estado, perfil, departamentos }: Props) {
  // O solicitante só enxerga as próprias solicitações: filtrar por departamento não faria sentido.
  const mostrarDepartamento = perfil !== 'SOLICITANTE';
  const router = useRouter();
  const pathname = usePathname();
  const idBase = useId();
  const [pendente, iniciarTransicao] = useTransition();

  function navegar(mudancas: Partial<EstadoLista>) {
    const q = paraQuery(estado, { ...mudancas, pagina: 1 }); // qualquer filtro novo volta à página 1
    iniciarTransicao(() => router.push(q ? `${pathname}?${q}` : pathname));
  }

  // ── busca por texto com espera (debounce) ──
  const [busca, setBusca] = useState(estado.busca ?? '');
  const buscaAtrasada = useDebounce(busca.trim(), ATRASO_BUSCA_MS);
  const ultimaBuscaNaUrl = useRef(estado.busca ?? '');

  useEffect(() => {
    // URL mudou por fora (botão voltar, link compartilhado): o campo acompanha.
    const naUrl = estado.busca ?? '';
    if (naUrl !== ultimaBuscaNaUrl.current) {
      ultimaBuscaNaUrl.current = naUrl;
      setBusca(naUrl);
    }
  }, [estado.busca]);

  useEffect(() => {
    if (buscaAtrasada === ultimaBuscaNaUrl.current) return;
    ultimaBuscaNaUrl.current = buscaAtrasada;
    navegar({ busca: buscaAtrasada || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage ao valor com espera
  }, [buscaAtrasada]);

  function alternarEtapa(etapa: Etapa, marcada: boolean) {
    const novas = marcada ? [...estado.etapa, etapa] : estado.etapa.filter((e) => e !== etapa);
    navegar({ etapa: ETAPAS.filter((e) => novas.includes(e)) });
  }

  function limpar() {
    ultimaBuscaNaUrl.current = '';
    setBusca('');
    navegar({ etapa: [], departamentoId: undefined, de: undefined, ate: undefined, atrasadas: false, acao: false, busca: undefined });
  }

  const ativos = temFiltrosAtivos(estado) || busca.trim() !== '';

  return (
    <form
      role="search"
      aria-label="Filtros de solicitações"
      aria-busy={pendente}
      onSubmit={(e) => e.preventDefault()}
      className="space-y-4 rounded-lg border bg-card p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2 lg:col-span-2">
          <Label htmlFor={`${idBase}-busca`}>Buscar</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id={`${idBase}-busca`}
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Número, título ou justificativa"
              autoComplete="off"
              className="h-11 pl-9"
            />
          </div>
        </div>

        {mostrarDepartamento && (
        <div className="space-y-2">
          <Label htmlFor={`${idBase}-depto`}>Departamento</Label>
          <select
            id={`${idBase}-depto`}
            value={estado.departamentoId ?? ''}
            onChange={(e) => navegar({ departamentoId: e.target.value || undefined })}
            className={campoBase}
          >
            <option value="">Todos</option>
            {departamentos.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nome}
              </option>
            ))}
          </select>
        </div>
        )}

        <details className="group relative space-y-2">
          <summary className="list-none">
            <span className="mb-2 block text-sm leading-none font-medium">Etapa</span>
            <span className={`${campoBase} flex cursor-pointer items-center justify-between`}>
              {estado.etapa.length === 0 ? 'Todas' : `${estado.etapa.length} selecionada${estado.etapa.length > 1 ? 's' : ''}`}
              <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            </span>
          </summary>
          <fieldset className="absolute z-20 mt-1 w-64 rounded-md border bg-popover p-3 shadow-md">
            <legend className="sr-only">Filtrar por etapa</legend>
            <ul className="space-y-1">
              {ETAPAS.map((etapa) => {
                const id = `${idBase}-etapa-${etapa}`;
                return (
                  <li key={etapa}>
                    <label htmlFor={id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-1 text-sm hover:bg-accent">
                      <input
                        id={id}
                        type="checkbox"
                        checked={estado.etapa.includes(etapa)}
                        onChange={(e) => alternarEtapa(etapa, e.target.checked)}
                        className="size-4 accent-destaque"
                      />
                      {ROTULO_ETAPA[etapa]}
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </details>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor={`${idBase}-de`}>Criada de</Label>
          <Input id={`${idBase}-de`} type="date" value={estado.de ?? ''} max={estado.ate} onChange={(e) => navegar({ de: e.target.value || undefined })} className="h-11 w-44" />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idBase}-ate`}>até</Label>
          <Input id={`${idBase}-ate`} type="date" value={estado.ate ?? ''} min={estado.de} onChange={(e) => navegar({ ate: e.target.value || undefined })} className="h-11 w-44" />
        </div>

        <label htmlFor={`${idBase}-atrasadas`} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            id={`${idBase}-atrasadas`}
            type="checkbox"
            checked={estado.atrasadas}
            onChange={(e) => navegar({ atrasadas: e.target.checked })}
            className="size-4 accent-destaque"
          />
          Somente atrasadas
        </label>

        <Button type="button" variant="outline" onClick={limpar} disabled={!ativos} className="ml-auto min-h-11">
          <FilterX aria-hidden="true" />
          Limpar filtros
        </Button>
      </div>
    </form>
  );
}
