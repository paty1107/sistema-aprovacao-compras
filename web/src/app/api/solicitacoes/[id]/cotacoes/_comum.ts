import { NextResponse } from 'next/server';
import { criarClienteApi } from '@/lib/api/cliente';
import { REGEX_UUID, respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';
import { origemConfiavel } from '@/lib/origem';

interface Contexto {
  id: string;
  cotacaoId?: string;
  corpo: Record<string, unknown>;
  token: string;
}

/**
 * Esqueleto comum dos handlers de cotação: confere a Origin (CSRF), lê o JWT do cookie, valida os ids e o formato
 * do corpo. A validação de verdade (campos, mensagens, permissão, etapa, versão) é da API: o BFF só repassa.
 * Depois da operação devolve o DETALHE atualizado (novas cotações, versão e ações), para a tela trocar na hora.
 */
export async function executarOperacaoCotacao(
  request: Request,
  params: Promise<{ id: string; cotacaoId?: string }>,
  operacao: (c: Contexto, api: ReturnType<typeof criarClienteApi>) => Promise<void>,
  mensagemFalha: string,
): Promise<Response> {
  if (!origemConfiavel(request)) return respostaDeErro(403, 'Origem não permitida.', 'ORIGEM_NAO_PERMITIDA');
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');

  const { id, cotacaoId } = await params;
  if (!REGEX_UUID.test(id) || (cotacaoId !== undefined && !REGEX_UUID.test(cotacaoId))) {
    return respostaDeErro(404, 'Cotação não encontrada.', 'NAO_ENCONTRADO');
  }
  const bruto: unknown = await request.json().catch(() => ({}));
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return respostaDeErro(422, 'Dados inválidos.', 'VALIDACAO');

  const api = criarClienteApi({ baseUrl: URL_API, token });
  try {
    await operacao({ id, cotacaoId, corpo: bruto as Record<string, unknown>, token }, api);
    const detalhe = await api.requisicao<unknown>(`/api/solicitacoes/${id}`);
    return NextResponse.json(detalhe, { headers: { 'Cache-Control': 'no-store' } });
  } catch (erro) {
    return respostaDoErro(erro, mensagemFalha);
  }
}
