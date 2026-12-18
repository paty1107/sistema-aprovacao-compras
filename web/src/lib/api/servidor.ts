import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { rotaPermitida } from '../perfis';
import { COOKIE_TOKEN } from '../sessao';
import { criarClienteApi, SessaoExpiradaError } from './cliente';
import type { UsuarioLogado } from './tipos';

export const URL_API = process.env.API_URL ?? 'http://localhost:3001';
export const DESTINO_SESSAO_EXPIRADA = '/login?aviso=sessao-expirada';

/** Cliente da API para Server Components/handlers: lê o token do cookie httpOnly. */
export async function clienteDoServidor() {
  const token = (await cookies()).get(COOKIE_TOKEN)?.value;
  return criarClienteApi({ baseUrl: URL_API, token });
}

/**
 * Usuário autenticado, confirmado pela API (assinatura e expiração do JWT verificadas lá).
 * 401 → volta ao login com o aviso. Erro de rede propaga e cai no error.tsx.
 * `cache` evita repetir a chamada dentro da mesma requisição (layout + página).
 */
export const obterUsuario = cache(async (): Promise<UsuarioLogado> => {
  const cliente = await clienteDoServidor();
  try {
    return await cliente.auth.me();
  } catch (erro) {
    if (erro instanceof SessaoExpiradaError) redirect(DESTINO_SESSAO_EXPIRADA);
    throw erro;
  }
});

/** Guarda por perfil nas páginas: a decisão usa o perfil confirmado pela API, não o do cookie. */
export async function exigirAcesso(pathname: string): Promise<UsuarioLogado> {
  const usuario = await obterUsuario();
  if (!rotaPermitida(pathname, usuario.perfil)) redirect('/solicitacoes');
  return usuario;
}
