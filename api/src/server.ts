import { criarApp } from './app.js';
import { env } from './config/env.js';
import { criarDependencias } from './container.js';
import { registrarJobsSLA } from './jobs/sla.cron.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';

const deps = criarDependencias();
const app = criarApp(deps);

if (env.NODE_ENV !== 'test') {
  registrarJobsSLA(deps.slaService);
}

const server = app.listen(env.PORT, () => {
  logger.info(`API FlowDesk ouvindo em http://localhost:${env.PORT}`);
});

async function encerrar(sinal: string) {
  logger.info(`${sinal} recebido, encerrando...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  // Garante a saída mesmo se alguma conexão ficar presa.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void encerrar('SIGTERM'));
process.on('SIGINT', () => void encerrar('SIGINT'));
