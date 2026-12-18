'use client';

import { Menu } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { BotaoSair } from '@/components/botao-sair';
import { MenuLateral } from '@/components/menu-lateral';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ROTULO_PERFIL, type Perfil } from '@/lib/perfis';

interface Props {
  usuario: { nome: string; perfil: Perfil };
  children: ReactNode;
}

function Marca() {
  return <span className="text-lg font-semibold tracking-tight text-white">FlowDesk</span>;
}

export function AppShell({ usuario, children }: Props) {
  const pathname = usePathname();
  const [menuAberto, setMenuAberto] = useState(false);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Ir para o conteúdo
      </a>

      <aside className="hidden bg-sidebar p-4 lg:block">
        <div className="mb-6 px-3 pt-2">
          <Marca />
        </div>
        <MenuLateral perfil={usuario.perfil} pathname={pathname} />
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" className="size-10 lg:hidden" aria-label="Abrir menu">
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 border-none bg-sidebar p-4 text-sidebar-foreground [&>button]:text-white">
                <SheetHeader className="p-0 pb-4 pl-3">
                  <SheetTitle className="text-white">
                    <Marca />
                  </SheetTitle>
                  <SheetDescription className="sr-only">Navegação principal</SheetDescription>
                </SheetHeader>
                <MenuLateral perfil={usuario.perfil} pathname={pathname} onNavegar={() => setMenuAberto(false)} />
              </SheetContent>
            </Sheet>
            <span className="font-semibold lg:hidden">FlowDesk</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right leading-tight">
              <p className="max-w-40 truncate text-sm font-medium sm:max-w-none">{usuario.nome}</p>
              <p className="text-xs text-muted-foreground">{ROTULO_PERFIL[usuario.perfil]}</p>
            </div>
            <BotaoSair />
          </div>
        </header>

        <main id="conteudo" tabIndex={-1} className="flex-1 p-4 sm:p-6">
          {/* Alinhado à esquerda e ocupando a largura disponível, até 1280px (telas com tabelas). */}
          <div className="w-full max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
