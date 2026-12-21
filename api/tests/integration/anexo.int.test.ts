import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { zipSync } from 'fflate';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarAnexoRepository } from '../../src/repositories/anexo.repository.js';
import { criarCotacaoRepository } from '../../src/repositories/cotacao.repository.js';
import { criarDepartamentoRepository } from '../../src/repositories/departamento.repository.js';
import { criarHealthRepository } from '../../src/repositories/health.repository.js';
import { criarPainelRepository } from '../../src/repositories/painel.repository.js';
import { criarSolicitacaoRepository } from '../../src/repositories/solicitacao.repository.js';
import { criarUsuarioRepository } from '../../src/repositories/usuario.repository.js';
import { criarAnexoService } from '../../src/services/anexo.service.js';
import { criarAuthService } from '../../src/services/auth.service.js';
import { criarCotacaoService } from '../../src/services/cotacao.service.js';
import { criarDepartamentoService } from '../../src/services/departamento.service.js';
import { criarHealthService } from '../../src/services/health.service.js';
import { criarPainelService } from '../../src/services/painel.service.js';
import { criarSolicitacaoService } from '../../src/services/solicitacao.service.js';
import { criarLocalStorageService } from '../../src/services/storage.service.js';
import { criarDependenciasDeTeste } from '../helpers/dependencias.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

// ---------------------------------------------------------------------------
// Buffers com magic bytes reais
// ---------------------------------------------------------------------------
const PDF_BUF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 0x20)]);

// PNG com assinatura + IHDR chunk — file-type precisa do chunk para identificar PNG
const PNG_BUF = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG signature
  0x00, 0x00, 0x00, 0x0d,                           // IHDR length (13 bytes)
  0x49, 0x48, 0x44, 0x52,                           // "IHDR"
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,  // width=1, height=1
  0x08, 0x02, 0x00, 0x00, 0x00,                     // bit-depth=8, RGB, no-filter
  0x90, 0x77, 0x53, 0xde,                           // CRC
]);

// JFIF header completo para que file-type identifique como JPEG
const JPG_BUF = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  Buffer.alloc(100, 0),
]);

// XLSX precisa de [Content_Types].xml para distinguir de ZIP genérico
const XLSX_BUF = Buffer.from(
  zipSync({
    '[Content_Types].xml': new TextEncoder().encode(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '</Types>',
    ),
    'xl/workbook.xml': new TextEncoder().encode(
      '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>',
    ),
  }),
);

// Executável Windows (MZ header) renomeado como .pdf — deve ser rejeitado
const EXE_BUF = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(100, 0)]);

// Texto puro — MIME não permitido
const TXT_BUF = Buffer.from('Hello, world! This is not an allowed file type.');

// > 5 MB — deve ser rejeitado pelo multer antes de chegar ao serviço
const BIG_BUF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(6 * 1024 * 1024, 0x20)]);

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

const TEST_URL = process.env.DATABASE_URL ?? '';
const adapter = new PrismaPg({ connectionString: TEST_URL });
const prisma = new PrismaClient({ adapter });

const SENHA = 'Senha@Teste1';
let senhaHash: string;
let app: Express;
let uploadsDir: string;

let ids = {
  dept: '',
  alice: '',  // SOLICITANTE
  bob: '',    // GESTOR (gestor do dept)
  carol: '',  // COMPRAS
  dan: '',    // FINANCEIRO
  admin: '',  // ADMIN
};

let tokens = {
  alice: '',
  bob: '',
  carol: '',
  dan: '',
  admin: '',
};

async function login(email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, senha: SENHA });
  return res.body.token as string;
}

async function criarSolicitacao(token: string): Promise<string> {
  const res = await request(app)
    .post('/api/solicitacoes')
    .set('Authorization', `Bearer ${token}`)
    .send({
      titulo: 'Compra para teste de anexo',
      justificativa: 'Necessário para os testes automatizados',
      itens: [{ descricao: 'Item 1', quantidade: 1, valorUnitarioEstimado: 100 }],
    });
  expect(res.status, `criarSolicitacao falhou: ${JSON.stringify(res.body)}`).toBe(201);
  return res.body.id as string;
}

