/**
 * Inicialização do banco de produção (idempotente). Execute depois das migrações:
 *   ADMIN_EMAIL=... ADMIN_NOME=... ADMIN_SENHA=... npm run setup:producao -w api
 * No Docker: docker compose -f docker-compose.prod.yml --profile setup run --rm setup-producao
 */

import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { ErroSetup, executarSetupProducao } from './seed/setup-producao.js';

config({ quiet: true });

if (!process.env['DATABASE_URL']) {
  console.error('Setup de produção não executado:\n  - Defina a variável de ambiente DATABASE_URL.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }) });

try {
  await executarSetupProducao({ prisma, env: process.env, log: (m) => console.log(`✓ ${m}`) });
} catch (erro) {
  // Só a mensagem do operador, nunca o objeto inteiro (que poderia carregar valores do ambiente).
  console.error(erro instanceof ErroSetup ? erro.message : `Setup de produção falhou: ${erro instanceof Error ? erro.name : 'erro desconhecido'}. Verifique a conexão com o banco e se as migrações já foram aplicadas.`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
