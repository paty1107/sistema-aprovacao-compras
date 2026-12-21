import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { ErroSetup, executarSetupProducao, lerDadosAdmin, LIMITE_DISPENSA_PADRAO, MENSAGEM_ADMIN_EXISTE, SLA_PADRAO } from '../../prisma/seed/setup-producao.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
const executar = promisify(execFile);

const EMAIL = 'primeiro.admin@setup-producao.test';
const OUTRO_EMAIL = 'outro.admin@setup-producao.test';
const SENHA = 'Senha-Forte-Do-Setup-1';
const ENV = { ADMIN_EMAIL: EMAIL, ADMIN_NOME: 'Primeiro Admin', ADMIN_SENHA: SENHA };
const EMAILS_DO_TESTE = [EMAIL, OUTRO_EMAIL];

// O banco de teste é compartilhado: guarda o que já existe (configuração e ADMINs de outros arquivos) e devolve ao final.
let limiteOriginal = 0;
let slaOriginal: { etapa: 'APROVACAO_GESTOR' | 'COTACAO' | 'APROVACAO_FINANCEIRA'; prazoHoras: number }[] = [];
let adminsOriginais: string[] = [];

async function limparSetup() {
  await prisma.usuario.deleteMany({ where: { email: { in: EMAILS_DO_TESTE } } });
  await prisma.configuracaoSLA.deleteMany();
  await prisma.configuracaoSistema.deleteMany();
}

const rodar = (env: Record<string, string | undefined>, logs: string[] = []) =>
  executarSetupProducao({ prisma, env, log: (m) => logs.push(m), saltRounds: 4 });
const contarAdmins = () => prisma.usuario.count({ where: { perfil: 'ADMIN' } });

async function criarAdminExistente(email = OUTRO_EMAIL) {
  const senhaHash = await bcrypt.hash('SenhaOriginalDoAdmin1', 4);
  await prisma.usuario.create({ data: { nome: 'Admin Que Já Existia', email, senhaHash, perfil: 'ADMIN' } });
  return senhaHash;
}

beforeAll(async () => {
  limiteOriginal = Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira);
  slaOriginal = (await prisma.configuracaoSLA.findMany()).map((c) => ({ etapa: c.etapa as never, prazoHoras: c.prazoHoras }));
  // "Banco sem ADMIN": os ADMINs de outros arquivos de teste ficam temporariamente com outro perfil (sem apagar: há chaves estrangeiras).
  adminsOriginais = (await prisma.usuario.findMany({ where: { perfil: 'ADMIN' }, select: { id: true } })).map((u) => u.id);
  await prisma.usuario.updateMany({ where: { id: { in: adminsOriginais } }, data: { perfil: 'COMPRAS' } });
});
beforeEach(limparSetup);
afterAll(async () => {
  await limparSetup();
  await prisma.usuario.updateMany({ where: { id: { in: adminsOriginais } }, data: { perfil: 'ADMIN' } });
  await prisma.configuracaoSistema.create({ data: { id: 1, limiteDispensaAprovacaoFinanceira: limiteOriginal } });
  await prisma.configuracaoSLA.createMany({ data: slaOriginal });
  await prisma.$disconnect();
});

