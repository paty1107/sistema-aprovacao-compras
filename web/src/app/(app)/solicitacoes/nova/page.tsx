import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PlaceholderPagina } from '@/components/placeholder-pagina';
import { exigirAcesso } from '@/lib/api/servidor';

export const metadata: Metadata = { title: 'Nova solicitação' };

export default async function PaginaNovaSolicitacao() {
  await exigirAcesso('/solicitacoes/nova'); // só SOLICITANTE (regra em lib/perfis.ts)
  return (
    <div className="space-y-4">
      <Link href="/solicitacoes" className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-destaque hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar para a lista
      </Link>
      <PlaceholderPagina titulo="Nova solicitação" descricao="Aqui ficará o formulário de criação com itens e anexos (etapa 11d)." />
    </div>
  );
}
