import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { assinarToken } from '../src/lib/jwt.js';
import type { UsuarioRepository } from '../src/repositories/usuario.repository.js';
import { criarAuthService } from '../src/services/auth.service.js';
import { criarDependenciasDeTeste } from './helpers/dependencias.js';

function repoComUsuario(ativo: boolean): UsuarioRepository {
  return {
    buscarPorEmail: async () => null,
    buscarPorId: async (id) =>
      id === 'uuid-1'
        ? { id, nome: 'Bob Gestor', email: 'bob@example.com', senhaHash: 'x', perfil: 'GESTOR', ativo, departamentoId: null }
        : null,
  };
}

const appCom = (repo: UsuarioRepository) =>
  criarApp(criarDependenciasDeTeste({ authService: criarAuthService(repo) }));

describe('GET /api/auth/me', () => {
  it('sem token → 401', async () => {
    const res = await request(appCom(repoComUsuario(true))).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('token válido → dados do usuário (sem senhaHash)', async () => {
    const token = assinarToken({ sub: 'uuid-1', perfil: 'GESTOR' });
    const res = await request(appCom(repoComUsuario(true))).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'uuid-1', nome: 'Bob Gestor', email: 'bob@example.com', perfil: 'GESTOR' });
  });

  it('usuário inativo ou removido → 401', async () => {
    const token = assinarToken({ sub: 'uuid-1', perfil: 'GESTOR' });
    const inativo = await request(appCom(repoComUsuario(false))).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(inativo.status).toBe(401);
    const removido = assinarToken({ sub: 'outro', perfil: 'GESTOR' });
    const res = await request(appCom(repoComUsuario(true))).get('/api/auth/me').set('Authorization', `Bearer ${removido}`);
    expect(res.status).toBe(401);
  });
});

describe('CORS — somente a origem do front', () => {
  const origemFront = env.CORS_ORIGIN.split(',')[0]!.trim();

  it('libera a origem configurada', async () => {
    const res = await request(appCom(repoComUsuario(true))).get('/api/health').set('Origin', origemFront);
    expect(res.headers['access-control-allow-origin']).toBe(origemFront);
  });

  it('não libera outras origens', async () => {
    const res = await request(appCom(repoComUsuario(true))).get('/api/health').set('Origin', 'https://site-malicioso.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('preflight de origem não permitida não recebe cabeçalhos CORS', async () => {
    const res = await request(appCom(repoComUsuario(true)))
      .options('/api/solicitacoes')
      .set('Origin', 'https://site-malicioso.example')
      .set('Access-Control-Request-Method', 'GET');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
