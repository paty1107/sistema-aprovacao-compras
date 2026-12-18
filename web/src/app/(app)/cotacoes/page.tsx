import type { Metadata } from 'next';
import { PlaceholderPagina } from '@/components/placeholder-pagina';
import { exigirAcesso } from '@/lib/api/servidor';

export const metadata: Metadata = { title: 'Cotações' };

export default async function PaginaCotacoes() {
  await exigirAcesso('/cotacoes');
  return <PlaceholderPagina titulo="Cotações" descricao="Aqui ficará a tela de cotações do perfil Compras (etapa 11e)." />;
}
