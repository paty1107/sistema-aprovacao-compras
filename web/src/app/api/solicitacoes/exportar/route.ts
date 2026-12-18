import { NextResponse } from 'next/server';
import { ApiError, criarClienteApi, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import { lerEstadoDeSearchParams, paraQueryApiExportacao } from '@/lib/filtros-lista';
import { COOKIE_TOKEN } from '@/lib/sessao';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function erro(status: number, mensagem: string) {
  return NextResponse.json({ mensagem }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/**
 * Exportação para Excel: o navegador não conhece o token (cookie httpOnly), então este handler
 * repassa os mesmos filtros da lista para a API, com o token do cookie, e devolve o arquivo.
 */
export async function GET(request: Request) {
  const token = new RegExp(`(?:^|;\\s*)${COOKIE_TOKEN}=([^;]+)`).exec(request.headers.get('cookie') ?? '')?.[1];
  if (!token) return erro(401, 'Sessão expirada. Entre novamente.');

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
    if (e instanceof SessaoExpiradaError) return erro(401, 'Sessão expirada. Entre novamente.');
    if (e instanceof ApiError && e.status === 422) return erro(422, e.message);
    if (e instanceof ErroDeRedeError) return erro(503, 'Não foi possível conectar ao servidor. Tente novamente.');
    return erro(502, 'Não foi possível gerar a planilha agora. Tente novamente.');
  }
}
