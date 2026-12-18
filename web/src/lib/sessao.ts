import { ehPerfil, type Perfil } from './perfis';

export const COOKIE_TOKEN = 'flowdesk_token';
export const OITO_HORAS_EM_SEGUNDOS = 8 * 60 * 60;

export interface DadosToken {
  sub: string;
  perfil: Perfil;
  /** Instante de expiração, em segundos desde a época (padrão do JWT). */
  exp: number;
}

/**
 * Lê o payload do JWT SEM verificar a assinatura (o front não conhece o segredo).
 * Serve só para decisões de UX (redirecionar cedo, saber quando expira).
 * Quem autentica de verdade é a API, a cada chamada.
 */
export function decodificarToken(token: string): DadosToken | null {
  const partes = token.split('.');
  if (partes.length !== 3 || !partes[1]) return null;
  try {
    const base64 = partes[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    const payload = JSON.parse(json) as Record<string, unknown>;
    const { sub, perfil, exp } = payload;
    if (typeof sub !== 'string' || !ehPerfil(perfil) || typeof exp !== 'number') return null;
    return { sub, perfil, exp };
  } catch {
    return null;
  }
}

export function tokenExpirado(exp: number, agoraMs: number = Date.now()): boolean {
  return exp * 1000 <= agoraMs;
}

/**
 * Cookie de sessão: httpOnly (JavaScript não lê), Secure (só HTTPS; o localhost
 * é tratado como seguro pelos navegadores) e SameSite=Lax (não vai em POST de outros sites).
 */
export function opcoesCookieSessao(exp?: number, agoraMs: number = Date.now()) {
  const restante = exp ? Math.floor(exp - agoraMs / 1000) : OITO_HORAS_EM_SEGUNDOS;
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: Math.max(restante, 0),
  };
}
