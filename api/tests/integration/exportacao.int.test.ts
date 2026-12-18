import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { extractText, getDocumentProxy } from 'unpdf';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' });
const prisma = new PrismaClient({ adapter });
const app = criarApp(criarDependencias());

const SENHA = 'Senha@Export1';
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let ids = { dept: '', deptOutro: '', alice: '', eve: '', bob: '', carol: '', dan: '', admin: '' };
let tokens = { alice: '', eve: '', bob: '', carol: '', dan: '', admin: '' };

async function login(email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, senha: SENHA });
  return res.body.token as string;
}

const binario = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

function get(url: string, token?: string) {
  const req = request(app).get(url).buffer(true).parse(binario);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
}

async function criar(token: string, titulo: string, itens?: { descricao: string; quantidade: number; valorUnitarioEstimado: number }[]) {
  const res = await request(app)
    .post('/api/solicitacoes')
    .set('Authorization', `Bearer ${token}`)
    .send({
      titulo,
      justificativa: 'Justificativa para teste de exportação',
      itens: itens ?? [{ descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: 150 }],
    });
  return res.body.id as string;
}

async function transicionar(id: string, token: string, acao: string) {
  await request(app).patch(`/api/solicitacoes/${id}/transicao`).set('Authorization', `Bearer ${token}`).send({ acao });
}

async function textoPdf(buf: Buffer): Promise<{ paginas: string[]; total: number }> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text, totalPages } = await extractText(pdf, { mergePages: false });
  return { paginas: text as string[], total: totalPages };
}

async function lerXlsx(buf: Buffer): Promise<ExcelJS.Worksheet> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb.worksheets[0]!;
}

beforeAll(async () => {
  const senhaHash = await bcrypt.hash(SENHA, 4);
  const t = Date.now();
  const dept = await prisma.departamento.create({ data: { nome: `Export-${t}` } });
  const deptOutro = await prisma.departamento.create({ data: { nome: `ExportOutro-${t}` } });
  const mk = (nome: string, perfil: 'SOLICITANTE' | 'GESTOR' | 'COMPRAS' | 'FINANCEIRO' | 'ADMIN', departamentoId?: string) =>
    prisma.usuario.create({ data: { nome, email: `${nome.toLowerCase().replace(' ', '-')}-${t}@test.local`, senhaHash, perfil, departamentoId } });
  const [alice, eve, bob, carol, dan, admin] = await Promise.all([
    mk('Alice E', 'SOLICITANTE', dept.id),
    mk('Eve E', 'SOLICITANTE', deptOutro.id),
    mk('Bob E', 'GESTOR', dept.id),
    mk('Carol E', 'COMPRAS'),
    mk('Dan E', 'FINANCEIRO'),
    mk('Admin E', 'ADMIN'),
  ]);
  ids = { dept: dept.id, deptOutro: deptOutro.id, alice: alice.id, eve: eve.id, bob: bob.id, carol: carol.id, dan: dan.id, admin: admin.id };
  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: bob.id } });
  await prisma.configuracaoSistema.upsert({ where: { id: 1 }, create: { id: 1, limiteDispensaAprovacaoFinanceira: 5000 }, update: {} });
  tokens = {
    alice: await login(alice.email), eve: await login(eve.email), bob: await login(bob.email),
    carol: await login(carol.email), dan: await login(dan.email), admin: await login(admin.email),
  };
});

const deptIds = () => [ids.dept, ids.deptOutro];
beforeEach(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: { in: deptIds() } } });
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: { in: deptIds() } } });
  await prisma.departamento.updateMany({ where: { id: ids.dept }, data: { gestorId: null } });
  await prisma.usuario.deleteMany({ where: { id: { in: [ids.alice, ids.eve, ids.bob, ids.carol, ids.dan, ids.admin] } } });
  await prisma.departamento.deleteMany({ where: { id: { in: deptIds() } } });
  await prisma.$disconnect();
});

// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes/:id/pdf', () => {
  it('sem token → 401', async () => {
    const id = await criar(tokens.alice, 'Sem token');
    expect((await get(`/api/solicitacoes/${id}/pdf`)).status).toBe(401);
  });

  it('gera PDF com headers corretos e conteúdo completo', async () => {
    const id = await criar(tokens.alice, 'Compra de notebooks');
    await transicionar(id, tokens.alice, 'SUBMETER');
    await transicionar(id, tokens.bob, 'APROVAR_GESTOR');
    await prisma.cotacao.createMany({
      data: [
        { solicitacaoId: id, fornecedor: 'Fornecedor Alfa', valorTotal: 280, prazoEntregaDias: 5, selecionada: true, criadoPorId: ids.carol },
        { solicitacaoId: id, fornecedor: 'Fornecedor Beta', valorTotal: 310, prazoEntregaDias: 9, selecionada: false, criadoPorId: ids.carol },
      ],
    });

    const res = await get(`/api/solicitacoes/${id}/pdf`, tokens.alice);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/pdf/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="solicitacao-\d+\.pdf"$/);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const { paginas, total } = await textoPdf(res.body as Buffer);
    const texto = paginas.join('\n');
    expect(total).toBe(1);
    expect(texto).toMatch(/Solicitação Nº \d+/);
    expect(texto).toContain('Compra de notebooks');
    expect(texto).toContain('Alice E');
    expect(texto).toContain(`Export-`);
    expect(texto).toContain('Cotação');
    expect(texto).toContain('Notebook');
    expect(texto).toMatch(/R\$\s*150,00/);
    expect(texto).toMatch(/R\$\s*300,00/); // subtotal e total
    expect(texto).toContain('Total estimado');
    expect(texto).toContain('Fornecedor Alfa (selecionada)');
    expect(texto).toContain('Fornecedor Beta');
    expect(texto).not.toContain('Fornecedor Beta (selecionada)');
    expect(texto).toMatch(/Rascunho > Aprovação do Gestor/);
    expect(texto).toMatch(/Aprovação do Gestor > Cotação/);
    expect(texto).toContain('Prazo da etapa');
    expect(texto).toContain('Página 1 de 1');
    expect(texto).toMatch(/Gerado em \d{2}\/\d{2}\/\d{4}/);
  });

  it('PDF longo: várias páginas, sem página em branco, rodapé "Página X de Y"', async () => {
    const itens = Array.from({ length: 70 }, (_, i) => ({ descricao: `Item número ${i + 1}`, quantidade: 1, valorUnitarioEstimado: 10 }));
    const id = await criar(tokens.alice, 'Muitos itens', itens);
    const res = await get(`/api/solicitacoes/${id}/pdf`, tokens.alice);
    expect(res.status).toBe(200);
    const { paginas, total } = await textoPdf(res.body as Buffer);
    expect(total).toBeGreaterThan(1);
    paginas.forEach((p, i) => {
      expect(p.trim().length).toBeGreaterThan(0);
      expect(p).toContain(`Página ${i + 1} de ${total}`);
    });
    expect(paginas.join('\n')).toContain('Item número 70');
    expect(paginas.join('\n')).toMatch(/Total estimado/);
  });

  it('usa o fuso America/Sao_Paulo nas datas', async () => {
    const id = await criar(tokens.alice, 'Fuso');
    // 2026-03-10 01:30 UTC = 09/03/2026 22:30 em São Paulo
    await prisma.solicitacao.update({ where: { id }, data: { criadoEm: new Date('2026-03-10T01:30:00Z') } });
    const res = await get(`/api/solicitacoes/${id}/pdf`, tokens.alice);
    const { paginas } = await textoPdf(res.body as Buffer);
    expect(paginas.join('\n')).toMatch(/09\/03\/2026,? 22:30/);
  });

  it('404 para quem não enxerga a solicitação', async () => {
    const id = await criar(tokens.alice, 'Privada');
    expect((await get(`/api/solicitacoes/${id}/pdf`, tokens.eve)).status).toBe(404);
    expect((await get(`/api/solicitacoes/${id}/pdf`, tokens.carol)).status).toBe(404); // COMPRAS não vê rascunho
    expect((await get(`/api/solicitacoes/${id}/pdf`, tokens.admin)).status).toBe(200);
    expect((await get(`/api/solicitacoes/${id}/pdf`, tokens.bob)).status).toBe(404); // gestor não vê rascunho nunca enviado
    await transicionar(id, tokens.alice, 'SUBMETER');
    expect((await get(`/api/solicitacoes/${id}/pdf`, tokens.bob)).status).toBe(200); // depois de enviada, o gestor do depto vê
  });

  it('404 para id inexistente ou malformado', async () => {
    expect((await get('/api/solicitacoes/00000000-0000-4000-8000-000000000000/pdf', tokens.admin)).status).toBe(404);
    expect((await get('/api/solicitacoes/nao-e-uuid/pdf', tokens.admin)).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/solicitacoes/exportar.xlsx', () => {
  it('sem token → 401', async () => {
    expect((await get('/api/solicitacoes/exportar.xlsx')).status).toBe(401);
  });

  it('headers corretos e planilha legível com colunas, congelamento, autofiltro e formatos', async () => {
    const id = await criar(tokens.alice, 'Planilha A');
    await transicionar(id, tokens.alice, 'SUBMETER');
    await criar(tokens.alice, 'Planilha B', [{ descricao: 'Mouse', quantidade: 3, valorUnitarioEstimado: 20.5 }]);

    const res = await get('/api/solicitacoes/exportar.xlsx', tokens.admin);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain(MIME_XLSX);
    expect(res.headers['content-disposition']).toBe('attachment; filename="solicitacoes.xlsx"');

    const ws = await lerXlsx(res.body as Buffer);
    const cab = (ws.getRow(1).values as unknown[]).slice(1);
    expect(cab).toEqual([
      'Número', 'Título', 'Solicitante', 'Departamento', 'Etapa',
      'Valor estimado (itens)', 'Valor cotado', 'Prazo', 'Atrasada', 'Criado em',
    ]);
    expect(ws.getRow(1).font?.bold).toBe(true);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(ws.autoFilter).toBeTruthy();
    // largura suficiente para o botão do autofiltro não cobrir o título
    cab.forEach((h, i) => expect(ws.getColumn(i + 1).width ?? 0).toBeGreaterThanOrEqual(String(h).length + 4));
    expect(ws.getColumn(6).numFmt).toContain('R$');
    expect(ws.getColumn(7).numFmt).toContain('R$');
    expect(ws.getColumn(8).numFmt).toContain('dd/mm/yyyy');
    expect(ws.getColumn(10).numFmt).toContain('dd/mm/yyyy');

    const linhas: Record<string, ExcelJS.Row> = {};
    ws.eachRow((r, n) => { if (n > 1) linhas[String(r.getCell(2).value)] = r; });
    const a = linhas['Planilha A']!;
    const b = linhas['Planilha B']!;
    expect(a.getCell(3).value).toBe('Alice E');
    expect(a.getCell(5).value).toBe('Aprovação do Gestor');
    expect(a.getCell(6).value).toBe(300);
    expect(a.getCell(7).value).toBeNull();
    expect(a.getCell(8).value).toBeInstanceOf(Date);
    expect(a.getCell(9).value).toBe('Não');
    expect(b.getCell(5).value).toBe('Rascunho');
    expect(b.getCell(6).value).toBe(61.5);
    expect(b.getCell(8).value).toBeNull();
    expect(b.getCell(10).value).toBeInstanceOf(Date);
  });

  it('valor cotado reflete a cotação selecionada', async () => {
    const id = await criar(tokens.alice, 'Com cotação');
    await prisma.cotacao.create({ data: { solicitacaoId: id, fornecedor: 'F', valorTotal: 777.77, prazoEntregaDias: 3, selecionada: true, criadoPorId: ids.carol } });
    const ws = await lerXlsx((await get('/api/solicitacoes/exportar.xlsx', tokens.admin)).body as Buffer);
    let achou = false;
    ws.eachRow((r) => { if (r.getCell(2).value === 'Com cotação') { achou = true; expect(r.getCell(7).value).toBe(777.77); } });
    expect(achou).toBe(true);
  });

  it('"=CMD()" é exportado como texto, não como fórmula', async () => {
    await criar(tokens.alice, '=CMD()');
    await criar(tokens.alice, '@SUM(1+1)');
    const res = await get('/api/solicitacoes/exportar.xlsx', tokens.admin);
    const ws = await lerXlsx(res.body as Buffer);
    const titulos: unknown[] = [];
    ws.eachRow((r, n) => {
      if (n === 1) return;
      const cell = r.getCell(2);
      expect(cell.type).toBe(ExcelJS.ValueType.String);
      expect(cell.formula).toBeUndefined();
      titulos.push(cell.value);
    });
    expect(titulos).toContain("'=CMD()");
    expect(titulos).toContain("'@SUM(1+1)");

    // e no XML cru nenhuma célula é fórmula
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    expect(JSON.stringify(wb.worksheets[0]!.getRow(2).values)).not.toContain('"formula"');
  });

  it('atrasada: mesma regra da listagem; etapa final nunca é atrasada', async () => {
    const atrasada = await criar(tokens.alice, 'Atrasada sim');
    await transicionar(atrasada, tokens.alice, 'SUBMETER');
    await prisma.solicitacao.update({ where: { id: atrasada }, data: { prazoEtapaAtual: new Date(Date.now() - 3_600_000) } });
    const noPrazo = await criar(tokens.alice, 'No prazo');
    await transicionar(noPrazo, tokens.alice, 'SUBMETER');
    await prisma.solicitacao.update({ where: { id: noPrazo }, data: { prazoEtapaAtual: new Date(Date.now() + 3_600_000) } });
    const cancelada = await criar(tokens.alice, 'Cancelada com prazo vencido');
    await prisma.solicitacao.update({ where: { id: cancelada }, data: { etapaAtual: 'CANCELADA', prazoEtapaAtual: new Date(Date.now() - 3_600_000) } });

    const ws = await lerXlsx((await get('/api/solicitacoes/exportar.xlsx', tokens.admin)).body as Buffer);
    const mapa: Record<string, unknown> = {};
    ws.eachRow((r, n) => { if (n > 1) mapa[String(r.getCell(2).value)] = r.getCell(9).value; });
    expect(mapa['Atrasada sim']).toBe('Sim');
    expect(mapa['No prazo']).toBe('Não');
    expect(mapa['Cancelada com prazo vencido']).toBe('Não');

    // mesma regra da listagem: ?atrasadas=true devolve só a atrasada
    const filtrado = await lerXlsx((await get('/api/solicitacoes/exportar.xlsx?atrasadas=true', tokens.admin)).body as Buffer);
    const titulos: unknown[] = [];
    filtrado.eachRow((r, n) => { if (n > 1) titulos.push(r.getCell(2).value); });
    expect(titulos).toContain('Atrasada sim');
    expect(titulos).not.toContain('No prazo');
  });

  it('aplica os mesmos filtros da listagem (etapa, departamento, busca)', async () => {
    const s = await criar(tokens.alice, 'Filtro submetida');
    await transicionar(s, tokens.alice, 'SUBMETER');
    await criar(tokens.alice, 'Filtro rascunho');
    await criar(tokens.eve, 'Outro depto');

    const titulos = async (qs: string) => {
      const ws = await lerXlsx((await get(`/api/solicitacoes/exportar.xlsx?${qs}`, tokens.admin)).body as Buffer);
      const t: string[] = [];
      ws.eachRow((r, n) => { if (n > 1) t.push(String(r.getCell(2).value)); });
      return t.sort();
    };
    expect(await titulos(`etapa=RASCUNHO&departamentoId=${ids.dept}`)).toEqual(['Filtro rascunho']);
    expect(await titulos(`departamentoId=${ids.deptOutro}`)).toEqual(['Outro depto']);
    expect(await titulos(`busca=submetida&departamentoId=${ids.dept}`)).toEqual(['Filtro submetida']);
  });

  it('filtro inválido → 422', async () => {
    expect((await get('/api/solicitacoes/exportar.xlsx?etapa=INEXISTENTE', tokens.admin)).status).toBe(422);
  });

  it('respeita a visibilidade por perfil', async () => {
    await criar(tokens.alice, 'Rascunho da Alice');
    const enviada = await criar(tokens.alice, 'Da Alice');
    await transicionar(enviada, tokens.alice, 'SUBMETER');
    await criar(tokens.eve, 'Da Eve');
    const titulos = async (token: string) => {
      const res = await get('/api/solicitacoes/exportar.xlsx', token);
      expect(res.status).toBe(200);
      const ws = await lerXlsx(res.body as Buffer);
      const t: string[] = [];
      ws.eachRow((r, n) => { if (n > 1) t.push(String(r.getCell(2).value)); });
      return t;
    };
    expect((await titulos(tokens.alice)).sort()).toEqual(['Da Alice', 'Rascunho da Alice']);
    expect(await titulos(tokens.eve)).toEqual(['Da Eve']);
    expect(await titulos(tokens.bob)).toEqual(['Da Alice']);      // gestor: só o depto e só o que já foi enviado
    // COMPRAS não vê rascunhos; ADMIN vê tudo (o banco é compartilhado com outras suítes, então usamos contains)
    const compras = await titulos(tokens.carol);
    expect(compras).not.toContain('Da Alice');
    expect(compras).not.toContain('Da Eve');
    expect(await titulos(tokens.admin)).toEqual(expect.arrayContaining(['Da Alice', 'Rascunho da Alice', 'Da Eve']));
  });

  it('"aguardando minha ação" restringe a exportação ao recorte do perfil', async () => {
    await criar(tokens.alice, 'Rascunho da Alice');
    const noGestor = await criar(tokens.alice, 'No gestor');
    await transicionar(noGestor, tokens.alice, 'SUBMETER');
    const titulos = async (token: string) => {
      const res = await get('/api/solicitacoes/exportar.xlsx?aguardandoMinhaAcao=true', token);
      expect(res.status).toBe(200);
      const ws = await lerXlsx(res.body as Buffer);
      const t: string[] = [];
      ws.eachRow((r, n) => { if (n > 1) t.push(String(r.getCell(2).value)); });
      return t;
    };
    expect(await titulos(tokens.alice)).toEqual(['Rascunho da Alice']);
    expect(await titulos(tokens.bob)).toEqual(['No gestor']);
  });

  it('não confunde /exportar.xlsx com /:id', async () => {
    const res = await get('/api/solicitacoes/exportar.xlsx', tokens.admin);
    expect(res.headers['content-type']).toContain(MIME_XLSX);
  });
});
