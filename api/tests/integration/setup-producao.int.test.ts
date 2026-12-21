import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { ErroSetup, executarSetupProducao, lerDadosAdmin, LIMITE_DISPENSA_PADRAO, SLA_PADRAO } from '../../prisma/seed/setup-producao.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
const executar = promisify(execFile);

const EMAIL = 'primeiro.admin@setup-producao.test';
const SENHA = 'Senha-Forte-Do-Setup-1';
const ENV = { ADMIN_EMAIL: EMAIL, ADMIN_NOME: 'Primeiro Admin', ADMIN_SENHA: SENHA };

// Guarda a configuração que o banco de teste já tem (o setup global a cria) para devolvê-la ao final.
let limiteOriginal = 0;
let slaOriginal: { etapa: 'APROVACAO_GESTOR' | 'COTACAO' | 'APROVACAO_FINANCEIRA'; prazoHoras: number }[] = [];

async function limparSetup() {
  await prisma.usuario.deleteMany({ where: { email: EMAIL } });
  await prisma.configuracaoSLA.deleteMany();
  await prisma.configuracaoSistema.deleteMany();
}

const rodar = (env: Record<string, string | undefined>, logs: string[] = []) =>
  executarSetupProducao({ prisma, env, log: (m) => logs.push(m), saltRounds: 4 });

beforeAll(async () => {
  limiteOriginal = Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira);
  slaOriginal = (await prisma.configuracaoSLA.findMany()).map((c) => ({ etapa: c.etapa as never, prazoHoras: c.prazoHoras }));
});
beforeEach(limparSetup);
afterAll(async () => {
  await limparSetup();
  await prisma.configuracaoSistema.create({ data: { id: 1, limiteDispensaAprovacaoFinanceira: limiteOriginal } });
  await prisma.configuracaoSLA.createMany({ data: slaOriginal });
  await prisma.$disconnect();
});

describe('setup de produção: banco vazio', () => {
  it('cria a configuração padrão, o SLA de cada etapa e o primeiro ADMIN (senha guardada só como hash)', async () => {
    const r = await rodar(ENV);
    expect(r).toEqual({ slaCriados: Object.keys(SLA_PADRAO), configuracaoCriada: true, adminCriado: true });

    expect(Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira)).toBe(LIMITE_DISPENSA_PADRAO);
    const sla = Object.fromEntries((await prisma.configuracaoSLA.findMany()).map((c) => [c.etapa, c.prazoHoras]));
    expect(sla).toEqual(SLA_PADRAO);

    const admin = await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(admin).toMatchObject({ nome: 'Primeiro Admin', perfil: 'ADMIN', ativo: true, departamentoId: null });
    expect(admin.senhaHash).not.toContain(SENHA);
    expect(await bcrypt.compare(SENHA, admin.senhaHash)).toBe(true);
  });

  it('o e-mail é gravado em minúsculas e sem espaços nas pontas', async () => {
    await rodar({ ...ENV, ADMIN_EMAIL: `  ${EMAIL.toUpperCase()}  ` });
    expect(await prisma.usuario.count({ where: { email: EMAIL } })).toBe(1);
  });
});

describe('setup de produção: idempotência', () => {
  it('rodar duas vezes não duplica nada e a segunda não altera nada', async () => {
    await rodar(ENV);
    const antes = await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } });

    const logs: string[] = [];
    const segunda = await rodar({ ...ENV, ADMIN_SENHA: 'Outra-Senha-Totalmente-Diferente-9', ADMIN_NOME: 'Outro Nome' }, logs);
    expect(segunda).toEqual({ slaCriados: [], configuracaoCriada: false, adminCriado: false });

    expect(await prisma.usuario.count({ where: { email: EMAIL } })).toBe(1);
    expect(await prisma.configuracaoSistema.count()).toBe(1);
    expect(await prisma.configuracaoSLA.count()).toBe(3);
    const depois = await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(depois.senhaHash).toBe(antes.senhaHash); // a senha NÃO é redefinida por uma nova execução
    expect(depois.nome).toBe('Primeiro Admin');
    expect(logs.join('\n')).toContain('nada alterado');
  });

  it('não sobrescreve configuração que já foi mudada depois (limite e SLA)', async () => {
    await rodar(ENV);
    await prisma.configuracaoSistema.update({ where: { id: 1 }, data: { limiteDispensaAprovacaoFinanceira: 7777 } });
    await prisma.configuracaoSLA.update({ where: { etapa: 'COTACAO' }, data: { prazoHoras: 500 } });

    await rodar(ENV);

    expect(Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira)).toBe(7777);
    expect((await prisma.configuracaoSLA.findUniqueOrThrow({ where: { etapa: 'COTACAO' } })).prazoHoras).toBe(500);
  });

  it('um usuário que já existe com esse e-mail (mesmo com outro perfil) não é alterado', async () => {
    const hash = await bcrypt.hash('SenhaOriginalDoUsuario1', 4);
    await prisma.usuario.create({ data: { nome: 'Já Existia', email: EMAIL, senhaHash: hash, perfil: 'COMPRAS' } });
    const r = await rodar(ENV);
    expect(r.adminCriado).toBe(false);
    expect(await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } })).toMatchObject({ nome: 'Já Existia', perfil: 'COMPRAS', senhaHash: hash });
  });

  it('execuções simultâneas não duplicam nem quebram', async () => {
    await Promise.all([rodar(ENV), rodar(ENV), rodar(ENV)]);
    expect(await prisma.usuario.count({ where: { email: EMAIL } })).toBe(1);
    expect(await prisma.configuracaoSistema.count()).toBe(1);
    expect(await prisma.configuracaoSLA.count()).toBe(3);
  });
});

