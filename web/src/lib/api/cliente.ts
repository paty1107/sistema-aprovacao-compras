import type { CorpoErroApi, RespostaLogin, UsuarioLogado } from './tipos';

/** A API respondeu com erro (4xx/5xx), exceto 401 de sessão. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly codigo?: string,
    readonly detalhes?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 401: token ausente, inválido ou expirado → o chamador deve voltar ao login. */
export class SessaoExpiradaError extends Error {
  constructor() {
    super('Sessão expirada');
    this.name = 'SessaoExpiradaError';
  }
}

/** Não foi possível falar com a API (offline, DNS, conexão recusada, timeout). */
export class ErroDeRedeError extends Error {
  constructor(causa?: unknown) {
    super('Não foi possível conectar ao servidor');
    this.name = 'ErroDeRedeError';
    this.cause = causa;
  }
}

export interface OpcoesCliente {
  baseUrl: string;
  token?: string;
  fetchImpl?: typeof fetch;
  /** Tempo máximo de espera por resposta (ms). */
  timeoutMs?: number;
}

export interface OpcoesRequisicao {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Em rotas de login um 401 significa "credenciais inválidas", não "sessão expirada". */
  tratar401ComoSessaoExpirada?: boolean;
}

export function criarClienteApi({ baseUrl, token, fetchImpl = fetch, timeoutMs = 10_000 }: OpcoesCliente) {
  async function requisicao<T>(caminho: string, opcoes: OpcoesRequisicao = {}): Promise<T> {
    const { method = 'GET', body, tratar401ComoSessaoExpirada = true } = opcoes;
    // Arquivo (multipart): o fetch define o Content-Type com o "boundary"; não fixamos nem serializamos.
    const ehFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    let resposta: Response;
    try {
      resposta = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${caminho}`, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body !== undefined && !ehFormData ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : ehFormData ? (body as FormData) : JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (causa) {
      throw new ErroDeRedeError(causa);
    }

    if (resposta.status === 401 && tratar401ComoSessaoExpirada) throw new SessaoExpiradaError();

    if (!resposta.ok) {
      const corpo = (await resposta.json().catch(() => null)) as CorpoErroApi | null;
      throw new ApiError(
        resposta.status,
        corpo?.erro?.mensagem ?? `Erro ${resposta.status} ao chamar a API`,
        corpo?.erro?.codigo,
        corpo?.erro?.detalhes,
      );
    }

    if (resposta.status === 204) return undefined as T;
    return (await resposta.json()) as T;
  }

  /** Para respostas que não são JSON (arquivos): devolve a Response crua, com os mesmos tratamentos de erro. */
  async function baixar(caminho: string): Promise<Response> {
    let resposta: Response;
    try {
      resposta = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${caminho}`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs * 3),
      });
    } catch (causa) {
      throw new ErroDeRedeError(causa);
    }
    if (resposta.status === 401) throw new SessaoExpiradaError();
    if (!resposta.ok) {
      const corpo = (await resposta.json().catch(() => null)) as CorpoErroApi | null;
      throw new ApiError(resposta.status, corpo?.erro?.mensagem ?? `Erro ${resposta.status} ao chamar a API`, corpo?.erro?.codigo);
    }
    return resposta;
  }

  return {
    requisicao,
    baixar,
    auth: {
      login: (dados: { email: string; senha: string }) =>
        requisicao<RespostaLogin>('/api/auth/login', { method: 'POST', body: dados, tratar401ComoSessaoExpirada: false }),
      me: () => requisicao<UsuarioLogado>('/api/auth/me'),
    },
  };
}

export type ClienteApi = ReturnType<typeof criarClienteApi>;
