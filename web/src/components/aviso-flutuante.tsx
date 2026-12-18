'use client';

import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { useEffect } from 'react';
import { cn } from '@/lib/utils';

export interface Aviso {
  tipo: 'sucesso' | 'erro';
  texto: string;
}

export const TEMPO_AVISO_SUCESSO_MS = 6000;

function Cartao({ aviso, aoFechar }: { aviso: Aviso; aoFechar: () => void }) {
  const sucesso = aviso.tipo === 'sucesso';
  return (
    <div
      className={cn(
        'pointer-events-auto flex items-start gap-2 rounded-md border p-3 text-sm shadow-lg',
        sucesso ? 'border-green-300 bg-green-50 text-green-950' : 'border-red-300 bg-red-50 text-red-950',
      )}
    >
      {sucesso ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
      <p className="flex-1">{aviso.texto}</p>
      <button type="button" onClick={aoFechar} className="-m-1 rounded p-1 hover:bg-black/10" aria-label="Fechar aviso">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Toast: flutua num canto da tela e NÃO desloca o layout (posição fixa).
 * As duas regiões ao vivo ficam sempre no DOM, vazias; o leitor de tela anuncia o texto quando ele entra.
 * Sucesso some sozinho; erro fica até ser fechado (o usuário precisa ler e agir).
 */
export function AvisoFlutuante({ aviso, aoFechar }: { aviso: Aviso | null; aoFechar: () => void }) {
  useEffect(() => {
    if (aviso?.tipo !== 'sucesso') return;
    const id = setTimeout(aoFechar, TEMPO_AVISO_SUCESSO_MS);
    return () => clearTimeout(id);
  }, [aviso, aoFechar]);

  return (
    // Celular: acima da barra de ações fixa. Desktop: canto inferior direito.
    <div className="pointer-events-none fixed inset-x-3 bottom-24 z-50 space-y-2 lg:inset-x-auto lg:right-6 lg:bottom-6 lg:w-96">
      <div role="status" aria-live="polite" aria-atomic="true">
        {aviso?.tipo === 'sucesso' && <Cartao aviso={aviso} aoFechar={aoFechar} />}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true">
        {aviso?.tipo === 'erro' && <Cartao aviso={aviso} aoFechar={aoFechar} />}
      </div>
    </div>
  );
}
