import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/solicitacoes/exportar/route';
import { useDebounce } from '@/hooks/use-debounce';

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const pedido = (query = '', cookie: string | null = 'flowdesk_token=jwt-123') =>
  new Request(`http://localhost:3000/api/solicitacoes/exportar${query}`, { headers: cookie ? { cookie } : {} });

describe('GET /api/solicitacoes/exportar', () => {
  it('sem cookie de sessão: 401 e não chama a API', async () => {
    const res = await GET(pedido('', null));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('repassa os filtros atuais e o token à API e devolve o .xlsx', async () => {
    fetchMock.mockResolvedValue(new Response('bytes', { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename="solicitacoes-2026-06-10.xlsx"' } }));
    const res = await GET(pedido('?etapa=COTACAO&etapa=CONCLUIDA&busca=mesa&atrasadas=1&pagina=3&ordenarPor=numero'));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const chamada = new URL(url);
    expect(chamada.pathname).toBe('/api/solicitacoes/exportar.xlsx');
    expect(chamada.searchParams.getAll('etapa')).toEqual(['COTACAO', 'CONCLUIDA']);
    expect(chamada.searchParams.get('busca')).toBe('mesa');
    expect(chamada.searchParams.get('atrasadas')).toBe('true');
    expect(chamada.searchParams.has('page')).toBe(false); // exporta tudo que o filtro encontrou, não só a página
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-123');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('.xlsx');
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
  });

  it('sessão expirada na API: 401', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    expect((await GET(pedido())).status).toBe(401);
  });

  it('API fora do ar: 503 com mensagem', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const res = await GET(pedido());
    expect(res.status).toBe(503);
    expect((await res.json()).mensagem).toMatch(/conectar/);
  });

  it('exportação grande demais (422 da API): repassa a mensagem', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ erro: { codigo: 'EXPORT_LIMITE', mensagem: 'Muitos resultados. Refine os filtros.' } }), { status: 422 }));
    const res = await GET(pedido());
    expect(res.status).toBe(422);
    expect((await res.json()).mensagem).toBe('Muitos resultados. Refine os filtros.');
  });
});

describe('useDebounce', () => {
  it('só entrega o valor depois do atraso sem mudanças', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ v }) => useDebounce(v, 300), { initialProps: { v: 'a' } });
    rerender({ v: 'ab' });
    rerender({ v: 'abc' });
    act(() => void vi.advanceTimersByTime(299));
    expect(result.current).toBe('a');
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current).toBe('abc');
    vi.useRealTimers();
  });
});
