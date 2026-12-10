import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { prisma } from '../../src/lib/prisma.js';

describe('GET /api/health (banco real)', () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('conecta no PostgreSQL de teste e responde 200', async () => {
    const res = await request(criarApp(criarDependencias())).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.banco).toBe('ok');
  });

  it('o banco de teste tem as tabelas da migration', async () => {
    const tabelas = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;

    expect(tabelas.map((t) => t.tablename)).toEqual(
      expect.arrayContaining(['solicitacoes', 'itens_solicitacao', 'historico_etapas', 'cotacoes', 'usuarios']),
    );
  });
});
