import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { obterUsuario } from '@/lib/api/servidor';

// Sempre renderizado por requisição: depende do cookie de sessão.
export const dynamic = 'force-dynamic';

export default async function LayoutAutenticado({ children }: { children: ReactNode }) {
  const usuario = await obterUsuario();
  return <AppShell usuario={{ nome: usuario.nome, perfil: usuario.perfil }}>{children}</AppShell>;
}
