/**
 * Defesa extra contra CSRF nos route handlers que mudam estado (login/logout):
 * se o navegador enviou o cabeçalho Origin, ele precisa ser uma origem confiável.
 * (O SameSite=Lax do cookie já bloqueia a maioria dos casos; isto é a segunda camada.)
 *
 * EM PRODUÇÃO (NODE_ENV=production) vale uma lista fechada: só as origens de ORIGENS_PERMITIDAS.
 * Nem Host, nem X-Forwarded-Host, nem http://localhost, nem a detecção do Codespaces contam.
 * Sem ORIGENS_PERMITIDAS configurada, todo Origin é recusado (falha fechada).
 *
 * FORA DE PRODUÇÃO (desenvolvimento) o nome do site muda de camada para camada, então também se aceita:
 *  - sem proxy: Origin == Host;
 *  - proxy comum: Host é interno e X-Forwarded-Host é o público;
 *  - GitHub Codespaces: o proxy REESCREVE o Origin do próprio site para http://localhost:<porta>
 *    (igual ao Host que o Next enxerga) e põe o endereço público em X-Forwarded-Host; a origem
 *    pública também é detectada por CODESPACE_NAME e GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN.
 * Origens de outros sites (que o proxy não reescreve) são recusadas em qualquer ambiente.
 */

export interface ConfigOrigem {
  /** Lista (separada por vírgula) de origens extras, ex.: "https://app.exemplo.com". */
  permitidas?: string;
  /** Detecção automática do Codespaces (variáveis do próprio ambiente). */
  codespaceName?: string;
  dominioCodespaces?: string;
  /** Em produção só vale `permitidas`: Host, X-Forwarded-Host, localhost e Codespaces ficam desligados. */
  producao?: boolean;
}

function configDoAmbiente(): ConfigOrigem {
  return {
    permitidas: process.env.ORIGENS_PERMITIDAS,
    codespaceName: process.env.CODESPACE_NAME,
    dominioCodespaces: process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN,
    producao: process.env.NODE_ENV === 'production',
  };
}

function normalizar(origem: string): string | null {
  try {
    const url = new URL(origem);
    return url.origin === 'null' ? null : url.origin;
  } catch {
    return null;
  }
}

/** Origem pública que o Codespaces atribui à porta em que o app está rodando (https://<nome>-<porta>.<dominio>). */
function origemPublicaDoCodespace(host: string | null, config: ConfigOrigem): string | null {
  if (!config.codespaceName || !config.dominioCodespaces) return null;
  const porta = host?.split(':')[1];
  if (!porta) return null;
  return `https://${config.codespaceName}-${porta}.${config.dominioCodespaces}`;
}

export function origemConfiavel(request: Request, config: ConfigOrigem = configDoAmbiente()): boolean {
  const cabecalhoOrigem = request.headers.get('origin');
  if (!cabecalhoOrigem) return true; // chamadas fora do navegador (curl, testes) não têm Origin

  const origem = normalizar(cabecalhoOrigem);
  if (!origem) return false; // "null" (iframes sandbox, arquivos locais) e valores inválidos

  const extras = (config.permitidas ?? '')
    .split(',')
    .map((o) => normalizar(o.trim()))
    .filter((o): o is string => o !== null);
  if (extras.includes(origem)) return true;

  // Produção: lista fechada. Nada além de ORIGENS_PERMITIDAS.
  if (config.producao) return false;

  const host = request.headers.get('host');
  const hostEncaminhado = request.headers.get('x-forwarded-host');
  const hostDaOrigem = new URL(origem).host;
  if (hostDaOrigem === host || hostDaOrigem === hostEncaminhado) return true;

  return origem === origemPublicaDoCodespace(host, config);
}
