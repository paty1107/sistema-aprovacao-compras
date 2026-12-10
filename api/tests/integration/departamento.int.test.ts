import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp } from '../../src/app.js';
import { criarDependencias } from '../../src/container.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

const TEST_URL = process.env.DATABASE_URL ?? '';
const adapter = new PrismaPg({ connectionString: TEST_URL });
const prisma = new PrismaClient({ adapter });
const app = criarApp(criarDependencias());

let deptId = '';
let token = '';

beforeAll(async () => {
  const hash = '$2a$04$fixedhashforspeed.fixedhashforspeedXXXXXXXXXXXXXXXXXXXX';
  const dept = await prisma.departamento.create({ data: { nome: `Dept-Teste-${Date.now()}` } });
  deptId = dept.id;

  const usuario = await prisma.usuario.create({
    data: { nome: 'Tester', email: `tester-dept-${Date.now()}@test.local`, senhaHash: hash, perfil: 'ADMIN' },
  });

  // login via seed password não funciona com hash fixo — cria token diretamente
  const { assinarToken } = await import('../../src/lib/jwt.js');
  token = assinarToken({ sub: usuario.id, perfil: 'ADMIN' });

  await prisma.usuario.update({ where: { id: usuario.id }, data: { departamentoId: deptId } });
  await prisma.departamento.update({ where: { id: deptId }, data: { gestorId: usuario.id } });
});

afterAll(async () => {
  await prisma.departamento.update({ where: { id: deptId }, data: { gestorId: null } });
  await prisma.usuario.deleteMany({ where: { departamentoId: deptId } });
  await prisma.departamento.delete({ where: { id: deptId } });
  await prisma.$disconnect();
});

describe('GET /api/departamentos', () => {
  it('lista departamentos autenticado → 200 com array', async () => {
    const res = await request(app).get('/api/departamentos').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    const dept = (res.body as { id: string }[]).find((d) => d.id === deptId);
    expect(dept).toBeDefined();
  });

  it('sem token → 401', async () => {
    const res = await request(app).get('/api/departamentos');
    expect(res.status).toBe(401);
  });
});

describe('GET /api/departamentos/:id', () => {
  it('retorna departamento com gestor e membros → 200', async () => {
    const res = await request(app).get(`/api/departamentos/${deptId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(deptId);
    expect(res.body.gestor).toBeDefined();
    expect(Array.isArray(res.body.membros)).toBe(true);
  });

  it('departamento inexistente → 404', async () => {
    const res = await request(app)
      .get('/api/departamentos/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
    expect(res.body.erro.codigo).toBe('NAO_ENCONTRADO');
  });

  it('sem token → 401', async () => {
    const res = await request(app).get(`/api/departamentos/${deptId}`);
    expect(res.status).toBe(401);
  });
});
