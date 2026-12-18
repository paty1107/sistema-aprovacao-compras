import { criarClienteApi } from '@/lib/api/cliente';
import { respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { lerEstadoDeSearchParams, paraQueryApiExportacao } from '@/lib/filtros-lista';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Exportação para Excel: o navegador não conhece o token (cookie httpOnly), então este handler
 * repassa os mesmos filtros da lista para a API, com o token do cookie, e devolve o arquivo.
 */
export async function GET(request: Request) {
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');

  const estado = lerEstadoDeSearchParams(new URL(request.url).searchParams);
  const cliente = criarClienteApi({ baseUrl: process.env.API_URL ?? 'http://localhost:3001', token });

  try {
    const resposta = await cliente.baixar(`/api/solicitacoes/exportar.xlsx?${paraQueryApiExportacao(estado).toString()}`);
    return new Response(resposta.body, {
      status: 200,
      headers: {
        'Content-Type': resposta.headers.get('content-type') ?? MIME_XLSX,
        'Content-Disposition': resposta.headers.get('content-disposition') ?? 'attachment; filename="solicitacoes.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return respostaDoErro(e, 'Não foi possível gerar a planilha agora. Tente novamente.');
  }
}
