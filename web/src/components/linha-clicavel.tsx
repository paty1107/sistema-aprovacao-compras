'use client';

import { useRouter } from 'next/navigation';
import type { ComponentProps, MouseEvent } from 'react';
import { TableRow } from '@/components/ui/table';

/**
 * Linha inteira clicável para quem usa mouse/toque. Para teclado e leitores de tela
 * existe um link real na célula do título (a linha em si não é focável).
 */
export function LinhaClicavel({ href, onClick, ...props }: { href: string } & ComponentProps<typeof TableRow>) {
  const router = useRouter();
  function aoClicar(evento: MouseEvent<HTMLTableRowElement>) {
    onClick?.(evento);
    if ((evento.target as HTMLElement).closest('a,button,input,select')) return; // o próprio link cuida
    router.push(href);
  }
  return <TableRow {...props} onClick={aoClicar} className="cursor-pointer" />;
}
