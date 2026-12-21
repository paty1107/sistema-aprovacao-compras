import { executarOperacaoCotacao } from './_comum';

/** Registra uma cotação (perfil COMPRAS, etapa COTAÇÃO: a API confere). */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return executarOperacaoCotacao(
    request, params,
    async ({ id, corpo }, api) => {
      await api.requisicao(`/api/solicitacoes/${id}/cotacoes`, { method: 'POST', body: corpo });
    },
    'Não foi possível salvar a cotação agora. Tente novamente.',
  );
}
