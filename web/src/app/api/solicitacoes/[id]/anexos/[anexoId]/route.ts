import { criarClienteApi } from '@/lib/api/cliente';
import { REGEX_UUID, respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';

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
