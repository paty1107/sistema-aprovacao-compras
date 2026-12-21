import { executarOperacaoCotacao } from '../_comum';

type Params = { params: Promise<{ id: string; cotacaoId: string }> };

export function PATCH(request: Request, { params }: Params) {
  return executarOperacaoCotacao(
    request, params,
    async ({ id, cotacaoId, corpo }, api) => {
      await api.requisicao(`/api/solicitacoes/${id}/cotacoes/${cotacaoId}`, { method: 'PATCH', body: corpo });
    },
    'Não foi possível salvar a cotação agora. Tente novamente.',
  );
}

export function DELETE(request: Request, { params }: Params) {
  return executarOperacaoCotacao(
    request, params,
    async ({ id, cotacaoId, corpo }, api) => {
      await api.requisicao(`/api/solicitacoes/${id}/cotacoes/${cotacaoId}`, { method: 'DELETE', body: corpo });
    },
    'Não foi possível remover a cotação agora. Tente novamente.',
  );
}
