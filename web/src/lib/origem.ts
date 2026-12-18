/**
 * Defesa extra contra CSRF nos route handlers que mudam estado (login/logout):
 * se o navegador enviou o cabeçalho Origin, ele precisa ser o próprio site.
 * (O SameSite=Lax do cookie já bloqueia a maioria dos casos; isto é a segunda camada.)
 * Atrás de proxy (ex.: Codespaces) o host real vem em X-Forwarded-Host.
 */
export function origemConfiavel(request: Request, permitidas: string = process.env.ORIGENS_PERMITIDAS ?? ''): boolean {
  const origem = request.headers.get('origin');
  if (!origem) return true; // chamadas fora do navegador (curl, testes) não têm Origin
  let hostOrigem: string;
  try {
    hostOrigem = new URL(origem).host;
  } catch {
    return false;
  }
  const hostSite = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const extras = permitidas.split(',').map((o) => o.trim()).filter(Boolean);
  return hostOrigem === hostSite || extras.includes(origem);
}
