import { NextResponse } from 'next/server';
import { criarClienteApi } from '@/lib/api/cliente';
import { REGEX_UUID, respostaDeErro, respostaDoErro, tokenDaRequisicao } from '@/lib/api/rotas';
import { URL_API } from '@/lib/api/servidor-config';
import { origemConfiavel } from '@/lib/origem';

/** Mesmo limite da API (5 MB). Aqui só poupa repassar um arquivo enorme; a validação real é da API. */
const TAMANHO_MAXIMO = 5 * 1024 * 1024;

/** Envia um anexo (campo "arquivo" do multipart) para a API, que confere tipo (pelo conteúdo), tamanho e permissão. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!origemConfiavel(request)) return respostaDeErro(403, 'Origem não permitida.', 'ORIGEM_NAO_PERMITIDA');
  const token = tokenDaRequisicao(request);
  if (!token) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');

  const { id } = await params;
  if (!REGEX_UUID.test(id)) return respostaDeErro(404, 'Solicitação não encontrada.', 'NAO_ENCONTRADO');

  const entrada = await request.formData().catch(() => null);
  const arquivo = entrada?.get('arquivo');
  if (!(arquivo instanceof File)) return respostaDeErro(422, 'Nenhum arquivo enviado.', 'ARQUIVO_AUSENTE');
  if (arquivo.size > TAMANHO_MAXIMO) return respostaDeErro(422, 'Arquivo excede o tamanho máximo de 5 MB.', 'TAMANHO_MAXIMO_EXCEDIDO');

  const saida = new FormData();
  saida.append('arquivo', arquivo, arquivo.name);
  try {
    const anexo = await criarClienteApi({ baseUrl: URL_API, token, timeoutMs: 30_000 }).requisicao<Record<string, unknown>>(`/api/solicitacoes/${id}/anexos`, {
      method: 'POST',
      body: saida,
    });
    // Só o que a tela precisa (nunca o nome interno do arquivo no armazenamento).
    const { id: anexoId, nomeOriginal, mimeType, tamanhoBytes, criadoEm } = anexo;
    return NextResponse.json({ id: anexoId, nomeOriginal, mimeType, tamanhoBytes, criadoEm }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (erro) {
    return respostaDoErro(erro, 'Não foi possível enviar o arquivo agora. Tente novamente.');
  }
}
