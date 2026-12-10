import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { autenticar, autorizar } from '../src/middlewares/autenticar.js';
import { tratarErros } from '../src/middlewares/error-handler.js';
import { assinarToken } from '../src/lib/jwt.js';

function appProtegido(perfisAutorizados?: string[]) {
  const app = express();
  app.use(autenticar);
  if (perfisAutorizados) {
    app.use(autorizar(...(perfisAutorizados as Parameters<typeof autorizar>)));
  }
  app.get('/protegido', (req, res) => {
    res.json({ usuario: req.usuario });
  });
  app.use(tratarErros);
  return app;
}

describe('middleware autenticar', () => {
  it('passa com token válido e popula req.usuario', async () => {
    const token = assinarToken({ sub: 'uuid-10', perfil: 'GESTOR' });

    const res = await request(appProtegido()).get('/protegido').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.usuario).toEqual({ id: 'uuid-10', perfil: 'GESTOR' });
  });

  it('retorna 401 sem cabeçalho Authorization', async () => {
    const res = await request(appProtegido()).get('/protegido');

    expect(res.status).toBe(401);
    expect(res.body.erro.codigo).toBe('NAO_AUTENTICADO');
  });

  it('retorna 401 com token adulterado', async () => {
    const res = await request(appProtegido()).get('/protegido').set('Authorization', 'Bearer token.invalido.xxx');

    expect(res.status).toBe(401);
    expect(res.body.erro.codigo).toBe('TOKEN_INVALIDO');
  });
});

describe('middleware autorizar', () => {
  it('passa quando o perfil está na lista', async () => {
    const token = assinarToken({ sub: 'uuid-11', perfil: 'ADMIN' });

    const res = await request(appProtegido(['ADMIN', 'FINANCEIRO'])).get('/protegido').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
  });

  it('retorna 403 quando o perfil não está na lista', async () => {
    const token = assinarToken({ sub: 'uuid-12', perfil: 'SOLICITANTE' });

    const res = await request(appProtegido(['GESTOR'])).get('/protegido').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body.erro.codigo).toBe('ACESSO_NEGADO');
  });
});
