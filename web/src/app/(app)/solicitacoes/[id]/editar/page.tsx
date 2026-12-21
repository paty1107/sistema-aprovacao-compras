import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { FormularioSolicitacao } from '@/components/formulario/formulario-solicitacao';
import { ApiError, SessaoExpiradaError } from '@/lib/api/cliente';
import { clienteDoServidor, DESTINO_SESSAO_EXPIRADA, exigirAcesso } from '@/lib/api/servidor';
import { buscarSolicitacao } from '@/lib/api/solicitacoes';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

export const metadata: Metadata = { title: 'Editar solicitação' };

/**
 * Edição: só o solicitante dono, e só em rascunho (inclusive devolvida). Quem decide é a API, por `acoesPermitidas`
 * (a ação EDITAR); sem ela, a página responde 404, o mesmo de uma solicitação que a pessoa nem enxerga.
 */
export default async function PaginaEditarSolicitacao({ params }: { params: Promise<{ id: string }> }) {
  await exigirAcesso('/solicitacoes');
  const { id } = await params;
  let sol: SolicitacaoDetalhe | null = null;
  try {
    sol = await buscarSolicitacao(await clienteDoServidor(), id);
  } catch (erro) {
    if (erro instanceof SessaoExpiradaError) redirect(DESTINO_SESSAO_EXPIRADA);
    if (!(erro instanceof ApiError && erro.status === 404)) throw erro;
  }
  if (!sol || !sol.acoesPermitidas.includes('EDITAR')) notFound();
  return <FormularioSolicitacao inicial={sol} />;
}
