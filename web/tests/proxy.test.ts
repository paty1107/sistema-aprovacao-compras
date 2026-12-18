// @vitest-environment node
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '@/proxy';
import { COOKIE_TOKEN } from '@/lib/sessao';
import { emSegundos, jwtDeTeste } from './auxiliares';

function requisicao(caminho: string, token?: string) {
  return new NextRequest(`http://localhost:3000${caminho}`, {
    headers: token ? { cookie: `${COOKIE_TOKEN}=${token}` } : {},
  });
}

const valido = (perfil = 'SOLICITANTE') => jwtDeTeste({ perfil, exp: emSegundos(3600) });
const expirado = () => jwtDeTeste({ exp: emSegundos(-60) });

const destino = (res: Response) => (res.headers.get('location') ? new URL(res.headers.get('location')!).pathname + new URL(res.headers.get('location')!).search : null);
const passou = (res: Response) => res.headers.get('x-middleware-next') === '1';
const apagouCookie = (res: Response) => /flowdesk_token=;.*Max-Age=0/i.test(res.headers.get('set-cookie') ?? '');

describe('proxy — quem não está logado', () => {
  it.each(['/solicitacoes', '/cotacoes', '/painel', '/solicitacoes/123'])('%s sem cookie → /login', (caminho) => {
    const res = proxy(requisicao(caminho));
    expect(destino(res)).toBe('/login');
  });

  it('/login é acessível sem cookie', () => {
    expect(passou(proxy(requisicao('/login')))).toBe(true);
  });
});

describe('proxy — token expirado ou inválido', () => {
  it('token expirado → /login com aviso "sessão expirada" e cookie apagado', () => {
    const res = proxy(requisicao('/solicitacoes', expirado()));
    expect(destino(res)).toBe('/login?aviso=sessao-expirada');
    expect(apagouCookie(res)).toBe(true);
  });

  it.each(['lixo', 'a.b.c', ''])('token ilegível (%j) é tratado como sessão inválida', (token) => {
    const res = proxy(requisicao('/painel', token || 'x'));
    expect(destino(res)).toBe('/login?aviso=sessao-expirada');
  });

  it('em /login com token expirado: deixa passar e apaga o cookie (evita laço de redirecionamento)', () => {
    const res = proxy(requisicao('/login', expirado()));
    expect(passou(res)).toBe(true);
    expect(apagouCookie(res)).toBe(true);
  });

  it('em /login?aviso=sessao-expirada apaga o cookie mesmo que o servidor tenha rejeitado um token ainda "válido"', () => {
    const res = proxy(requisicao('/login?aviso=sessao-expirada', valido()));
    expect(passou(res)).toBe(true);
    expect(apagouCookie(res)).toBe(true);
  });
});

describe('proxy — quem está logado', () => {
  it('passa nas rotas permitidas ao perfil', () => {
    expect(passou(proxy(requisicao('/solicitacoes', valido())))).toBe(true);
    expect(passou(proxy(requisicao('/cotacoes', valido('COMPRAS'))))).toBe(true);
    expect(passou(proxy(requisicao('/painel', valido('GESTOR'))))).toBe(true);
  });

  it('perfil sem acesso à rota → /solicitacoes', () => {
    expect(destino(proxy(requisicao('/cotacoes', valido('SOLICITANTE'))))).toBe('/solicitacoes');
    expect(destino(proxy(requisicao('/cotacoes', valido('ADMIN'))))).toBe('/solicitacoes');
    expect(destino(proxy(requisicao('/painel', valido('COMPRAS'))))).toBe('/solicitacoes');
    expect(destino(proxy(requisicao('/painel', valido('SOLICITANTE'))))).toBe('/solicitacoes');
  });

  it('já logado em /login → /solicitacoes', () => {
    expect(destino(proxy(requisicao('/login', valido())))).toBe('/solicitacoes');
  });
});
