// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { emSegundos, jwtDeTeste } from './auxiliares';

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  process.env.API_URL = 'http://api.test';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const pedido = (corpo: unknown, cabecalhos: Record<string, string> = {}) =>
  new Request('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', host: 'localhost:3000', ...cabecalhos },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });

const json = (status: number, corpo: unknown) =>
  Promise.resolve(new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } }));

describe('POST /api/auth/login (route handler)', () => {
  it('sucesso: cookie httpOnly + Secure + SameSite=Lax; o token NÃO vai no corpo', async () => {
    const token = jwtDeTeste({ perfil: 'GESTOR', exp: emSegundos(8 * 3600) });
    fetchMock.mockReturnValue(json(200, { token, usuario: { id: 'u1', nome: 'Bob', email: 'bob@flowdesk.local', perfil: 'GESTOR' } }));

    const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'Seed@123' }));

    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`flowdesk_token=${token}`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\//i);
    expect(Number(/Max-Age=(\d+)/i.exec(setCookie)?.[1])).toBeGreaterThan(8 * 3600 - 60);

    const corpo = await res.text();
    expect(corpo).not.toContain(token);
    expect(JSON.parse(corpo)).toEqual({ usuario: { id: 'u1', nome: 'Bob', email: 'bob@flowdesk.local', perfil: 'GESTOR' } });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/api/auth/login');
    expect(JSON.parse(init.body as string)).toEqual({ email: 'bob@flowdesk.local', senha: 'Seed@123' });
  });

  it('credenciais incorretas → 401 com mensagem clara e sem cookie', async () => {
    fetchMock.mockReturnValue(json(401, { erro: { codigo: 'CREDENCIAIS_INVALIDAS', mensagem: 'Credenciais inválidas' } }));
    const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'errada' }));
    expect(res.status).toBe(401);
    expect((await res.json()).mensagem).toBe('E-mail ou senha incorretos.');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('dados inválidos → 422 sem chamar a API', async () => {
    const res = await login(pedido({ email: 'x', senha: '' }));
    expect(res.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('corpo que não é JSON → 422', async () => {
    expect((await login(pedido('isto não é json'))).status).toBe(422);
  });

  it('API fora do ar → 503 amigável', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'Seed@123' }));
    expect(res.status).toBe(503);
    expect((await res.json()).mensagem).toContain('Não foi possível conectar');
  });

  it('Origin de outro site → 403 (defesa extra contra CSRF)', async () => {
    const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'Seed@123' }, { origin: 'https://site-malicioso.example' }));
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Codespaces: Origin reescrito para http://localhost:3000 + X-Forwarded-Host público é aceito', async () => {
    fetchMock.mockReturnValue(json(401, {}));
    const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'x' }, { origin: 'http://localhost:3000', 'x-forwarded-host': 'abc-3000.app.github.dev' }));
    expect(res.status).toBe(401); // passou pela checagem de origem e chegou à API
  });

  describe('em produção (NODE_ENV=production)', () => {
    beforeEach(() => vi.stubEnv('NODE_ENV', 'production'));
    afterEach(() => { vi.unstubAllEnvs(); });

    it('Origin http://localhost:3000 é recusado com 403 e a API nem é chamada', async () => {
      vi.stubEnv('ORIGENS_PERMITIDAS', 'https://app.exemplo.com');
      const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'x' }, { origin: 'http://localhost:3000' }));
      expect(res.status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('o logout também recusa localhost e não apaga o cookie', async () => {
      const res = await logout(new Request('http://localhost:3000/api/auth/logout', { method: 'POST', headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } }));
      expect(res.status).toBe(403);
      expect(res.headers.get('set-cookie')).toBeNull();
    });

    it('a origem listada em ORIGENS_PERMITIDAS é aceita', async () => {
      vi.stubEnv('ORIGENS_PERMITIDAS', 'https://app.exemplo.com');
      fetchMock.mockReturnValue(json(401, {}));
      const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'x' }, { origin: 'https://app.exemplo.com', host: '10.0.0.5:3000' }));
      expect(res.status).toBe(401); // passou pela checagem de origem e chegou à API
    });
  });

  it('Origin do próprio site é aceito (inclusive atrás de proxy, via X-Forwarded-Host)', async () => {
    fetchMock.mockReturnValue(json(401, {}));
    const res = await login(pedido({ email: 'bob@flowdesk.local', senha: 'x' }, { origin: 'https://abc-3000.app.github.dev', 'x-forwarded-host': 'abc-3000.app.github.dev' }));
    expect(res.status).toBe(401); // passou pela checagem de origem e chegou à API
  });
});

describe('POST /api/auth/logout (route handler)', () => {
  it('apaga o cookie (Max-Age=0) mantendo os atributos de segurança', async () => {
    const res = await logout(new Request('http://localhost:3000/api/auth/logout', { method: 'POST', headers: { host: 'localhost:3000' } }));
    expect(res.status).toBe(204);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/flowdesk_token=;/);
    expect(setCookie).toMatch(/Max-Age=0/i);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/Path=\//i);
  });

  it('Origin de outro site → 403 e não apaga o cookie', async () => {
    const res = await logout(new Request('http://localhost:3000/api/auth/logout', { method: 'POST', headers: { host: 'localhost:3000', origin: 'https://evil.example' } }));
    expect(res.status).toBe(403);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});
