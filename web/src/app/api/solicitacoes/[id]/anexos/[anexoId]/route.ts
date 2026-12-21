import { criarClienteApi } from '@/lib/api/cliente';
import { REGEX_UUID, respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';
import { origemConfiavel } from '@/lib/origem';

/** Download de anexo: repassa o arquivo da API (a visibilidade da solicitação é verificada lá). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; anexoId: string }> }) {
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');
  const { id, anexoId } = await params;
  if (!REGEX_UUID.test(id) || !REGEX_UUID.test(anexoId)) return respostaDeErro(404, 'Anexo não encontrado.', 'NAO_ENCONTRADO');

  try {
    const resposta = await criarClienteApi({ baseUrl: URL_API, token }).baixar(`/api/solicitacoes/${id}/anexos/${anexoId}`);
    return new Response(resposta.body, {
      headers: {
        'Content-Type': resposta.headers.get('content-type') ?? 'application/octet-stream',
        'Content-Disposition': resposta.headers.get('content-disposition') ?? 'attachment',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch (erro) {
    return respostaDoErro(erro, 'Não foi possível baixar o arquivo agora. Tente novamente.');
  }
}

/** Remove um anexo do rascunho (a API confere dono e etapa). */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; anexoId: string }> }) {
  if (!origemConfiavel(request)) return respostaDeErro(403, 'Origem não permitida.', 'ORIGEM_NAO_PERMITIDA');
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');
  const { id, anexoId } = await params;
  if (!REGEX_UUID.test(id) || !REGEX_UUID.test(anexoId)) return respostaDeErro(404, 'Anexo não encontrado.', 'NAO_ENCONTRADO');

  try {
    await criarClienteApi({ baseUrl: URL_API, token }).requisicao<void>(`/api/solicitacoes/${id}/anexos/${anexoId}`, { method: 'DELETE' });
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch (erro) {
    return respostaDoErro(erro, 'Não foi possível remover o anexo agora. Tente novamente.');
  }
}
