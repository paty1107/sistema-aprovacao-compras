import type { PrismaClient } from '../generated/prisma/client.js';

export interface HealthRepository {
  pingBanco(): Promise<void>;
}

export function criarHealthRepository(prisma: PrismaClient): HealthRepository {
  return {
    async pingBanco() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}
