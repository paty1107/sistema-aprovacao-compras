export function PlaceholderPagina({ titulo, descricao }: { titulo: string; descricao: string }) {
  return (
    <section aria-labelledby="titulo-pagina" className="mx-auto max-w-3xl">
      <h1 id="titulo-pagina" className="text-2xl font-semibold tracking-tight">
        {titulo}
      </h1>
      <div className="mt-6 rounded-lg border border-dashed bg-card p-8 text-center">
        <p className="text-muted-foreground">{descricao}</p>
      </div>
    </section>
  );
}
