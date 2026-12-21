/**
 * Inicialização do banco de PRODUÇÃO (idempotente): cria a configuração padrão (limite de dispensa e SLA de cada
 * etapa) e o primeiro administrador, a partir de variáveis de ambiente. Roda quantas vezes for preciso:
 * o que já existe NÃO é alterado (nem a configuração, nem a senha ou o perfil de um usuário existente).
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
  // Valida ANTES de tocar no banco: variável faltando não deixa o banco pela metade.
  const admin = lerDadosAdmin(env);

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

  // Se o e-mail já existe (mesmo com outro perfil), nada é tocado: nem senha, nem nome, nem perfil.
  const senhaHash = await bcrypt.hash(admin.senha, saltRounds);
  const { count: usuariosCriados } = await prisma.usuario.createMany({
    data: [{ nome: admin.nome, email: admin.email, senhaHash, perfil: 'ADMIN' }],
    skipDuplicates: true,
  });
  const adminCriado = usuariosCriados > 0;
  log(
    adminCriado
      ? `Administrador criado: ${admin.email}. Entre com o e-mail em minúsculas e a senha definida em ADMIN_SENHA.`
      : `O usuário ${admin.email} já existe: nada alterado (a senha e o perfil não são tocados).`,
  );

  return { slaCriados, configuracaoCriada, adminCriado };
}
