import { criarClienteApi } from '@/lib/api/cliente';
import { REGEX_UUID, respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';

/** Baixa o PDF da solicitação: o token fica no cookie httpOnly, então o Next busca o arquivo na API. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');
  const { id } = await params;
  if (!REGEX_UUID.test(id)) return respostaDeErro(404, 'Solicitação não encontrada.', 'NAO_ENCONTRADO');

  try {
    const resposta = await criarClienteApi({ baseUrl: URL_API, token }).baixar(`/api/solicitacoes/${id}/pdf`);
    return new Response(resposta.body, {
      headers: {
        'Content-Type': resposta.headers.get('content-type') ?? 'application/pdf',
        'Content-Disposition': resposta.headers.get('content-disposition') ?? 'attachment; filename="solicitacao.pdf"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch (erro) {
    return respostaDoErro(erro, 'Não foi possível gerar o PDF agora. Tente novamente.');
  }
}
