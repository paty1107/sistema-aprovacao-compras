import { executarOperacaoCotacao } from '../../_comum';

/** Seleciona a cotação vencedora (a troca da anterior é atômica na API). */
export function POST(request: Request, { params }: { params: Promise<{ id: string; cotacaoId: string }> }) {
  return executarOperacaoCotacao(
    request, params,
    async ({ id, cotacaoId, corpo }, api) => {
      await api.requisicao(`/api/solicitacoes/${id}/cotacoes/${cotacaoId}/selecionar`, { method: 'PATCH', body: corpo });
    },
    'Não foi possível selecionar a cotação agora. Tente novamente.',
  );
}
