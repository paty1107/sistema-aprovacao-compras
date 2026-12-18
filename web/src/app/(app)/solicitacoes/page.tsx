import type { Metadata } from 'next';
import { PlaceholderPagina } from '@/components/placeholder-pagina';
import { exigirAcesso } from '@/lib/api/servidor';

export const metadata: Metadata = { title: 'Solicitações' };

export default async function PaginaSolicitacoes() {
  await exigirAcesso('/solicitacoes');
  return <PlaceholderPagina titulo="Solicitações" descricao="Aqui ficará a lista de solicitações, com filtros e paginação (etapa 11b)." />;
}
