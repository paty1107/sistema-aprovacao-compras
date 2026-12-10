import { logger } from '../lib/logger.js';
import type { HealthRepository } from '../repositories/health.repository.js';

export type StatusComponente = 'ok' | 'indisponivel';

export interface ResultadoHealth {
  status: StatusComponente;
  banco: StatusComponente;
  uptimeSegundos: number;
  timestamp: string;
}

export interface HealthService {
  verificar(): Promise<ResultadoHealth>;
}

export function criarHealthService(repo: HealthRepository): HealthService {
  return {
    async verificar() {
      let banco: StatusComponente = 'ok';
      try {
        await repo.pingBanco();
      } catch (err) {
        banco = 'indisponivel';
        logger.error({ err }, 'Health-check: banco de dados indisponível');
      }
      return {
        status: banco,
        banco,
        uptimeSegundos: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    },
  };
}
