// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as baixarAnexo } from '@/app/api/solicitacoes/[id]/anexos/[anexoId]/route';
import { GET as baixarPdf } from '@/app/api/solicitacoes/[id]/pdf/route';
import { POST as transicao } from '@/app/api/solicitacoes/[id]/transicao/route';

const ID = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b';
const ANEXO = '4a3b9d2f-6e5b-4c7a-8b8f-2d3e4f5a6b7c';

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const json = (status: number, corpo: unknown) =>
  Promise.resolve(new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } }));
const contexto = () => ({ params: Promise.resolve({ id: ID }) });
const contextoAnexo = (anexoId: string) => ({ params: Promise.resolve({ id: ID, anexoId }) });
const post = (corpo: unknown, cabecalhos: Record<string, string> = {}, cookie: string | null = 'flowdesk_token=jwt-1') =>
  new Request(`http://localhost:3000/api/solicitacoes/${ID}/transicao`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', host: 'localhost:3000', ...(cookie ? { cookie } : {}), ...cabecalhos },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });

describe('POST /api/solicitacoes/[id]/transicao', () => {
  it('repassa a ação à API com o token do cookie e devolve o detalhe atualizado', async () => {
    fetchMock.mockReturnValue(json(200, { etapaAtual: 'COTACAO', acoesPermitidas: [], historico: [] }));
    const res = await transicao(post({ acao: 'APROVAR_GESTOR' }), contexto());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ etapaAtual: 'COTACAO', acoesPermitidas: [], historico: [] });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/api/solicitacoes/${ID}/transicao$`));
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-1');
    expect(JSON.parse(init.body as string)).toEqual({ acao: 'APROVAR_GESTOR' });
  });

  it('repassa motivo e comentário (sem espaços nas pontas)', async () => {
    fetchMock.mockReturnValue(json(200, { etapaAtual: 'REPROVADA' }));
    await transicao(post({ acao: 'REPROVAR_GESTOR', motivo: '  Sem verba  ' }), contexto());
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({ acao: 'REPROVAR_GESTOR', motivo: 'Sem verba' });
  });

  it('Origin de outro site: 403 e a API nem é chamada (mesma checagem do login)', async () => {
    const res = await transicao(post({ acao: 'CANCELAR' }, { origin: 'https://site-malicioso.example' }), contexto());
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sem cookie de sessão: 401', async () => {
    const res = await transicao(post({ acao: 'CANCELAR' }, {}, null), contexto());
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('id que não é UUID: 404 sem consultar a API (nada de caminho arbitrário)', async () => {
    const res = await transicao(post({ acao: 'CANCELAR' }), { params: Promise.resolve({ id: '../../auth/me' }) });
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ação desconhecida ou corpo inválido: 422 sem consultar a API', async () => {
    expect((await transicao(post({ acao: 'APAGAR_TUDO' }), contexto())).status).toBe(422);
    expect((await transicao(post('não é json'), contexto())).status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [409, 'CONCORRENCIA', 'Solicitação foi alterada simultaneamente'],
    [422, 'MOTIVO_OBRIGATORIO', 'Motivo obrigatório ao reprovar'],
    [403, 'ACESSO_NEGADO', 'Acesso não autorizado'],
  ])('erro %i da API chega ao navegador com a mensagem e o código', async (status, codigo, mensagem) => {
    fetchMock.mockReturnValue(json(status, { erro: { codigo, mensagem } }));
    const res = await transicao(post({ acao: 'REPROVAR_GESTOR', motivo: 'x' }), contexto());
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ mensagem, codigo });
  });

  it('401 da API: 401 para o navegador; API fora do ar: 503', async () => {
    fetchMock.mockReturnValueOnce(json(401, { erro: { codigo: 'TOKEN_INVALIDO', mensagem: 'x' } }));
    expect((await transicao(post({ acao: 'CANCELAR' }), contexto())).status).toBe(401);
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await transicao(post({ acao: 'CANCELAR' }), contexto())).status).toBe(503);
  });

  it('erro 500 da API: 502 com mensagem genérica (sem vazar detalhes)', async () => {
    fetchMock.mockReturnValue(json(500, { erro: { codigo: 'ERRO_INTERNO', mensagem: 'stack trace secreto' } }));
    const res = await transicao(post({ acao: 'CANCELAR' }), contexto());
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('secreto');
  });
});

describe('downloads (PDF e anexo) passam pelo Next', () => {
  const get = (cookie: string | null = 'flowdesk_token=jwt-1') => new Request('http://localhost:3000/x', { headers: cookie ? { cookie } : {} });

  it('PDF: repassa o arquivo com o token e força download', async () => {
    fetchMock.mockResolvedValue(new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="solicitacao-7.pdf"' } }));
    const res = await baixarPdf(get(), contexto());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('solicitacao-7.pdf');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/api/solicitacoes/${ID}/pdf$`));
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-1');
  });

  it('PDF: sem sessão 401; solicitação invisível 404', async () => {
    expect((await baixarPdf(get(null), contexto())).status).toBe(401);
    fetchMock.mockReturnValue(json(404, { erro: { codigo: 'NAO_ENCONTRADO', mensagem: 'Solicitação não encontrada' } }));
    expect((await baixarPdf(get(), contexto())).status).toBe(404);
  });

  it('anexo: repassa o arquivo; ids inválidos dão 404 sem chamar a API', async () => {
    fetchMock.mockResolvedValue(new Response('conteudo', { status: 200, headers: { 'content-type': 'image/png', 'content-disposition': 'attachment; filename="foto.png"' } }));
    const res = await baixarAnexo(get(), contextoAnexo(ANEXO));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('foto.png');
    expect((fetchMock.mock.calls[0] as [string])[0]).toMatch(new RegExp(`/api/solicitacoes/${ID}/anexos/${ANEXO}$`));

    fetchMock.mockClear();
    expect((await baixarAnexo(get(), contextoAnexo('..%2F..'))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
