import { NextResponse } from 'next/server';
import { ApiError, criarClienteApi, ErroDeRedeError } from '@/lib/api/cliente';
import { origemConfiavel } from '@/lib/origem';
import { COOKIE_TOKEN, decodificarToken, opcoesCookieSessao } from '@/lib/sessao';
import { loginSchema } from '@/lib/validacao';

function erro(status: number, mensagem: string, campos?: Record<string, string[] | undefined>) {
  return NextResponse.json({ mensagem, campos }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (!origemConfiavel(request)) return erro(403, 'Origem não permitida.');

  const corpo: unknown = await request.json().catch(() => null);
  const dados = loginSchema.safeParse(corpo);
  if (!dados.success) {
    return erro(422, 'Verifique os campos informados.', dados.error.flatten().fieldErrors);
  }

  const cliente = criarClienteApi({ baseUrl: process.env.API_URL ?? 'http://localhost:3001' });
  try {
    const { token, usuario } = await cliente.auth.login(dados.data);
    const resposta = NextResponse.json({ usuario }, { headers: { 'Cache-Control': 'no-store' } });
    // O token vai SÓ no cookie httpOnly; o corpo da resposta não o contém.
    resposta.cookies.set(COOKIE_TOKEN, token, opcoesCookieSessao(decodificarToken(token)?.exp));
    return resposta;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return erro(401, 'E-mail ou senha incorretos.');
    if (e instanceof ErroDeRedeError) return erro(503, 'Não foi possível conectar ao servidor. Tente novamente em instantes.');
    return erro(502, 'Não foi possível entrar agora. Tente novamente em instantes.');
  }
}
