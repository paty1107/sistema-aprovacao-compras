import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { DetalheSolicitacao } from '@/components/detalhe/detalhe-solicitacao';
import { ApiError, SessaoExpiradaError } from '@/lib/api/cliente';
import { clienteDoServidor, DESTINO_SESSAO_EXPIRADA, exigirAcesso } from '@/lib/api/servidor';
import { buscarSolicitacao } from '@/lib/api/solicitacoes';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

export const metadata: Metadata = { title: 'Detalhe da solicitação' };

export default async function PaginaDetalheSolicitacao({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ aviso?: string }> }) {
  await exigirAcesso('/solicitacoes');
  const { id } = await params;

  let sol: SolicitacaoDetalhe | null = null;
  try {
    sol = await buscarSolicitacao(await clienteDoServidor(), id);
  } catch (erro) {
    if (erro instanceof SessaoExpiradaError) redirect(DESTINO_SESSAO_EXPIRADA);
    // Inexistente, id inválido ou fora da visibilidade do perfil: a API responde 404 nos três casos.
    if (!(erro instanceof ApiError && erro.status === 404)) throw erro; // outros erros caem no error.tsx
  }
  if (!sol) notFound();

  const { aviso } = (await searchParams) ?? {};
  return <DetalheSolicitacao inicial={sol} agoraIso={new Date().toISOString()} avisoInicial={aviso} />;
}
