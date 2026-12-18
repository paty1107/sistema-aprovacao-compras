import type { Metadata } from 'next';
import { LoginForm } from '@/components/login-form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Entrar' };

export default async function PaginaLogin({ searchParams }: { searchParams: Promise<{ aviso?: string }> }) {
  const { aviso } = await searchParams;
  const modoDemo = process.env.NEXT_PUBLIC_MODO_DEMO === 'true';

  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <p className="text-3xl font-semibold tracking-tight text-primary">FlowDesk</p>
          <p className="mt-1 text-sm text-muted-foreground">Aprovação de compras</p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>
              <h1 className="text-xl">Entrar</h1>
            </CardTitle>
            <CardDescription>Use seu e-mail corporativo e senha.</CardDescription>
          </CardHeader>
          <CardContent>
            <LoginForm sessaoExpirada={aviso === 'sessao-expirada'} modoDemo={modoDemo} />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
