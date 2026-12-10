import type { Etapa, TipoNotificacao } from '../generated/prisma/enums.js';
import { logger } from '../lib/logger.js';
import type { NotificacaoRepository } from '../repositories/notificacao.repository.js';
import type { EmailService } from './email.service.js';

/** Mapeia etapa de destino → TipoNotificacao de transição correspondente. */
const TIPO_POR_ETAPA: Partial<Record<Etapa, TipoNotificacao>> = {
  APROVACAO_GESTOR: 'TRANSICAO_APROVACAO_GESTOR',
  COTACAO: 'TRANSICAO_COTACAO',
  APROVACAO_FINANCEIRA: 'TRANSICAO_APROVACAO_FINANCEIRA',
  CONCLUIDA: 'TRANSICAO_CONCLUIDA',
  REPROVADA: 'TRANSICAO_REPROVADA',
  RASCUNHO: 'TRANSICAO_DEVOLVIDA',
  CANCELADA: 'TRANSICAO_CANCELADA',
};

export interface NotificacaoService {
  /**
   * Chamado logo após uma transição ser persistida. Fire-and-forget:
   * falhas de e-mail são logadas mas nunca propagadas.
   */
  notificarTransicao(
    solicitacaoId: string,
    novaEtapa: Etapa,
    appUrl: string,
    extra?: { motivo?: string; comentario?: string },
  ): Promise<void>;
}

export function criarNotificacaoService(
  repo: NotificacaoRepository,
  emailService: EmailService,
): NotificacaoService {
  return {
    async notificarTransicao(solicitacaoId, novaEtapa, appUrl, extra) {
      const tipo = TIPO_POR_ETAPA[novaEtapa];
      if (!tipo) return;

      try {
        const dest = await repo.buscarDestinatariosEvento(solicitacaoId, novaEtapa);
        if (!dest || dest.emails.length === 0) return;

        const inserido = await repo.tentarRegistrar(solicitacaoId, dest.historicoEtapaId, tipo);
        if (!inserido) return; // outra instância ganhou a corrida

        await emailService.enviarEventoTransicao(dest.emails, {
          numero: dest.numero,
          titulo: dest.titulo,
          etapa: novaEtapa,
          prazo: dest.prazoEtapaAtual,
          linkSolicitacao: `${appUrl}/solicitacoes/${solicitacaoId}`,
          motivo: extra?.motivo,
          comentario: extra?.comentario,
        });
      } catch (err) {
        logger.error({ err, solicitacaoId, novaEtapa }, 'Falha ao enviar e-mail de transição');
      }
    },
  };
}
