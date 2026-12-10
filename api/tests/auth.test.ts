import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.js';
import { criarHealthService } from '../src/services/health.service.js';
import { criarAuthService } from '../src/services/auth.service.js';
import type { CotacaoService } from '../src/services/cotacao.service.js';
import type { DepartamentoService } from '../src/services/departamento.service.js';
import type { PainelService } from '../src/services/painel.service.js';
import type { SolicitacaoService } from '../src/services/solicitacao.service.js';
import type { UsuarioRepository } from '../src/repositories/usuario.repository.js';
import { hashearSenha } from '../src/lib/hash.js';
import { assinarToken, verificarToken } from '../src/lib/jwt.js';

// Repo de saúde mínimo para montar o app
const healthRepo = { pingBanco: async () => {} };

const solicitacaoServiceStub: SolicitacaoService = {
  criar: async () => ({}),
  buscarPorId: async () => ({}),
  listar: async () => ({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 } }),
  transicionar: async () => ({}),
  adicionarItem: async () => ({}),
  removerItem: async () => ({}),
};

const departamentoServiceStub: DepartamentoService = {
  listar: async () => [],
  buscarPorId: async () => ({}),
};

const cotacaoServiceStub: CotacaoService = {
  listar: async () => [],
  criar: async () => ({}),
  atualizar: async () => ({}),
  selecionar: async () => ({}),
};

const painelServiceStub: PainelService = {
  buscarMetricas: async () => ({
    totalPorEtapa: [],
    atrasadasPorEtapa: [],
    tempoMedioAprovacaoHoras: null,
    valorAprovadoPorMes: [],
    topDepartamentos: [],
  }),
};

async function appComRepo(repo: UsuarioRepository) {
  return criarApp({
    healthService: criarHealthService(healthRepo),
    authService: criarAuthService(repo),
    solicitacaoService: solicitacaoServiceStub,
    departamentoService: departamentoServiceStub,
    cotacaoService: cotacaoServiceStub,
    painelService: painelServiceStub,
  });
}

describe('POST /api/auth/login', () => {
  it('retorna 200 e token para credenciais válidas', async () => {
    const hash = await hashearSenha('senha123');
    const repo: UsuarioRepository = {
      buscarPorEmail: async () => ({
        id: 'uuid-1',
        nome: 'Alice',
        email: 'alice@example.com',
        senhaHash: hash,
        perfil: 'SOLICITANTE',
        ativo: true,
        departamentoId: null,
      }),
      buscarPorId: async () => null,
    };
    const app = await appComRepo(repo);

    const res = await request(app).post('/api/auth/login').send({ email: 'alice@example.com', senha: 'senha123' });

    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.usuario).toMatchObject({ id: 'uuid-1', nome: 'Alice', email: 'alice@example.com', perfil: 'SOLICITANTE' });
  });

  it('retorna 401 para senha errada', async () => {
    const hash = await hashearSenha('senha123');
    const repo: UsuarioRepository = {
      buscarPorEmail: async () => ({
        id: 'uuid-1',
        nome: 'Alice',
        email: 'alice@example.com',
        senhaHash: hash,
        perfil: 'SOLICITANTE',
        ativo: true,
        departamentoId: null,
      }),
      buscarPorId: async () => null,
    };
    const app = await appComRepo(repo);

    const res = await request(app).post('/api/auth/login').send({ email: 'alice@example.com', senha: 'errada' });

    expect(res.status).toBe(401);
    expect(res.body.erro.codigo).toBe('CREDENCIAIS_INVALIDAS');
  });

  it('retorna 401 para usuário inexistente', async () => {
    const repo: UsuarioRepository = {
      buscarPorEmail: async () => null,
      buscarPorId: async () => null,
    };
    const app = await appComRepo(repo);

    const res = await request(app).post('/api/auth/login').send({ email: 'naoexiste@example.com', senha: 'qualquer' });

    expect(res.status).toBe(401);
    expect(res.body.erro.codigo).toBe('CREDENCIAIS_INVALIDAS');
  });

  it('retorna 401 para usuário inativo', async () => {
    const hash = await hashearSenha('senha123');
    const repo: UsuarioRepository = {
      buscarPorEmail: async () => ({
        id: 'uuid-2',
        nome: 'Bob',
        email: 'bob@example.com',
        senhaHash: hash,
        perfil: 'GESTOR',
        ativo: false,
        departamentoId: null,
      }),
      buscarPorId: async () => null,
    };
    const app = await appComRepo(repo);

    const res = await request(app).post('/api/auth/login').send({ email: 'bob@example.com', senha: 'senha123' });

    expect(res.status).toBe(401);
    expect(res.body.erro.codigo).toBe('CREDENCIAIS_INVALIDAS');
  });

  it('retorna 422 para email inválido', async () => {
    const repo: UsuarioRepository = {
      buscarPorEmail: async () => null,
      buscarPorId: async () => null,
    };
    const app = await appComRepo(repo);

    const res = await request(app).post('/api/auth/login').send({ email: 'nao-eh-email', senha: '123' });

    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('VALIDACAO');
  });
});

describe('assinarToken / verificarToken', () => {
  it('o token gerado contém o sub e perfil corretos', () => {
    const token = assinarToken({ sub: 'uuid-99', perfil: 'ADMIN' });
    const payload = verificarToken(token);

    expect(payload.sub).toBe('uuid-99');
    expect(payload.perfil).toBe('ADMIN');
  });

  it('verificarToken lança para token adulterado', () => {
    expect(() => verificarToken('token.invalido.assinatura')).toThrow();
  });
});
