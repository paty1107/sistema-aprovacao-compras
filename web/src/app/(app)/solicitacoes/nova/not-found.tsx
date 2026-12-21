import { SearchX } from 'lucide-react';
import Link from 'next/link';

export default function NovaNaoEncontrada() {
  return (
    <section aria-labelledby="titulo-pagina" className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <SearchX className="size-10 text-muted-foreground" aria-hidden="true" />
      <h1 id="titulo-pagina" className="text-xl font-semibold">
        Página não encontrada
      </h1>
      <p className="text-sm text-muted-foreground">Esta página não existe ou não está disponível para o seu perfil.</p>
      <Link href="/solicitacoes" className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium hover:bg-muted">
        Voltar para a lista
      </Link>
    </section>
  );
}
