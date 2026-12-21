import { redirect } from 'next/navigation';
import { ErroLista } from '@/components/estados-lista';
import { ListaCotacoesPendentes } from '@/components/lista-cotacoes-pendentes';
import Link from 'next/link';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import { clienteDoServidor, DESTINO_SESSAO_EXPIRADA } from '@/lib/api/servidor';
import { buscarSolicitacoes } from '@/lib/api/solicitacoes';
import type { PaginaSolicitacoes } from '@/lib/api/tipos';
import { ESTADO_PADRAO, type EstadoLista } from '@/lib/filtros-lista';

/** Estado fixo da fila: só COTAÇÃO, prazo mais curto primeiro (a API ordena e aplica a visibilidade do perfil). */
export const ESTADO_FILA_COTACOES = (pagina: number): EstadoLista => ({
  ...ESTADO_PADRAO, etapa: ['COTACAO'], ordenarPor: 'prazoEtapaAtual', ordem: 'asc', pagina, itens: 20,
});

interface Props {
  pagina: number;
  carregar?: (estado: EstadoLista) => Promise<PaginaSolicitacoes>;
  agora?: Date;
}

async function carregarDaApi(estado: EstadoLista) {
  return buscarSolicitacoes(await clienteDoServidor(), estado);
}

export async function CotacoesPendentes({ pagina, carregar = carregarDaApi, agora = new Date() }: Props) {
  const estado = ESTADO_FILA_COTACOES(pagina);
  let resultado: PaginaSolicitacoes;
  try {
    resultado = await carregar(estado);
  } catch (erro) {
    if (erro instanceof SessaoExpiradaError) redirect(DESTINO_SESSAO_EXPIRADA);
    if (erro instanceof ErroDeRedeError) return <ErroLista mensagem="O servidor não respondeu. Verifique sua conexão e tente novamente." />;
    if (erro instanceof ApiError) return <ErroLista mensagem="Não foi possível carregar as cotações pendentes. Tente novamente em instantes." />;
    return <ErroLista mensagem="Ocorreu um erro inesperado. Tente novamente em instantes." />;
  }
  const { data, meta } = resultado;
  if (data.length === 0 && meta.total > 0 && pagina > 1) redirect(meta.totalPages > 1 ? `/cotacoes?pagina=${meta.totalPages}` : '/cotacoes');
  if (data.length === 0) {
    return (
      <div role="status" className="rounded-lg border border-dashed bg-card p-8 text-center">
        <p className="font-medium">Nenhuma solicitação aguardando cotação.</p>
        <p className="mt-1 text-sm text-muted-foreground">Quando o gestor aprovar uma solicitação, ela aparece aqui.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {meta.total} {meta.total === 1 ? 'solicitação em cotação' : 'solicitações em cotação'}, as de prazo mais curto primeiro.
      </p>
      <ListaCotacoesPendentes linhas={data} agora={agora} />
      {meta.totalPages > 1 && (
        <nav aria-label="Paginação" className="flex items-center justify-between gap-3 text-sm">
          {meta.page > 1 ? (
            <Link href={meta.page === 2 ? '/cotacoes' : `/cotacoes?pagina=${meta.page - 1}`} className="inline-flex min-h-10 items-center rounded-md border bg-card px-3 font-medium hover:bg-accent">
              Anterior
            </Link>
          ) : <span />}
          <span className="text-muted-foreground">Página {meta.page} de {meta.totalPages}</span>
          {meta.page < meta.totalPages ? (
            <Link href={`/cotacoes?pagina=${meta.page + 1}`} className="inline-flex min-h-10 items-center rounded-md border bg-card px-3 font-medium hover:bg-accent">
              Próxima
            </Link>
          ) : <span />}
        </nav>
      )}
    </div>
  );
}
