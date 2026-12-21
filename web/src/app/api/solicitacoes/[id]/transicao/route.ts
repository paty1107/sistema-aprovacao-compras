import { NextResponse } from 'next/server';
import { z } from 'zod';
import { criarClienteApi } from '@/lib/api/cliente';
import { REGEX_UUID, respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';
import { origemConfiavel } from '@/lib/origem';

const corpoSchema = z.object({
  acao: z.enum([
    'SUBMETER', 'CANCELAR', 'DEVOLVER', 'APROVAR_GESTOR', 'REPROVAR_GESTOR',
    'AVANCAR_COTACAO', 'APROVAR_FINANCEIRO', 'REPROVAR_FINANCEIRO',
  ]),
  motivo: z.string().trim().max(1000).optional(),
  comentario: z.string().trim().max(1000).optional(),
  /** Versão das cotações vista na confirmação do avanço (se mudou, a API responde 409). */
  versaoCotacoes: z.number().int().min(0).optional(),
});

/**
 * Executa uma transição de etapa. O navegador chama este handler (mesma origem); ele confere a Origin
 * (CSRF), lê o JWT do cookie httpOnly e repassa à API, que decide se a ação é permitida.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!origemConfiavel(request)) return respostaDeErro(403, 'Origem não permitida.', 'ORIGEM_NAO_PERMITIDA');

  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');

  const { id } = await params;
  if (!REGEX_UUID.test(id)) return respostaDeErro(404, 'Solicitação não encontrada.', 'NAO_ENCONTRADO');

  const corpo = corpoSchema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return respostaDeErro(422, 'Dados inválidos.', 'VALIDACAO');

  const cliente = criarClienteApi({ baseUrl: URL_API, token });
  try {
    // A API responde com o detalhe já atualizado (nova etapa, histórico e ações permitidas deste usuário).
    // Repassá-lo permite à tela se atualizar na hora, sem depender de uma nova busca.
    const sol = await cliente.requisicao<unknown>(`/api/solicitacoes/${id}/transicao`, { method: 'PATCH', body: corpo.data });
    return NextResponse.json(sol, { headers: { 'Cache-Control': 'no-store' } });
  } catch (erro) {
    return respostaDoErro(erro, 'Não foi possível concluir a ação agora. Tente novamente.');
  }
}
