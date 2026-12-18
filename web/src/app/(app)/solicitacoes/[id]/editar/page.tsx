import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PlaceholderPagina } from '@/components/placeholder-pagina';
import { exigirAcesso } from '@/lib/api/servidor';

export const metadata: Metadata = { title: 'Editar solicitação' };

export default async function PaginaEditarSolicitacao({ params }: { params: Promise<{ id: string }> }) {
  await exigirAcesso('/solicitacoes');
  const { id } = await params;
  return (
    <div className="space-y-4">
      <Link href={`/solicitacoes/${id}`} className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-destaque hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar para a solicitação
      </Link>
      <PlaceholderPagina titulo="Editar solicitação" descricao="Aqui ficará o formulário de edição com itens e anexos (etapa 11d)." />
    </div>
  );
}
