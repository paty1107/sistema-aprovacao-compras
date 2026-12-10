import cron from 'node-cron';
import { logger } from '../lib/logger.js';
import type { SlaService } from '../services/sla.service.js';

/** Registra os jobs de SLA. Nunca chamado em NODE_ENV=test. */
export function registrarJobsSLA(slaService: SlaService): void {
  // De hora em hora: alertas de prazo próximo e vencido.
  cron.schedule(
    '0 * * * *',
    () => {
      void slaService.executarJobSLA().catch((err) => {
        logger.error({ err }, 'Erro não tratado no job SLA');
      });
    },
    { timezone: 'America/Sao_Paulo' },
  );

  // Segunda-feira às 8h: resumo semanal.
  cron.schedule(
    '0 8 * * 1',
    () => {
      void slaService.executarResumoSemanal().catch((err) => {
        logger.error({ err }, 'Erro não tratado no job resumo semanal');
      });
    },
    { timezone: 'America/Sao_Paulo' },
  );

  logger.info('Jobs de SLA registrados');
}
