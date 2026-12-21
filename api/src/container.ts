import type { Dependencias } from './app.js';
import { env } from './config/env.js';
import { criarTransport } from './lib/mailer.js';
import { prisma } from './lib/prisma.js';
import { criarAnexoRepository } from './repositories/anexo.repository.js';
import { criarCotacaoRepository } from './repositories/cotacao.repository.js';
import { criarDepartamentoRepository } from './repositories/departamento.repository.js';
import { criarHealthRepository } from './repositories/health.repository.js';
import { criarNotificacaoRepository } from './repositories/notificacao.repository.js';
import { criarPainelRepository } from './repositories/painel.repository.js';
import { criarSolicitacaoRepository } from './repositories/solicitacao.repository.js';
import { criarUsuarioRepository } from './repositories/usuario.repository.js';
import { criarAnexoService } from './services/anexo.service.js';
import { criarAuthService } from './services/auth.service.js';
import { criarCotacaoService } from './services/cotacao.service.js';
import { criarDepartamentoService } from './services/departamento.service.js';
import { criarEmailService } from './services/email.service.js';
import { criarExportacaoService } from './services/exportacao.service.js';
import { criarHealthService } from './services/health.service.js';
import { criarNotificacaoService } from './services/notificacao.service.js';
import { criarPainelService } from './services/painel.service.js';
import { criarSlaService } from './services/sla.service.js';
import { criarSolicitacaoService } from './services/solicitacao.service.js';
import { criarLocalStorageService } from './services/storage.service.js';

/** Monta as dependências reais (Prisma + services). */
export function criarDependencias(): Dependencias {
  const usuarioRepo = criarUsuarioRepository(prisma);
  const solicitacaoRepo = criarSolicitacaoRepository(prisma);
  const cotacaoRepo = criarCotacaoRepository(prisma);
  const notificacaoRepo = criarNotificacaoRepository(prisma);

  const emailService = criarEmailService(criarTransport(env), env.SMTP_FROM);
  const notificacaoService = criarNotificacaoService(notificacaoRepo, emailService);
  const solicitacaoService = criarSolicitacaoService(solicitacaoRepo, usuarioRepo, notificacaoService, env.APP_URL);
  const slaService = criarSlaService(notificacaoRepo, emailService, env.APP_URL);

  return {
    healthService: criarHealthService(criarHealthRepository(prisma)),
    authService: criarAuthService(usuarioRepo),
    solicitacaoService,
    departamentoService: criarDepartamentoService(criarDepartamentoRepository(prisma)),
    cotacaoService: criarCotacaoService(cotacaoRepo, solicitacaoRepo, usuarioRepo),
    painelService: criarPainelService(criarPainelRepository(prisma), usuarioRepo),
    anexoService: criarAnexoService(
      criarAnexoRepository(prisma),
      solicitacaoService,
      criarLocalStorageService(env.UPLOADS_DIR),
    ),
    slaService,
    exportacaoService: criarExportacaoService(solicitacaoRepo, usuarioRepo),
  };
}
