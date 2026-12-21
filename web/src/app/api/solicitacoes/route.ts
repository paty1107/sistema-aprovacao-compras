import { NextResponse } from 'next/server';
import { rascunhoSchema } from '@flowdesk/contrato';
import { criarClienteApi } from '@/lib/api/cliente';
import { respostaDeErro, respostaDoErro, tokenDaRequisicao, detalhesDoSchema } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';
import { origemConfiavel } from '@/lib/origem';

/**
 * Cria um rascunho. Origin conferida (CSRF), JWT lido do cookie httpOnly. O corpo é validado com o MESMO
 * schema que o formulário e a API usam; a API valida de novo (ela é a autoridade).
 */
export async function POST(request: Request) {
  if (!origemConfiavel(request)) return respostaDeErro(403, 'Origem não permitida.', 'ORIGEM_NAO_PERMITIDA');
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');

  const corpo = rascunhoSchema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return respostaDeErro(422, 'Dados inválidos.', 'VALIDACAO', detalhesDoSchema(corpo.error));

  try {
    const sol = await criarClienteApi({ baseUrl: URL_API, token }).requisicao<unknown>('/api/solicitacoes', { method: 'POST', body: corpo.data });
    return NextResponse.json(sol, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (erro) {
    return respostaDoErro(erro, 'Não foi possível salvar agora. Tente novamente.');
  }
}