async function avancarAte(id: string, etapa: 'APROVACAO_GESTOR' | 'COTACAO') {
  await request(app)
    .patch(`/api/solicitacoes/${id}/transicao`)
    .set('Authorization', `Bearer ${tokens.alice}`)
    .send({ acao: 'SUBMETER' });

  if (etapa === 'COTACAO') {
    await request(app)
      .patch(`/api/solicitacoes/${id}/transicao`)
      .set('Authorization', `Bearer ${tokens.bob}`)
      .send({ acao: 'APROVAR_GESTOR' });
    await prisma.cotacao.create({
      data: {
        solicitacaoId: id,
        fornecedor: 'Fornecedor X',
        valorTotal: 9999,
        prazoEntregaDias: 7,
        selecionada: true,
        criadoPorId: ids.carol,
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeAll(async () => {
  uploadsDir = await mkdtemp(join(tmpdir(), 'flowdesk-uploads-test-'));

  senhaHash = await bcrypt.hash(SENHA, 4);

  const dept = await prisma.departamento.create({ data: { nome: `AnexoTeste-${Date.now()}` } });
  ids.dept = dept.id;

  const [alice, bob, carol, dan, admin] = await Promise.all([
    prisma.usuario.create({ data: { nome: 'Alice', email: `alice-anx-${Date.now()}@test.local`, senhaHash, perfil: 'SOLICITANTE', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Bob', email: `bob-anx-${Date.now()}@test.local`, senhaHash, perfil: 'GESTOR', departamentoId: dept.id } }),
    prisma.usuario.create({ data: { nome: 'Carol', email: `carol-anx-${Date.now()}@test.local`, senhaHash, perfil: 'COMPRAS' } }),
    prisma.usuario.create({ data: { nome: 'Dan', email: `dan-anx-${Date.now()}@test.local`, senhaHash, perfil: 'FINANCEIRO' } }),
    prisma.usuario.create({ data: { nome: 'Admin', email: `admin-anx-${Date.now()}@test.local`, senhaHash, perfil: 'ADMIN' } }),
  ]);

  ids = { dept: dept.id, alice: alice.id, bob: bob.id, carol: carol.id, dan: dan.id, admin: admin.id };

  await prisma.departamento.update({ where: { id: dept.id }, data: { gestorId: bob.id } });
  await prisma.configuracaoSistema.upsert({
    where: { id: 1 },
    create: { id: 1, limiteDispensaAprovacaoFinanceira: 5000 },
    update: {},
  });

  // Monta o app com storage apontando para o diretório temporário de testes
  const storage = criarLocalStorageService(uploadsDir);
  const usuarioRepo = criarUsuarioRepository(prisma);
  const solicitacaoRepo = criarSolicitacaoRepository(prisma);
  const cotacaoRepo = criarCotacaoRepository(prisma);
  const solicitacaoService = criarSolicitacaoService(solicitacaoRepo, usuarioRepo);

  app = criarApp(
    criarDependenciasDeTeste({
      healthService: criarHealthService(criarHealthRepository(prisma)),
      authService: criarAuthService(usuarioRepo),
      solicitacaoService,
      departamentoService: criarDepartamentoService(criarDepartamentoRepository(prisma)),
      cotacaoService: criarCotacaoService(cotacaoRepo, solicitacaoRepo, usuarioRepo),
      painelService: criarPainelService(criarPainelRepository(prisma), usuarioRepo),
      anexoService: criarAnexoService(criarAnexoRepository(prisma), solicitacaoService, storage),
    }),
  );

  tokens = {
    alice: await login(alice.email),
    bob: await login(bob.email),
    carol: await login(carol.email),
    dan: await login(dan.email),
    admin: await login(admin.email),
  };
});

beforeEach(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
});

afterAll(async () => {
  await prisma.solicitacao.deleteMany({ where: { departamentoId: ids.dept } });
  await prisma.usuario.deleteMany({ where: { id: { in: Object.values(ids).filter((id) => id !== ids.dept) } } });
  await prisma.departamento.delete({ where: { id: ids.dept } });
  await prisma.$disconnect();
  await rm(uploadsDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Helpers de upload reutilizados em vários testes
// ---------------------------------------------------------------------------

async function uploadArquivo(token: string, solId: string, buf: Buffer, filename: string, mime: string) {
  return request(app)
    .post(`/api/solicitacoes/${solId}/anexos`)
    .set('Authorization', `Bearer ${token}`)
    .attach('arquivo', buf, { filename, contentType: mime });
}

// ---------------------------------------------------------------------------
// Upload — tipos válidos
// ---------------------------------------------------------------------------

describe('POST /api/solicitacoes/:id/anexos — tipos válidos', () => {
  it('aceita PDF', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, PDF_BUF, 'relatorio.pdf', 'application/pdf');
    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('application/pdf');
    expect(res.body.id).toBeTruthy();
    expect(res.body.nomeArquivo).toBeUndefined(); // caminho interno não exposto
  });

  it('aceita PNG', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, PNG_BUF, 'foto.png', 'image/png');
    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('image/png');
  });

  it('aceita JPG', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, JPG_BUF, 'foto.jpg', 'image/jpeg');
    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('image/jpeg');
  });

  it('aceita XLSX', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, XLSX_BUF, 'planilha.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
});

// ---------------------------------------------------------------------------
// Upload — limite de tamanho via multer
// ---------------------------------------------------------------------------

describe('POST /api/solicitacoes/:id/anexos — limite de tamanho', () => {
  it('arquivo > 5 MB → 422 TAMANHO_MAXIMO_EXCEDIDO (rejeitado pelo multer, sem alocar em memória)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, BIG_BUF, 'grande.pdf', 'application/pdf');
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('TAMANHO_MAXIMO_EXCEDIDO');
  });
});

// ---------------------------------------------------------------------------
// Upload — quantidade máxima
// ---------------------------------------------------------------------------

describe('POST /api/solicitacoes/:id/anexos — quantidade máxima', () => {
  it('11º anexo → 422 QUANTIDADE_MAXIMA_ANEXOS', async () => {
    const id = await criarSolicitacao(tokens.alice);

    // Cria 10 registros direto no banco para não depender de 10 uploads HTTP
    await prisma.anexo.createMany({
      data: Array.from({ length: 10 }, (_, i) => ({
        solicitacaoId: id,
        nomeOriginal: `doc${i}.pdf`,
        nomeArquivo: `${randomUUID()}.pdf`,
        mimeType: 'application/pdf',
        tamanhoBytes: 100,
        enviadoPorId: ids.alice,
      })),
    });

    const res = await uploadArquivo(tokens.alice, id, PDF_BUF, 'extra.pdf', 'application/pdf');
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('QUANTIDADE_MAXIMA_ANEXOS');
  });
});

// ---------------------------------------------------------------------------
// Upload — tipo de arquivo não permitido
// ---------------------------------------------------------------------------

describe('POST /api/solicitacoes/:id/anexos — tipo não permitido', () => {
  it('texto puro → 422 TIPO_ARQUIVO_NAO_PERMITIDO', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, TXT_BUF, 'notas.txt', 'text/plain');
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('TIPO_ARQUIVO_NAO_PERMITIDO');
  });

  it('.exe renomeado como .pdf → 422 TIPO_ARQUIVO_NAO_PERMITIDO (magic bytes detectam MZ)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, EXE_BUF, 'malware.pdf', 'application/pdf');
    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('TIPO_ARQUIVO_NAO_PERMITIDO');
  });
});

// ---------------------------------------------------------------------------
// Upload — nome de arquivo malicioso
// ---------------------------------------------------------------------------

describe('POST /api/solicitacoes/:id/anexos — nome de arquivo', () => {
  it('nome com path traversal é sanitizado e nomeArquivo interno usa UUID', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.alice, id, PDF_BUF, '../../etc/passwd.pdf', 'application/pdf');
    expect(res.status).toBe(201);
    // nomeOriginal não deve conter sequência de diretório
    expect(res.body.nomeOriginal).not.toContain('..');
    expect(res.body.nomeOriginal).not.toContain('/');
    // nomeArquivo (UUID interno) não é exposto na resposta pública
    expect(res.body.nomeArquivo).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Upload — regras por etapa
// ---------------------------------------------------------------------------

describe('POST /api/solicitacoes/:id/anexos — validação de etapa', () => {
  it('solicitante em APROVACAO_GESTOR → 409 ETAPA_INVALIDA_PARA_ANEXO', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR');
    const res = await uploadArquivo(tokens.alice, id, PDF_BUF, 'doc.pdf', 'application/pdf');
    expect(res.status).toBe(409);
    expect(res.body.erro.codigo).toBe('ETAPA_INVALIDA_PARA_ANEXO');
  });

  it('COMPRAS pode anexar em COTACAO', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');
    const res = await uploadArquivo(tokens.carol, id, PDF_BUF, 'cotacao.pdf', 'application/pdf');
    expect(res.status).toBe(201);
  });
});

// ---------------------------------------------------------------------------
// Upload — regras por perfil
// ---------------------------------------------------------------------------

describe('POST /api/solicitacoes/:id/anexos — permissão por perfil', () => {
  it('GESTOR não pode anexar → 403 ACESSO_NEGADO (gestor vê a solicitação já enviada do seu dept, mas não tem permissão)', async () => {
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'APROVACAO_GESTOR'); // o gestor só enxerga o que já foi enviado
    const res = await uploadArquivo(tokens.bob, id, PDF_BUF, 'doc.pdf', 'application/pdf');
    expect(res.status).toBe(403);
    expect(res.body.erro.codigo).toBe('ACESSO_NEGADO');
  });

  it('GESTOR não enxerga rascunho nunca enviado → 404', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.bob, id, PDF_BUF, 'doc.pdf', 'application/pdf');
    expect(res.status).toBe(404);
  });

  it('FINANCEIRO não pode anexar → 404 (FINANCEIRO só vê solicitações que chegaram a APROVACAO_FINANCEIRA)', async () => {
    // RASCUNHO não está no historico de APROVACAO_FINANCEIRA → invisível para FINANCEIRO → 404
    const id = await criarSolicitacao(tokens.alice);
    const res = await uploadArquivo(tokens.dan, id, PDF_BUF, 'doc.pdf', 'application/pdf');
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

describe('GET /api/solicitacoes/:id/anexos/:anexoId', () => {
  it('sem token → 401', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const upload = await uploadArquivo(tokens.alice, id, PDF_BUF, 'doc.pdf', 'application/pdf');
    const res = await request(app).get(`/api/solicitacoes/${id}/anexos/${upload.body.id as string}`);
    expect(res.status).toBe(401);
  });

  it('download por perfil que não vê a solicitação → 404', async () => {
    // Carol (COMPRAS) só vê solicitações que passaram por COTACAO
    // Uma solicitação em RASCUNHO não é visível para COMPRAS
    const id = await criarSolicitacao(tokens.alice);
    await uploadArquivo(tokens.alice, id, PDF_BUF, 'doc.pdf', 'application/pdf');

    // Pega o id do anexo com admin (que pode ver tudo)
    const detalhe = await request(app)
      .get(`/api/solicitacoes/${id}`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    const anexoId = detalhe.body.anexos[0].id as string;

    const res = await request(app)
      .get(`/api/solicitacoes/${id}/anexos/${anexoId}`)
      .set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(404);
  });

  it('download com sucesso — headers corretos e corpo presente', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const upload = await uploadArquivo(tokens.alice, id, PDF_BUF, 'relatorio.pdf', 'application/pdf');
    const anexoId = upload.body.id as string;

    const res = await request(app)
      .get(`/api/solicitacoes/${id}/anexos/${anexoId}`)
      .set('Authorization', `Bearer ${tokens.alice}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Remoção
// ---------------------------------------------------------------------------

describe('DELETE /api/solicitacoes/:id/anexos/:anexoId', () => {
  it('solicitante remove seu próprio anexo em RASCUNHO → 204', async () => {
    const id = await criarSolicitacao(tokens.alice);
    const upload = await uploadArquivo(tokens.alice, id, PDF_BUF, 'doc.pdf', 'application/pdf');
    const anexoId = upload.body.id as string;

    const res = await request(app)
      .delete(`/api/solicitacoes/${id}/anexos/${anexoId}`)
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(res.status).toBe(204);

    // Confirma remoção: solicitação não tem mais o anexo
    const detalhe = await request(app)
      .get(`/api/solicitacoes/${id}`)
      .set('Authorization', `Bearer ${tokens.alice}`);
    expect(detalhe.body.anexos).toHaveLength(0);
  });

  it('COMPRAS não pode remover → 403 ACESSO_NEGADO (precisa estar em COTACAO para COMPRAS ver)', async () => {
    // Avança até COTACAO para que COMPRAS possa ver a solicitação
    const id = await criarSolicitacao(tokens.alice);
    await avancarAte(id, 'COTACAO');

    // COMPRAS faz upload de um anexo em COTACAO (permitido)
    const up = await uploadArquivo(tokens.carol, id, PDF_BUF, 'cotacao.pdf', 'application/pdf');
    expect(up.status).toBe(201);
    const anexoId = up.body.id as string;

    // COMPRAS tenta remover — só SOLICITANTE dono pode remover → 403
    const res = await request(app)
      .delete(`/api/solicitacoes/${id}/anexos/${anexoId}`)
      .set('Authorization', `Bearer ${tokens.carol}`);
    expect(res.status).toBe(403);
    expect(res.body.erro.codigo).toBe('ACESSO_NEGADO');
  });
});
