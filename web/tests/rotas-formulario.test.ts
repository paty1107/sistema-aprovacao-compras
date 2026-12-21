// @vitest-environment node
import { MENSAGENS } from '@flowdesk/contrato';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE as removerAnexo } from '@/app/api/solicitacoes/[id]/anexos/[anexoId]/route';
import { POST as enviarAnexo } from '@/app/api/solicitacoes/[id]/anexos/route';
import { PUT as salvar } from '@/app/api/solicitacoes/[id]/route';
import { POST as criar } from '@/app/api/solicitacoes/route';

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
const cab = (extra: Record<string, string> = {}, cookie: string | null = 'flowdesk_token=jwt-1') => ({
  'Content-Type': 'application/json',
  host: 'localhost:3000',
  ...(cookie ? { cookie } : {}),
  ...extra,
});
const valido = { titulo: '  Notebooks do time ', justificativa: 'Renovar o parque de equipamentos', itens: [{ descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200' }] };
const req = (metodo: string, corpo: unknown, extra: Record<string, string> = {}, cookie: string | null = 'flowdesk_token=jwt-1') =>
  new Request('http://localhost:3000/api/solicitacoes', { method: metodo, headers: cab(extra, cookie), body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) });
const ctx = { params: Promise.resolve({ id: ID }) };
const corpoEnviado = () => JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);

describe('POST /api/solicitacoes (criar rascunho)', () => {
  it('valida com o schema compartilhado, normaliza e repassa à API com o token do cookie', async () => {
    fetchMock.mockReturnValue(json(201, { id: ID, atualizadoEm: '2026-06-05T15:00:00.000Z' }));
    const res = await criar(req('POST', valido));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: ID });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/solicitacoes$/);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-1');
    expect(corpoEnviado()).toEqual({ titulo: 'Notebooks do time', justificativa: valido.justificativa, itens: [{ descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200.00' }] });
  });

  it('dados inválidos: 422 com as mesmas mensagens do formulário e a API nem é chamada', async () => {
    const res = await criar(req('POST', { titulo: 'ab', justificativa: valido.justificativa, itens: [{ descricao: 'x', quantidade: 0, valorUnitarioEstimado: '1' }] }));
    expect(res.status).toBe(422);
    const corpo = (await res.json()) as { detalhes: { campo: string; mensagem: string }[] };
    expect(corpo.detalhes).toContainEqual({ campo: 'titulo', mensagem: MENSAGENS.tituloCurto });
    expect(corpo.detalhes).toContainEqual({ campo: 'itens.0.quantidade', mensagem: MENSAGENS.quantidadeMinima });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Origin de outro site: 403; sem cookie: 401; JSON ruim: 422', async () => {
    expect((await criar(req('POST', valido, { origin: 'https://site-malicioso.example' }))).status).toBe(403);
    expect((await criar(req('POST', valido, {}, null))).status).toBe(401);
    expect((await criar(req('POST', 'não é json'))).status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('403 da API passa adiante; falha de rede vira 503', async () => {
    fetchMock.mockReturnValueOnce(json(403, { erro: { codigo: 'ACESSO_NEGADO', mensagem: 'Apenas solicitantes podem criar solicitações' } }));
    const r1 = await criar(req('POST', valido));
    expect(r1.status).toBe(403);
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await criar(req('POST', valido))).status).toBe(503);
  });
});

describe('PUT /api/solicitacoes/[id] (salvar rascunho)', () => {
  it('repassa título, justificativa, itens e a versão lida', async () => {
    fetchMock.mockReturnValue(json(200, { id: ID }));
    const res = await salvar(req('PUT', { ...valido, atualizadoEm: '2026-06-05T15:00:00.000Z' }), ctx);
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/api/solicitacoes/${ID}$`));
    expect(init.method).toBe('PUT');
    expect(corpoEnviado()).toMatchObject({ atualizadoEm: '2026-06-05T15:00:00.000Z' });
  });

  it('409 CONCORRENCIA e 409 ETAPA_INVALIDA chegam ao navegador com o código', async () => {
    fetchMock.mockReturnValueOnce(json(409, { erro: { codigo: 'CONCORRENCIA', mensagem: 'alterada' } }));
    const a = await salvar(req('PUT', valido), ctx);
    expect(a.status).toBe(409);
    expect(await a.json()).toMatchObject({ codigo: 'CONCORRENCIA' });
    fetchMock.mockReturnValueOnce(json(409, { erro: { codigo: 'ETAPA_INVALIDA', mensagem: 'enviada' } }));
    expect(((await (await salvar(req('PUT', valido), ctx)).json()) as { codigo: string }).codigo).toBe('ETAPA_INVALIDA');
  });

  it('422 da API repassa os detalhes por campo', async () => {
    fetchMock.mockReturnValue(json(422, { erro: { codigo: 'VALIDACAO', mensagem: 'Dados inválidos', detalhes: [{ campo: 'titulo', mensagem: 'ruim' }, { lixo: 1 }] } }));
    const res = await salvar(req('PUT', valido), ctx);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { detalhes: unknown }).detalhes).toEqual([{ campo: 'titulo', mensagem: 'ruim' }]);
  });

  it('id que não é UUID: 404; Origin estranha: 403', async () => {
    expect((await salvar(req('PUT', valido), { params: Promise.resolve({ id: '../x' }) })).status).toBe(404);
    expect((await salvar(req('PUT', valido, { origin: 'https://evil.example' }), ctx)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('anexos', () => {
  const multipart = (arquivo: File | null, extra: Record<string, string> = {}, cookie: string | null = 'flowdesk_token=jwt-1') => {
    const f = new FormData();
    if (arquivo) f.append('arquivo', arquivo);
    return new Request(`http://localhost:3000/api/solicitacoes/${ID}/anexos`, {
      method: 'POST',
      headers: { host: 'localhost:3000', ...(cookie ? { cookie } : {}), ...extra },
      body: f,
    });
  };

  it('envia o arquivo à API (multipart) e devolve só os campos da tela, sem o nome interno do armazenamento', async () => {
    fetchMock.mockReturnValue(json(201, { id: ANEXO, nomeOriginal: 'proposta.pdf', nomeArquivo: 'segredo-interno.pdf', mimeType: 'application/pdf', tamanhoBytes: 5, criadoEm: '2026-06-05T15:00:00Z', solicitacaoId: ID }));
    const res = await enviarAnexo(multipart(new File(['%PDF-'], 'proposta.pdf', { type: 'application/pdf' })), ctx);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: ANEXO, nomeOriginal: 'proposta.pdf', mimeType: 'application/pdf', tamanhoBytes: 5, criadoEm: '2026-06-05T15:00:00Z' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/api/solicitacoes/${ID}/anexos$`));
    expect(init.body).toBeInstanceOf(FormData);
    expect(((init.body as FormData).get('arquivo') as File).name).toBe('proposta.pdf');
    expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined(); // o fetch define o boundary
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-1');
  });

  it('sem arquivo: 422; maior que 5 MB: 422 sem chamar a API', async () => {
    expect((await enviarAnexo(multipart(null), ctx)).status).toBe(422);
    const grande = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'grande.pdf');
    const res = await enviarAnexo(multipart(grande), ctx);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('TAMANHO_MAXIMO_EXCEDIDO');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a recusa da API (tipo pelo conteúdo) chega com a mensagem', async () => {
    fetchMock.mockReturnValue(json(422, { erro: { codigo: 'TIPO_ARQUIVO_NAO_PERMITIDO', mensagem: 'Tipo de arquivo não permitido. Use PDF, PNG, JPG ou XLSX.' } }));
    const res = await enviarAnexo(multipart(new File(['MZ'], 'x.pdf')), ctx);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ codigo: 'TIPO_ARQUIVO_NAO_PERMITIDO' });
  });

  it('Origin estranha: 403; sem cookie: 401', async () => {
    expect((await enviarAnexo(multipart(new File(['a'], 'a.pdf'), { origin: 'https://evil.example' }), ctx)).status).toBe(403);
    expect((await enviarAnexo(multipart(new File(['a'], 'a.pdf'), {}, null), ctx)).status).toBe(401);
  });

  it('DELETE remove o anexo (204) e confere Origin, cookie e UUIDs', async () => {
    fetchMock.mockReturnValue(Promise.resolve(new Response(null, { status: 204 })));
    const del = (extra: Record<string, string> = {}, cookie: string | null = 'flowdesk_token=jwt-1') =>
      new Request(`http://localhost:3000/api/solicitacoes/${ID}/anexos/${ANEXO}`, { method: 'DELETE', headers: { host: 'localhost:3000', ...(cookie ? { cookie } : {}), ...extra } });
    const c = { params: Promise.resolve({ id: ID, anexoId: ANEXO }) };
    expect((await removerAnexo(del(), c)).status).toBe(204);
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].method).toBe('DELETE');
    expect((await removerAnexo(del({ origin: 'https://evil.example' }), c)).status).toBe(403);
    expect((await removerAnexo(del({}, null), c)).status).toBe(401);
    expect((await removerAnexo(del(), { params: Promise.resolve({ id: ID, anexoId: '../..' }) })).status).toBe(404);
  });
});
