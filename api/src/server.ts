import { criarApp } from './app.js';
import { env } from './config/env.js';
import { criarDependencias } from './container.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';

const app = criarApp(criarDependencias());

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
