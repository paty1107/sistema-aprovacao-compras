import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { CabecalhoDetalhe } from '@/components/detalhe/cabecalho';
import { Anexos, Cotacoes, DadosGerais, Itens, LinhaDoTempo } from '@/components/detalhe/secoes';
import { ApiError, SessaoExpiradaError } from '@/lib/api/cliente';
import { clienteDoServidor, DESTINO_SESSAO_EXPIRADA, exigirAcesso } from '@/lib/api/servidor';
import { buscarSolicitacao } from '@/lib/api/solicitacoes';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

export const metadata: Metadata = { title: 'Detalhe da solicitação' };

export default async function PaginaDetalheSolicitacao({ params }: { params: Promise<{ id: string }> }) {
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

  const temAcoes = sol.acoesPermitidas.length > 0;

  return (
    // No celular a barra de ações é fixa no rodapé: o espaço extra evita que ela cubra o fim do conteúdo.
    <article aria-labelledby="titulo-pagina" className={temAcoes ? 'space-y-5 pb-28 lg:pb-0' : 'space-y-5'}>
      <CabecalhoDetalhe sol={sol} agora={new Date()} />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <DadosGerais sol={sol} />
          <Itens sol={sol} />
          <Cotacoes sol={sol} />
          <Anexos sol={sol} />
        </div>
        <div>
          <LinhaDoTempo sol={sol} />
        </div>
      </div>
    </article>
  );
}