describe('setup de produção: validação (falha cedo, com mensagem clara, sem tocar no banco)', () => {
  it('sem as variáveis: diz exatamente quais faltam', async () => {
    await expect(rodar({})).rejects.toThrow(/ADMIN_EMAIL, ADMIN_NOME, ADMIN_SENHA/);
    await expect(rodar({ ADMIN_EMAIL: EMAIL, ADMIN_SENHA: SENHA })).rejects.toThrow(/Defina as variáveis de ambiente: ADMIN_NOME\./);
    await expect(rodar({ ...ENV, ADMIN_SENHA: '   ' })).rejects.toBeInstanceOf(ErroSetup);
  });

  it('senha com menos de 12 caracteres é recusada, sem repetir a senha na mensagem', async () => {
    const curta = 'Curta@12345'; // 11
    const erro = await rodar({ ...ENV, ADMIN_SENHA: curta }).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(ErroSetup);
    expect((erro as Error).message).toContain('ao menos 12 caracteres');
    expect((erro as Error).message).not.toContain(curta);
    expect(() => lerDadosAdmin({ ...ENV, ADMIN_SENHA: 'DozeCaracter' })).not.toThrow(); // 12 passa
  });

  it('e-mail inválido é recusado', async () => {
    await expect(rodar({ ...ENV, ADMIN_EMAIL: 'isso-nao-e-email' })).rejects.toThrow(/ADMIN_EMAIL não é um e-mail válido/);
  });

  it('quando a validação falha, nada é criado no banco', async () => {
    await rodar({ ...ENV, ADMIN_SENHA: 'curta' }).catch(() => undefined);
    expect(await prisma.configuracaoSistema.count()).toBe(0);
    expect(await prisma.configuracaoSLA.count()).toBe(0);
    expect(await prisma.usuario.count({ where: { email: EMAIL } })).toBe(0);
  });

  it('a senha nunca aparece nos logs de uma execução bem-sucedida', async () => {
    const logs: string[] = [];
    await rodar(ENV, logs);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toContain(SENHA);
  });
});

describe('npm run setup:producao (o comando de verdade)', () => {
  const comando = (env: Record<string, string>) =>
    executar('npx', ['tsx', 'prisma/setup-producao.ts'], { env: { PATH: process.env.PATH ?? '', DATABASE_URL: process.env.DATABASE_URL ?? '', ...env }, cwd: process.cwd() });

  it('sem as variáveis: sai com código 1 e a mensagem clara', async () => {
    const erro = (await comando({}).catch((e) => e)) as { code: number; stderr: string };
    expect(erro.code).toBe(1);
    expect(erro.stderr).toContain('ADMIN_EMAIL, ADMIN_NOME, ADMIN_SENHA');
  }, 60_000);

  it('com as variáveis: cria uma vez, repete sem alterar, e nunca imprime a senha', async () => {
    const primeira = await comando(ENV);
    expect(primeira.stdout).toContain('Administrador criado');
    const segunda = await comando(ENV);
    expect(segunda.stdout).toContain('nada alterado');
    expect(primeira.stdout + primeira.stderr + segunda.stdout + segunda.stderr).not.toContain(SENHA);
    expect(await prisma.usuario.count({ where: { email: EMAIL } })).toBe(1);
  }, 90_000);

  it('a senha curta também faz o comando falhar com código 1, sem imprimi-la', async () => {
    const erro = (await comando({ ...ENV, ADMIN_SENHA: 'curta123' }).catch((e) => e)) as { code: number; stderr: string };
    expect(erro.code).toBe(1);
    expect(erro.stderr).toContain('ao menos 12 caracteres');
    expect(erro.stderr).not.toContain('curta123');
  }, 60_000);
});
