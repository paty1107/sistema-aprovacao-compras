// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE as remover, PATCH as editar } from '@/app/api/solicitacoes/[id]/cotacoes/[cotacaoId]/route';
import { POST as selecionar } from '@/app/api/solicitacoes/[id]/cotacoes/[cotacaoId]/selecionar/route';
import { POST as criar } from '@/app/api/solicitacoes/[id]/cotacoes/route';
import { POST as transicao } from '@/app/api/solicitacoes/[id]/transicao/route';

const ID = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b';
const COT = '4a3b9d2f-6e5b-4c7a-8b8f-2d3e4f5a6b7c';
const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const json = (status: number, corpo: unknown) => Promise.resolve(new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } }));
const req = (metodo: string, corpo: unknown, cab: Record<string, string> = {}, cookie: string | null = 'flowdesk_token=jwt-1') =>
  new Request(`http://localhost:3000/api/solicitacoes/${ID}/cotacoes`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', host: 'localhost:3000', ...(cookie ? { cookie } : {}), ...cab },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
const ctx = (cotacaoId?: string, id = ID) => ({ params: Promise.resolve({ id, cotacaoId: cotacaoId as string }) });
const chamadas = () => fetchMock.mock.calls.map(([u, i]) => [String(u).replace(/^.*\/api/, '/api'), (i as RequestInit).method, (i as RequestInit).body]);

describe('BFF das cotações', () => {
  it('POST: repassa à API com o token e devolve o DETALHE atualizado (não só a cotação)', async () => {
    fetchMock.mockImplementationOnce(() => json(201, { id: COT })).mockImplementationOnce(() => json(200, { id: ID, versaoCotacoes: 5, cotacoes: [{ id: COT }] }));
    const res = await criar(req('POST', { fornecedor: 'X', valorTotal: '10.00', prazoEntregaDias: 3, versaoCotacoes: 4 }), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ versaoCotacoes: 5 });
    expect(chamadas()[0]).toEqual([`/api/solicitacoes/${ID}/cotacoes`, 'POST', JSON.stringify({ fornecedor: 'X', valorTotal: '10.00', prazoEntregaDias: 3, versaoCotacoes: 4 })]);
    expect(chamadas()[1]![0]).toBe(`/api/solicitacoes/${ID}`);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer jwt-1' });
  });

  it('PATCH, DELETE e seleção chamam a rota certa da API', async () => {
    fetchMock.mockImplementation(() => json(200, { id: ID }));
    await editar(req('PATCH', { fornecedor: 'Y', versaoCotacoes: 1 }), ctx(COT));
    await remover(req('DELETE', { versaoCotacoes: 1 }), ctx(COT));
    await selecionar(req('POST', { versaoCotacoes: 1 }), ctx(COT));
    const c = chamadas();
    expect([c[0]![0], c[0]![1]]).toEqual([`/api/solicitacoes/${ID}/cotacoes/${COT}`, 'PATCH']);
    expect([c[2]![0], c[2]![1]]).toEqual([`/api/solicitacoes/${ID}/cotacoes/${COT}`, 'DELETE']);
    expect([c[4]![0], c[4]![1]]).toEqual([`/api/solicitacoes/${ID}/cotacoes/${COT}/selecionar`, 'PATCH']);
  });

  it('409 e 422 da API passam para o navegador (o 422 mantém os detalhes por campo)', async () => {
    fetchMock.mockImplementationOnce(() => json(409, { erro: { codigo: 'CONCORRENCIA', mensagem: 'As cotações foram alteradas por outra pessoa.' } }));
    const r409 = await selecionar(req('POST', { versaoCotacoes: 1 }), ctx(COT));
    expect(r409.status).toBe(409);
    expect(await r409.json()).toMatchObject({ codigo: 'CONCORRENCIA' });
    fetchMock.mockImplementationOnce(() => json(422, { erro: { codigo: 'VALIDACAO', mensagem: 'Dados inválidos', detalhes: [{ campo: 'valorTotal', mensagem: 'O valor deve ser maior que zero.' }] } }));
    const r422 = await criar(req('POST', { fornecedor: 'X', valorTotal: '0' }), ctx());
    expect(r422.status).toBe(422);
    expect(await r422.json()).toMatchObject({ detalhes: [{ campo: 'valorTotal' }] });
  });

  it('Origin não confiável: 403 sem chamar a API; sem cookie: 401; ids inválidos: 404; corpo inválido: 422', async () => {
    expect((await criar(req('POST', {}, { origin: 'http://malicioso.example' }), ctx())).status).toBe(403);
    expect((await criar(req('POST', {}, {}, null), ctx())).status).toBe(401);
    expect((await editar(req('PATCH', {}), ctx('nao-e-uuid'))).status).toBe(404);
    expect((await criar(req('POST', {}), ctx(undefined, 'x'))).status).toBe(404);
    expect((await criar(req('POST', '[1]'), ctx())).status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('transição: aceita e repassa a versão das cotações do avanço', async () => {
    fetchMock.mockImplementation(() => json(200, { etapaAtual: 'CONCLUIDA' }));
    const res = await transicao(
      new Request(`http://localhost:3000/api/solicitacoes/${ID}/transicao`, { method: 'POST', headers: { 'Content-Type': 'application/json', host: 'localhost:3000', cookie: 'flowdesk_token=jwt-1' }, body: JSON.stringify({ acao: 'AVANCAR_COTACAO', versaoCotacoes: 6 }) }),
      { params: Promise.resolve({ id: ID }) },
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(chamadas()[0]![2] as string)).toEqual({ acao: 'AVANCAR_COTACAO', versaoCotacoes: 6 });
  });
});
