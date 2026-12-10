import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { criarApp } from '../src/app.js';
import { AppError } from '../src/errors/app-error.js';
import { rotaNaoEncontrada, tratarErros } from '../src/middlewares/error-handler.js';
import type { HealthRepository } from '../src/repositories/health.repository.js';
import { criarHealthService } from '../src/services/health.service.js';
import type { AuthService } from '../src/services/auth.service.js';
import type { CotacaoService } from '../src/services/cotacao.service.js';
import type { DepartamentoService } from '../src/services/departamento.service.js';
import type { PainelService } from '../src/services/painel.service.js';
import type { SolicitacaoService } from '../src/services/solicitacao.service.js';

const authServiceStub: AuthService = {
  login: async () => ({ token: 'stub', usuario: { id: '', nome: '', email: '', perfil: 'SOLICITANTE' } }),
};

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

function appComBanco(repo: HealthRepository) {
  return criarApp({
    healthService: criarHealthService(repo),
    authService: authServiceStub,
    solicitacaoService: solicitacaoServiceStub,
    departamentoService: departamentoServiceStub,
    cotacaoService: cotacaoServiceStub,
    painelService: painelServiceStub,
  });
}

describe('GET /api/health', () => {
  it('retorna 200 quando o banco responde', async () => {
    const app = appComBanco({ pingBanco: async () => {} });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', banco: 'ok' });
    expect(typeof res.body.uptimeSegundos).toBe('number');
    expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
  });

  it('retorna 503 quando o banco está indisponível', async () => {
    const app = appComBanco({
      pingBanco: async () => {
        throw new Error('conexão recusada');
      },
    });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'indisponivel', banco: 'indisponivel' });
  });

  it('inclui cabeçalhos de segurança e não expõe o X-Powered-By', async () => {
    const res = await request(appComBanco({ pingBanco: async () => {} })).get('/api/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('tratamento de erros', () => {
  it('responde 404 em JSON para rota inexistente', async () => {
    const res = await request(appComBanco({ pingBanco: async () => {} })).get('/api/nao-existe');

    expect(res.status).toBe(404);
    expect(res.body.erro).toEqual({
      codigo: 'ROTA_NAO_ENCONTRADA',
      mensagem: 'Rota GET /api/nao-existe não encontrada',
    });
  });

  // App mínima só com os middlewares de erro, para exercitar cada tipo de erro.
  function appQueLanca(erro: unknown) {
    const app = express();
    app.use(express.json());
    app.post('/json', (_req, res) => {
      res.json({ ok: true });
    });
    app.get('/falha', () => {
      throw erro;
    });
    app.use(rotaNaoEncontrada);
    app.use(tratarErros);
    return app;
  }

  it('converte AppError no status e código informados', async () => {
    const res = await request(appQueLanca(new AppError(403, 'Sem permissão', 'PROIBIDO'))).get('/falha');

    expect(res.status).toBe(403);
    expect(res.body.erro).toMatchObject({ codigo: 'PROIBIDO', mensagem: 'Sem permissão' });
  });

  it('converte erro de validação do Zod em 422 com os campos', async () => {
    const resultado = z.object({ titulo: z.string().min(3) }).safeParse({ titulo: 'a' });
    const res = await request(appQueLanca(resultado.error)).get('/falha');

    expect(res.status).toBe(422);
    expect(res.body.erro.codigo).toBe('VALIDACAO');
    expect(res.body.erro.detalhes[0].campo).toBe('titulo');
  });

  it('responde 400 para JSON malformado', async () => {
    const res = await request(appQueLanca(null))
      .post('/json')
      .set('Content-Type', 'application/json')
      .send('{"quebrado":');

    expect(res.status).toBe(400);
    expect(res.body.erro.codigo).toBe('JSON_INVALIDO');
  });

  it('esconde detalhes de erros inesperados (500)', async () => {
    const res = await request(appQueLanca(new Error('segredo interno'))).get('/falha');

    expect(res.status).toBe(500);
    expect(res.body.erro).toEqual({ codigo: 'ERRO_INTERNO', mensagem: 'Erro interno do servidor' });
    expect(JSON.stringify(res.body)).not.toContain('segredo');
  });
});
