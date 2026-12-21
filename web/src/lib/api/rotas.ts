import { NextResponse } from 'next/server';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from './cliente';
import { COOKIE_TOKEN } from '../sessao';

export const REGEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Token do cookie httpOnly (os route handlers o repassam à API; o navegador nunca o lê). */
export function tokenDaRequisicao(request: Request): string | undefined {
  return new RegExp(`(?:^|;\\s*)${COOKIE_TOKEN}=([^;]+)`).exec(request.headers.get('cookie') ?? '')?.[1];
}

/** Erro de validação de um campo (mesmo formato da API: `campo` com caminho pontuado, ex.: itens.0.quantidade). */
export interface DetalheCampo {
  campo: string;
  mensagem: string;
}

export function respostaDeErro(status: number, mensagem: string, codigo?: string, detalhes?: DetalheCampo[]) {
  return NextResponse.json({ mensagem, codigo, ...(detalhes ? { detalhes } : {}) }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** Converte os erros do Zod no formato `{campo, mensagem}` da API (o formulário usa o mesmo para os dois casos). */
export function detalhesDoSchema(erro: { issues: { path: PropertyKey[]; message: string }[] }): DetalheCampo[] {
  return erro.issues.map((i) => ({ campo: i.path.map(String).join('.'), mensagem: i.message }));
}

function ehDetalheCampo(valor: unknown): valor is DetalheCampo {
  const v = valor as Partial<DetalheCampo> | null;
  return !!v && typeof v.campo === 'string' && typeof v.mensagem === 'string';
}

/** Traduz os erros do cliente da API na resposta que o navegador recebe (`{ mensagem, codigo }`). */
export function respostaDoErro(erro: unknown, mensagemPadrao: string) {
  if (erro instanceof SessaoExpiradaError) return respostaDeErro(401, 'Sessão expirada. Entre novamente.', 'SESSAO_EXPIRADA');
  if (erro instanceof ErroDeRedeError) return respostaDeErro(503, 'Não foi possível conectar ao servidor. Tente novamente.', 'SEM_CONEXAO');
  if (erro instanceof ApiError) {
    if (erro.status === 404) return respostaDeErro(404, 'Solicitação não encontrada.', erro.codigo ?? 'NAO_ENCONTRADO');
    if (erro.status === 422) {
      const detalhes = Array.isArray(erro.detalhes) ? erro.detalhes.filter(ehDetalheCampo) : undefined;
      return respostaDeErro(422, erro.message, erro.codigo, detalhes?.length ? detalhes : undefined);
    }
    if ([403, 409].includes(erro.status)) return respostaDeErro(erro.status, erro.message, erro.codigo);
  }
  return respostaDeErro(502, mensagemPadrao, 'ERRO_NA_API');
}
