/**
 * Inicialização do banco de PRODUÇÃO (idempotente): cria a configuração padrão (limite de dispensa e SLA de cada
 * etapa) e o PRIMEIRO administrador, a partir de variáveis de ambiente. Roda quantas vezes for preciso.
 *
 * Regra do administrador: só é criado se NÃO existir nenhum usuário com perfil ADMIN. Havendo qualquer ADMIN
 * (mesmo com outro e-mail), nada é criado nem alterado e o comando termina com sucesso, sem sequer exigir as
 * variáveis ADMIN_*. A verificação e a criação são atômicas (trava de aconselhamento do Postgres dentro de uma
 * transação): duas execuções simultâneas num banco vazio criam um único ADMIN.
 *
 * Não depende de src/config/env (nada de JWT_SECRET aqui) e NUNCA escreve a senha em log ou mensagem de erro.
 */

import bcrypt from 'bcryptjs';
import type { PrismaClient } from '../../src/generated/prisma/client.js';

export const LIMITE_DISPENSA_PADRAO = 5000;
/** Prazo (horas) de cada etapa. Valores iniciais: depois de criados, são os da tabela que valem. */
export const SLA_PADRAO = { APROVACAO_GESTOR: 24, COTACAO: 72, APROVACAO_FINANCEIRA: 24 } as const;

export const SENHA_ADMIN_MINIMO = 12;
const SALT_ROUNDS = 12; // o mesmo de src/lib/hash.ts

/** Erro de configuração do operador: a mensagem é feita para ser lida no terminal. */
export class ErroSetup extends Error {}

export interface DadosAdmin {
  email: string;
  nome: string;
  senha: string;
}

/** Lê e valida ADMIN_EMAIL, ADMIN_NOME e ADMIN_SENHA. Junta todos os problemas numa só mensagem. */
export function lerDadosAdmin(env: Record<string, string | undefined>): DadosAdmin {
  const email = env['ADMIN_EMAIL']?.trim().toLowerCase() ?? '';
  const nome = env['ADMIN_NOME']?.trim() ?? '';
  const senha = env['ADMIN_SENHA'] ?? '';

  const faltando = (['ADMIN_EMAIL', 'ADMIN_NOME', 'ADMIN_SENHA'] as const).filter((v) => !env[v]?.trim());
  const problemas: string[] = [];
  if (faltando.length > 0) problemas.push(`Defina as variáveis de ambiente: ${faltando.join(', ')}.`);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problemas.push('ADMIN_EMAIL não é um e-mail válido.');
  if (senha && senha.length < SENHA_ADMIN_MINIMO) problemas.push(`ADMIN_SENHA precisa ter ao menos ${SENHA_ADMIN_MINIMO} caracteres.`);
  if (problemas.length > 0) throw new ErroSetup(`Setup de produção não executado:\n  - ${problemas.join('\n  - ')}`);
  return { email, nome, senha };
}

export interface ResultadoSetup {
  slaCriados: string[];
  configuracaoCriada: boolean;
  adminCriado: boolean;
}

/** Chave da trava que serializa a criação do primeiro ADMIN (qualquer número fixo, exclusivo deste comando). */
const TRAVA_PRIMEIRO_ADMIN = 7_301_001;
export const MENSAGEM_ADMIN_EXISTE = 'Administrador já existe, nada alterado.';

type Leitor = Pick<PrismaClient, 'usuario'>;
const existeAdmin = async (db: Leitor) => (await db.usuario.count({ where: { perfil: 'ADMIN' } })) > 0;

export async function executarSetupProducao({
  prisma,
  env,
  log = () => {},
  saltRounds = SALT_ROUNDS,
}: {
  prisma: PrismaClient;
  env: Record<string, string | undefined>;
  log?: (mensagem: string) => void;
  saltRounds?: number;
}): Promise<ResultadoSetup> {
  // Sem nenhum ADMIN no banco, as variáveis são obrigatórias e são validadas ANTES de tocar no banco (variável
  // faltando não deixa o banco pela metade). Com um ADMIN já existente, o administrador não é assunto deste comando.
  const admin = (await existeAdmin(prisma)) ? null : lerDadosAdmin(env);

  // createMany + skipDuplicates vira INSERT ... ON CONFLICT DO NOTHING: atômico no banco. (O upsert do Prisma faz
  // "buscar e depois inserir", e duas execuções simultâneas esbarrariam na chave única.) O retorno diz o que foi criado.
  const slaCriados: string[] = [];
  for (const [etapa, prazoHoras] of Object.entries(SLA_PADRAO)) {
    const { count } = await prisma.configuracaoSLA.createMany({ data: [{ etapa: etapa as keyof typeof SLA_PADRAO, prazoHoras }], skipDuplicates: true });
    if (count > 0) slaCriados.push(etapa);
  }
  log(slaCriados.length > 0 ? `SLA criado: ${slaCriados.join(', ')}.` : 'SLA já configurado: nada alterado.');

  const { count: configCriada } = await prisma.configuracaoSistema.createMany({
    data: [{ id: 1, limiteDispensaAprovacaoFinanceira: LIMITE_DISPENSA_PADRAO }],
    skipDuplicates: true,
  });
  const configuracaoCriada = configCriada > 0;
  log(configuracaoCriada ? `Limite de dispensa da aprovação financeira definido: R$ ${LIMITE_DISPENSA_PADRAO}.` : 'Configuração do sistema já existe: nada alterado.');

  if (!admin) {
    log(MENSAGEM_ADMIN_EXISTE);
    return { slaCriados, configuracaoCriada, adminCriado: false };
  }

  const senhaHash = await bcrypt.hash(admin.senha, saltRounds); // fora da transação: é a parte lenta
  const adminCriado = await prisma.$transaction(async (tx) => {
    // A trava vale até o fim da transação: quem chega depois espera, e então enxerga o ADMIN já criado.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRAVA_PRIMEIRO_ADMIN})`;
    if (await existeAdmin(tx)) return false;
    if (await tx.usuario.findUnique({ where: { email: admin.email }, select: { id: true } })) {
      throw new ErroSetup(`O e-mail ${admin.email} já pertence a um usuário que não é administrador. Nada foi alterado; use outro ADMIN_EMAIL.`);
    }
    await tx.usuario.create({ data: { nome: admin.nome, email: admin.email, senhaHash, perfil: 'ADMIN' } });
    return true;
  });
  log(
    adminCriado
      ? `Administrador criado: ${admin.email}. Entre com o e-mail em minúsculas e a senha definida em ADMIN_SENHA.`
      : MENSAGEM_ADMIN_EXISTE,
  );

  return { slaCriados, configuracaoCriada, adminCriado };
}
