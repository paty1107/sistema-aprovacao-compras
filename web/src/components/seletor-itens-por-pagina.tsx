'use client';

import { useRouter } from 'next/navigation';
import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { OPCOES_POR_PAGINA, paraQuery, type EstadoLista } from '@/lib/filtros-lista';

export function SeletorItensPorPagina({ estado }: { estado: EstadoLista }) {
  const router = useRouter();
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-sm font-normal text-muted-foreground">
        Itens por página
      </Label>
      <select
        id={id}
        value={estado.itens}
        onChange={(e) => {
          const q = paraQuery(estado, { itens: Number(e.target.value), pagina: 1 });
          router.push(q ? `/solicitacoes?${q}` : '/solicitacoes');
        }}
        className="h-10 rounded-md border border-input bg-card px-2 text-sm"
      >
        {OPCOES_POR_PAGINA.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}
