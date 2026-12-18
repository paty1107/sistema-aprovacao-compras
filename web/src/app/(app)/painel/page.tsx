import type { Metadata } from 'next';
import { PlaceholderPagina } from '@/components/placeholder-pagina';
import { exigirAcesso } from '@/lib/api/servidor';

export const metadata: Metadata = { title: 'Painel' };

export default async function PaginaPainel() {
  await exigirAcesso('/painel');
  return <PlaceholderPagina titulo="Painel" descricao="Aqui ficarão os indicadores e gráficos (etapa 11f)." />;
}
