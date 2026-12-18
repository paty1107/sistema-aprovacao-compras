import { describe, expect, it, vi } from 'vitest';
import { ApiError, criarClienteApi, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import { decodificarToken, opcoesCookieSessao, tokenExpirado } from '@/lib/sessao';
import { ITENS_MENU, rotaPermitida } from '@/lib/perfis';
import { emSegundos, jwtDeTeste } from './auxiliares';

const resposta = (status: number, corpo?: unknown) =>
  new Response(corpo === undefined ? null : JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('cliente da API', () => {
  it('envia o token como Bearer e devolve o JSON tipado', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(resposta(200, { id: '1', nome: 'Bob', email: 'b@x', perfil: 'GESTOR' }));
    const cliente = criarClienteApi({ baseUrl: 'http://api.test/', token: 'abc', fetchImpl });
    const usuario = await cliente.auth.me();
    expect(usuario.perfil).toBe('GESTOR');
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/api/auth/me');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer abc');
  });

  it('401 vira SessaoExpiradaError (o chamador volta ao login)', async () => {
    const cliente = criarClienteApi({ baseUrl: 'http://api.test', token: 'velho', fetchImpl: vi.fn().mockResolvedValue(resposta(401, { erro: { codigo: 'TOKEN_INVALIDO' } })) });
    await expect(cliente.auth.me()).rejects.toBeInstanceOf(SessaoExpiradaError);
  });

  it('no login, 401 é "credenciais inválidas" (ApiError), não sessão expirada', async () => {
    const cliente = criarClienteApi({ baseUrl: 'http://api.test', fetchImpl: vi.fn().mockResolvedValue(resposta(401, { erro: { codigo: 'CREDENCIAIS_INVALIDAS', mensagem: 'Credenciais inválidas' } })) });
    const erro = await cliente.auth.login({ email: 'a@b.c', senha: 'x' }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ApiError);
    expect(erro).toMatchObject({ status: 401, codigo: 'CREDENCIAIS_INVALIDAS', message: 'Credenciais inválidas' });
  });

  it('erros 4xx/5xx viram ApiError com a mensagem do corpo', async () => {
    const cliente = criarClienteApi({ baseUrl: 'http://api.test', token: 't', fetchImpl: vi.fn().mockResolvedValue(resposta(422, { erro: { codigo: 'VALIDACAO', mensagem: 'Dados inválidos' } })) });
    await expect(cliente.requisicao('/x')).rejects.toMatchObject({ status: 422, codigo: 'VALIDACAO', message: 'Dados inválidos' });
  });

  it('corpo de erro ilegível ainda gera ApiError útil', async () => {
    const cliente = criarClienteApi({ baseUrl: 'http://api.test', fetchImpl: vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })) });
    await expect(cliente.requisicao('/x')).rejects.toMatchObject({ status: 502, message: 'Erro 502 ao chamar a API' });
  });

  it('falha de rede vira ErroDeRedeError', async () => {
    const cliente = criarClienteApi({ baseUrl: 'http://api.test', fetchImpl: vi.fn().mockRejectedValue(new TypeError('fetch failed')) });
    await expect(cliente.requisicao('/x')).rejects.toBeInstanceOf(ErroDeRedeError);
  });

  it('204 devolve undefined', async () => {
    const cliente = criarClienteApi({ baseUrl: 'http://api.test', fetchImpl: vi.fn().mockResolvedValue(new Response(null, { status: 204 })) });
    await expect(cliente.requisicao('/x', { method: 'DELETE' })).resolves.toBeUndefined();
  });
});

describe('sessão e perfis', () => {
  it('decodifica o payload do JWT e detecta expiração', () => {
    const dados = decodificarToken(jwtDeTeste({ perfil: 'COMPRAS', exp: emSegundos(60) }));
    expect(dados).toMatchObject({ sub: 'uuid-1', perfil: 'COMPRAS' });
    expect(tokenExpirado(dados!.exp)).toBe(false);
    expect(tokenExpirado(emSegundos(-1))).toBe(true);
  });

  it('rejeita tokens malformados ou com perfil desconhecido', () => {
    expect(decodificarToken('abc')).toBeNull();
    expect(decodificarToken('a.%%%.c')).toBeNull();
    expect(decodificarToken(jwtDeTeste({ perfil: 'HACKER', exp: emSegundos(60) }))).toBeNull();
  });

  it('cookie de sessão: httpOnly, Secure, SameSite=Lax e maxAge até a expiração do token', () => {
    const agora = 1_700_000_000_000;
    expect(opcoesCookieSessao(1_700_000_000 + 3600, agora)).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 3600 });
    expect(opcoesCookieSessao(1_700_000_000 - 10, agora).maxAge).toBe(0);
  });

  it('rotaPermitida usa a mesma lista do menu', () => {
    for (const item of ITENS_MENU) {
      expect(rotaPermitida(item.href, item.perfis[0]!)).toBe(true);
    }
    expect(rotaPermitida('/cotacoes', 'GESTOR')).toBe(false);
    expect(rotaPermitida('/cotacoes/42', 'SOLICITANTE')).toBe(false);
    expect(rotaPermitida('/outra-rota', 'SOLICITANTE')).toBe(true);
  });
});