describe('banco sem ADMIN: cria o primeiro', () => {
  it('cria a configuração padrão, o SLA de cada etapa e um ADMIN (senha guardada só como hash)', async () => {
    const r = await rodar(ENV);
    expect(r).toEqual({ slaCriados: Object.keys(SLA_PADRAO), configuracaoCriada: true, adminCriado: true });
    expect(await contarAdmins()).toBe(1);

    expect(Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira)).toBe(LIMITE_DISPENSA_PADRAO);
    expect(Object.fromEntries((await prisma.configuracaoSLA.findMany()).map((c) => [c.etapa, c.prazoHoras]))).toEqual(SLA_PADRAO);

    const admin = await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(admin).toMatchObject({ nome: 'Primeiro Admin', perfil: 'ADMIN', ativo: true, departamentoId: null });
    expect(admin.senhaHash).not.toContain(SENHA);
    expect(await bcrypt.compare(SENHA, admin.senhaHash)).toBe(true);
  });

  it('o e-mail é gravado em minúsculas e sem espaços nas pontas', async () => {
    await rodar({ ...ENV, ADMIN_EMAIL: `  ${EMAIL.toUpperCase()}  ` });
    expect(await prisma.usuario.count({ where: { email: EMAIL } })).toBe(1);
  });

  it('rodar de novo (mesmas variáveis) não cria nem altera nada', async () => {
    await rodar(ENV);
    const antes = await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } });
    const logs: string[] = [];
    const segunda = await rodar({ ...ENV, ADMIN_SENHA: 'Outra-Senha-Totalmente-Diferente-9', ADMIN_NOME: 'Outro Nome' }, logs);
    expect(segunda).toEqual({ slaCriados: [], configuracaoCriada: false, adminCriado: false });
    expect(await contarAdmins()).toBe(1);
    expect(await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } })).toMatchObject({ senhaHash: antes.senhaHash, nome: 'Primeiro Admin' });
    expect(logs).toContain(MENSAGEM_ADMIN_EXISTE);
  });
});

describe('já existe um ADMIN: não cria outro', () => {
  it('roda com OUTRO e-mail e não cria um segundo ADMIN; mostra a mensagem e não altera o existente', async () => {
    const hash = await criarAdminExistente();
    const logs: string[] = [];
    const r = await rodar(ENV, logs); // ENV usa EMAIL, diferente do admin existente (OUTRO_EMAIL)

    expect(r.adminCriado).toBe(false);
    expect(logs).toContain('Administrador já existe, nada alterado.');
    expect(await contarAdmins()).toBe(1);
    expect(await prisma.usuario.count({ where: { email: EMAIL } })).toBe(0);
    expect(await prisma.usuario.findUniqueOrThrow({ where: { email: OUTRO_EMAIL } })).toMatchObject({ nome: 'Admin Que Já Existia', senhaHash: hash });
  });

  it('a configuração padrão continua sendo criada (e não é sobrescrita depois de alterada)', async () => {
    await criarAdminExistente();
    const primeira = await rodar(ENV);
    expect(primeira).toMatchObject({ configuracaoCriada: true, adminCriado: false });
    expect(await prisma.configuracaoSLA.count()).toBe(3);

    await prisma.configuracaoSistema.update({ where: { id: 1 }, data: { limiteDispensaAprovacaoFinanceira: 7777 } });
    await prisma.configuracaoSLA.update({ where: { etapa: 'COTACAO' }, data: { prazoHoras: 500 } });
    await rodar(ENV);
    expect(Number((await prisma.configuracaoSistema.findUniqueOrThrow({ where: { id: 1 } })).limiteDispensaAprovacaoFinanceira)).toBe(7777);
    expect((await prisma.configuracaoSLA.findUniqueOrThrow({ where: { etapa: 'COTACAO' } })).prazoHoras).toBe(500);
  });

  it('SEM as variáveis e já com ADMIN: termina sem erro e sem alterar o administrador', async () => {
    const hash = await criarAdminExistente();
    const logs: string[] = [];
    await expect(rodar({}, logs)).resolves.toMatchObject({ adminCriado: false });
    expect(logs).toContain(MENSAGEM_ADMIN_EXISTE);
    expect(await contarAdmins()).toBe(1);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { email: OUTRO_EMAIL } })).senhaHash).toBe(hash);
  });

  it('com ADMIN existente, variáveis inválidas (senha curta) também não derrubam o comando', async () => {
    await criarAdminExistente();
    await expect(rodar({ ...ENV, ADMIN_SENHA: 'curta' })).resolves.toMatchObject({ adminCriado: false });
  });

  it('só existe usuário comum com esse e-mail (sem ADMIN): recusa com mensagem clara e não o altera', async () => {
    const hash = await bcrypt.hash('SenhaOriginalDoUsuario1', 4);
    await prisma.usuario.create({ data: { nome: 'Já Existia', email: EMAIL, senhaHash: hash, perfil: 'COMPRAS' } });
    await expect(rodar(ENV)).rejects.toThrow(/já pertence a um usuário que não é administrador/);
    expect(await contarAdmins()).toBe(0);
    expect(await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL } })).toMatchObject({ perfil: 'COMPRAS', senhaHash: hash });
  });
});

