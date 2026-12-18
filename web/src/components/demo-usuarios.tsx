'use client';

import { ROTULO_PERFIL, type Perfil } from '@/lib/perfis';

export const SENHA_DEMO = 'Seed@123';

export const USUARIOS_DEMO: { email: string; perfil: Perfil; nome: string }[] = [
  { email: 'alice@flowdesk.local', perfil: 'SOLICITANTE', nome: 'Alice' },
  { email: 'bob@flowdesk.local', perfil: 'GESTOR', nome: 'Bob' },
  { email: 'carol@flowdesk.local', perfil: 'COMPRAS', nome: 'Carol' },
  { email: 'dan@flowdesk.local', perfil: 'FINANCEIRO', nome: 'Dan' },
  { email: 'admin@flowdesk.local', perfil: 'ADMIN', nome: 'Admin' },
];

interface Props {
  onSelecionar: (email: string, senha: string) => void;
}

export function DemoUsuarios({ onSelecionar }: Props) {
  return (
    <section aria-labelledby="titulo-demo" className="rounded-lg border border-dashed border-input bg-muted/50 p-4">
      <h2 id="titulo-demo" className="text-sm font-semibold">
        Usuários de demonstração
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Clique em um perfil para preencher o formulário. Senha: <code className="font-mono">{SENHA_DEMO}</code>
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {USUARIOS_DEMO.map((u) => (
          <li key={u.email}>
            <button
              type="button"
              onClick={() => onSelecionar(u.email, SENHA_DEMO)}
              className="flex min-h-11 w-full flex-col rounded-md border bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="font-medium">{ROTULO_PERFIL[u.perfil]}</span>
              <span className="text-xs text-muted-foreground">{u.email}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
