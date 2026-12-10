import { logger } from '../lib/logger.js';
import type { NotificacaoRepository } from '../repositories/notificacao.repository.js';
import type { EmailService } from './email.service.js';

export interface SlaService {
  /**
   * Verifica prazos próximos (< 24 h) e vencidos.
   * @param agora Data injetável para facilitar testes sem esperar o relógio.
   */
  executarJobSLA(agora?: Date): Promise<void>;

  /**
   * Envia resumo semanal por gestor (e admin).
   * @param agora Data injetável (define a semana: agora-7d → agora).
   */
  executarResumoSemanal(agora?: Date): Promise<void>;
}

export function criarSlaService(
  repo: NotificacaoRepository,
  emailService: EmailService,
  appUrl: string,
): SlaService {
  return {
    async executarJobSLA(agora = new Date()) {
      const janela24h = new Date(agora.getTime() + 24 * 3_600_000);

      const { proximas, vencidas } = await repo.buscarParaAlertaSLA(agora, janela24h);

      let enviados = 0;
      let ignorados = 0;

      for (const s of proximas) {
        try {
          const inserido = await repo.tentarRegistrar(s.id, s.historicoEtapaId, 'PRAZO_PROXIMO');
          if (!inserido) { ignorados++; continue; }

          await emailService.enviarAlertaPrazoProximo([s.responsavelEmail], {
            numero: s.numero,
            titulo: s.titulo,
            etapa: s.etapaAtual,
            prazo: s.prazoEtapaAtual,
            linkSolicitacao: `${appUrl}/solicitacoes/${s.id}`,
          });
          enviados++;
        } catch (err) {
          logger.error({ err, solicitacaoId: s.id }, 'Falha no alerta de prazo próximo');
        }
      }

      for (const s of vencidas) {
        try {
          const inserido = await repo.tentarRegistrar(s.id, s.historicoEtapaId, 'PRAZO_ESTOURADO');
          if (!inserido) { ignorados++; continue; }

          await emailService.enviarAlertaPrazoEstourado([s.responsavelEmail], {
            numero: s.numero,
            titulo: s.titulo,
            etapa: s.etapaAtual,
            prazo: s.prazoEtapaAtual,
            linkSolicitacao: `${appUrl}/solicitacoes/${s.id}`,
          });
          enviados++;
        } catch (err) {
          logger.error({ err, solicitacaoId: s.id }, 'Falha no alerta de prazo estourado');
        }
      }

      logger.info({ enviados, ignorados }, 'Job SLA concluído');
    },

    async executarResumoSemanal(agora = new Date()) {
      const seteDias = new Date(agora.getTime() - 7 * 24 * 3_600_000);

      let enviados = 0;

      try {
        const resumos = await repo.buscarResumoPorGestor(seteDias, agora);

        for (const r of resumos) {
          try {
            const linhas = [
              `Resumo semanal — ${r.departamentoNome}`,
              `Período: ${seteDias.toLocaleDateString('pt-BR')} a ${agora.toLocaleDateString('pt-BR')}`,
              '',
              `Pendentes: ${r.pendentes.length}`,
              ...r.pendentes.map((s) => `  #${s.numero} ${s.titulo} (${s.solicitanteNome})`),
              '',
              `Atrasadas: ${r.atrasadas.length}`,
              ...r.atrasadas.map((s) => `  #${s.numero} ${s.titulo} (${s.solicitanteNome})`),
              '',
              `Concluídas na semana: ${r.concluidasNaSemana.length}`,
              ...r.concluidasNaSemana.map((s) => `  #${s.numero} ${s.titulo}`),
            ].join('\n');

            await emailService.enviarResumoSemanal(
              r.gestorEmail,
              `[FlowDesk] Resumo semanal — ${r.departamentoNome}`,
              linhas,
            );
            enviados++;
          } catch (err) {
            logger.error({ err, gestorEmail: r.gestorEmail }, 'Falha no resumo semanal do gestor');
          }
        }

        const admins = await repo.buscarEmailsAdmin();
        const resumoAdmin = await repo.buscarResumoAdmin(seteDias, agora);

        const corpoAdmin = [
          'Resumo semanal geral — FlowDesk',
          `Período: ${seteDias.toLocaleDateString('pt-BR')} a ${agora.toLocaleDateString('pt-BR')}`,
          '',
          `Pendentes: ${resumoAdmin.pendentes}`,
          `Atrasadas: ${resumoAdmin.atrasadas}`,
          `Concluídas na semana: ${resumoAdmin.concluidasNaSemana}`,
        ].join('\n');

        for (const email of admins) {
          try {
            await emailService.enviarResumoSemanal(
              email,
              '[FlowDesk] Resumo semanal geral',
              corpoAdmin,
            );
            enviados++;
          } catch (err) {
            logger.error({ err, email }, 'Falha no resumo semanal do admin');
          }
        }
      } catch (err) {
        logger.error({ err }, 'Falha ao executar resumo semanal');
      }

      logger.info({ enviados }, 'Resumo semanal concluído');
    },
  };
}
