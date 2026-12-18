'use client';

import { Button } from '@/components/ui/button';

export default function ErroDoApp({ reset }: { error: Error; reset: () => void }) {
  return (
    <section role="alert" className="mx-auto max-w-md rounded-lg border bg-card p-6 text-center">
      <h1 className="text-lg font-semibold">Não foi possível carregar esta página</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        O servidor não respondeu. Verifique sua conexão e tente novamente.
      </p>
      <Button className="mt-4" onClick={reset}>
        Tentar novamente
      </Button>
    </section>
  );
}
