import { NextResponse } from 'next/server';
import { edicaoSchema } from '@flowdesk/contrato';
import { criarClienteApi } from '@/lib/api/cliente';
import { REGEX_UUID, detalhesDoSchema, respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';
import { origemConfiavel } from '@/lib/origem';

/** Salva título, justificativa e itens do rascunho numa única operação (a transação é da API). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!origemConfiavel(request)) return respostaDeErro(403, 'Origem não permitida.', 'ORIGEM_NAO_PERMITIDA');
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');

  const { id } = await params;
  if (!REGEX_UUID.test(id)) return respostaDeErro(404, 'Solicitação não encontrada.', 'NAO_ENCONTRADO');

  const corpo = edicaoSchema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return respostaDeErro(422, 'Dados inválidos.', 'VALIDACAO', detalhesDoSchema(corpo.error));

  try {
    const sol = await criarClienteApi({ baseUrl: URL_API, token }).requisicao<unknown>(`/api/solicitacoes/${id}`, { method: 'PUT', body: corpo.data });
    return NextResponse.json(sol, { headers: { 'Cache-Control': 'no-store' } });
  } catch (erro) {
    return respostaDoErro(erro, 'Não foi possível salvar agora. Tente novamente.');
  }
}
