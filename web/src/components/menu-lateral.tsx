import { ClipboardList, LayoutDashboard, Receipt, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { itensDoMenu, type ItemMenu, type Perfil } from '@/lib/perfis';

const ICONES: Record<ItemMenu['icone'], LucideIcon> = {
  solicitacoes: ClipboardList,
  cotacoes: Receipt,
  painel: LayoutDashboard,
};

interface Props {
  perfil: Perfil;
  pathname: string;
  onNavegar?: () => void;
}

/** Mostra apenas os itens permitidos ao perfil (a mesma lista usada pelo proxy). */
export function MenuLateral({ perfil, pathname, onNavegar }: Props) {
  return (
    <nav aria-label="Menu principal">
      <ul className="space-y-1">
        {itensDoMenu(perfil).map((item) => {
          const Icone = ICONES[item.icone];
          const ativo = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={onNavegar}
                aria-current={ativo ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
                  ativo
                    ? 'bg-destaque text-destaque-foreground'
                    : 'text-sidebar-foreground/85 hover:bg-white/10 hover:text-white',
                )}
              >
                <Icone className="size-5 shrink-0" aria-hidden="true" />
                {item.rotulo}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