describe('execuções simultâneas num banco vazio', () => {
  it('com o mesmo e-mail: exatamente um ADMIN', async () => {
    const resultados = await Promise.all(Array.from({ length: 5 }, () => rodar(ENV)));
    expect(resultados.filter((r) => r.adminCriado)).toHaveLength(1);
    expect(await contarAdmins()).toBe(1);
    expect(await prisma.configuracaoSistema.count()).toBe(1);
    expect(await prisma.configuracaoSLA.count()).toBe(3);
  });

  it('com e-mails DIFERENTES: ainda exatamente um ADMIN (a trava é por "existe algum ADMIN", não por e-mail)', async () => {
    const execucoes = ['a', 'b', 'c', 'd'].map((x) => rodar({ ...ENV, ADMIN_EMAIL: `${x}.concorrente@setup-producao.test` }));
    const resultados = await Promise.all(execucoes);
    try {
      expect(resultados.filter((r) => r.adminCriado)).toHaveLength(1);
      expect(await contarAdmins()).toBe(1);
    } finally {
      await prisma.usuario.deleteMany({ where: { email: { endsWith: '.concorrente@setup-producao.test' } } });
    }
  });
});

describe('validação (sem ADMIN no banco): falha cedo, com mensagem clara, sem tocar no banco', () => {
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

  it('quando a validação falha, nada é criado no banco (nem a configuração)', async () => {
    await rodar({ ...ENV, ADMIN_SENHA: 'curta' }).catch(() => undefined);
    expect(await prisma.configuracaoSistema.count()).toBe(0);
    expect(await prisma.configuracaoSLA.count()).toBe(0);
    expect(await contarAdmins()).toBe(0);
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

  it('sem as variáveis e sem ADMIN: sai com código 1 e a mensagem clara', async () => {
    const erro = (await comando({}).catch((e) => e)) as { code: number; stderr: string };
    expect(erro.code).toBe(1);
    expect(erro.stderr).toContain('ADMIN_EMAIL, ADMIN_NOME, ADMIN_SENHA');
  }, 60_000);

  it('com as variáveis: cria uma vez, repete avisando que já existe, e nunca imprime a senha', async () => {
    const primeira = await comando(ENV);
    expect(primeira.stdout).toContain('Administrador criado');
    const segunda = await comando(ENV);
    expect(segunda.stdout).toContain('Administrador já existe, nada alterado.');
    expect(primeira.stdout + primeira.stderr + segunda.stdout + segunda.stderr).not.toContain(SENHA);
    expect(await contarAdmins()).toBe(1);
  }, 90_000);

  it('sem as variáveis e já com ADMIN: termina com código 0 e sem alterar nada', async () => {
    await criarAdminExistente();
    const r = await comando({}); // rejeitaria (código != 0) se falhasse
    expect(r.stdout).toContain('Administrador já existe, nada alterado.');
    expect(await contarAdmins()).toBe(1);
  }, 60_000);

  it('a senha curta (sem ADMIN) faz o comando falhar com código 1, sem imprimi-la', async () => {
    const erro = (await comando({ ...ENV, ADMIN_SENHA: 'curta123' }).catch((e) => e)) as { code: number; stderr: string };
    expect(erro.code).toBe(1);
    expect(erro.stderr).toContain('ao menos 12 caracteres');
    expect(erro.stderr).not.toContain('curta123');
  }, 60_000);
});
