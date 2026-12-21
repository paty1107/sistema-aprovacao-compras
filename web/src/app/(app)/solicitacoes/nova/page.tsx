import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FormularioSolicitacao } from '@/components/formulario/formulario-solicitacao';
import { exigirAcesso } from '@/lib/api/servidor';

export const metadata: Metadata = { title: 'Nova solicitação' };

export default async function PaginaNovaSolicitacao() {
  const usuario = await exigirAcesso('/solicitacoes');
  // Só o solicitante cria solicitações (a API também recusa). Para os demais a página "não existe": 404.
  if (usuario.perfil !== 'SOLICITANTE') notFound();
  return <FormularioSolicitacao />;
}
