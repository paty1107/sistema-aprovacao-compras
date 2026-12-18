import { redirect } from 'next/navigation';
import { CardsSolicitacoes } from '@/components/cards-solicitacoes';
import { ErroLista, ListaVazia } from '@/components/estados-lista';
import { Paginacao } from '@/components/paginacao';
import { TabelaSolicitacoes } from '@/components/tabela-solicitacoes';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import { buscarSolicitacoes } from '@/lib/api/solicitacoes';
import { clienteDoServidor, DESTINO_SESSAO_EXPIRADA } from '@/lib/api/servidor';
import type { PaginaSolicitacoes } from '@/lib/api/tipos';
import { paraQuery, temFiltrosAtivos, type EstadoLista } from '@/lib/filtros-lista';

interface Props {
  estado: EstadoLista;
  /** Injetável para teste; o padrão consulta a API com o token do cookie. */
  carregar?: (estado: EstadoLista) => Promise<PaginaSolicitacoes>;
  agora?: Date;
}

async function carregarDaApi(estado: EstadoLista) {
  return buscarSolicitacoes(await clienteDoServidor(), estado);
}

/** Server Component: busca no servidor (a API aplica a visibilidade do perfil) e decide o estado da tela. */
export async function ListaSolicitacoes({ estado, carregar = carregarDaApi, agora = new Date() }: Props) {
  let pagina: PaginaSolicitacoes;
  try {
    pagina = await carregar(estado);
  } catch (erro) {
    if (erro instanceof SessaoExpiradaError) redirect(DESTINO_SESSAO_EXPIRADA);
    if (erro instanceof ErroDeRedeError) {
      return <ErroLista mensagem="O servidor não respondeu. Verifique sua conexão e tente novamente." />;
    }
    if (erro instanceof ApiError && erro.status === 422) {
      return <ErroLista mensagem="Algum filtro da URL é inválido. Limpe os filtros e tente novamente." />;
    }
    return <ErroLista mensagem="Ocorreu um erro inesperado. Tente novamente em instantes." />;
  }

  const { data, meta } = pagina;

  // Página além do fim (link antigo, filtro que reduziu o total): vai para a última existente.
  if (data.length === 0 && meta.total > 0 && estado.pagina > 1) {
    const q = paraQuery(estado, { pagina: meta.totalPages });
    redirect(q ? `/solicitacoes?${q}` : '/solicitacoes');
  }

  if (data.length === 0) return <ListaVazia filtrosAtivos={temFiltrosAtivos(estado)} />;

  return (
    <div className="space-y-4">
      <TabelaSolicitacoes linhas={data} estado={estado} total={meta.total} agora={agora} />
      <CardsSolicitacoes linhas={data} agora={agora} />
      <Paginacao estado={estado} meta={meta} />
    </div>
  );
}
