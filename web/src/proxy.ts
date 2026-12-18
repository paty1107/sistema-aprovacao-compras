import { NextResponse, type NextRequest } from 'next/server';
import { rotaPermitida } from '@/lib/perfis';
import { COOKIE_TOKEN, decodificarToken, tokenExpirado } from '@/lib/sessao';

/**
 * Proxy (nome do "middleware" no Next 16): roda ANTES de renderizar qualquer rota.
 * É a primeira barreira, rápida e sem chamar a API:
 *  - sem cookie → /login
 *  - token ilegível ou expirado → /login com o aviso "sua sessão expirou" (e apaga o cookie)
 *  - perfil sem acesso à rota → /solicitacoes
 * Ele só LÊ o JWT (não verifica a assinatura). A verificação real é da API,
 * consultada pelo layout via GET /api/auth/me em cada requisição renderizada.
 */
export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const token = request.cookies.get(COOKIE_TOKEN)?.value;
  const dados = token ? decodificarToken(token) : null;
  const valido = dados !== null && !tokenExpirado(dados.exp);

  const para = (destino: string) => NextResponse.redirect(new URL(destino, request.url));
  const apagarCookie = (resposta: NextResponse) => {
    resposta.cookies.set(COOKIE_TOKEN, '', { path: '/', maxAge: 0, httpOnly: true, secure: true, sameSite: 'lax' });
    return resposta;
  };

  if (pathname === '/login') {
    // Chegou aqui por sessão expirada: limpa o cookie (evita laço /login → /solicitacoes → /login).
    if (token && (!valido || searchParams.get('aviso') === 'sessao-expirada')) return apagarCookie(NextResponse.next());
    if (valido) return para('/solicitacoes');
    return NextResponse.next();
  }

  if (!token) return para('/login');
  if (!valido) return apagarCookie(para('/login?aviso=sessao-expirada'));
  if (!rotaPermitida(pathname, dados.perfil)) return para('/solicitacoes');
  return NextResponse.next();
}

export const config = {
  // Fora do proxy: arquivos estáticos e os endpoints de login/logout (precisam funcionar sem sessão).
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/auth).*)'],
};
