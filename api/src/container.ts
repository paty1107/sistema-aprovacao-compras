import type { Dependencias } from './app.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { criarAnexoRepository } from './repositories/anexo.repository.js';
import { criarCotacaoRepository } from './repositories/cotacao.repository.js';
import { criarDepartamentoRepository } from './repositories/departamento.repository.js';
import { criarHealthRepository } from './repositories/health.repository.js';
import { criarPainelRepository } from './repositories/painel.repository.js';
import { criarSolicitacaoRepository } from './repositories/solicitacao.repository.js';
import { criarUsuarioRepository } from './repositories/usuario.repository.js';
import { criarAnexoService } from './services/anexo.service.js';
import { criarAuthService } from './services/auth.service.js';
import { criarCotacaoService } from './services/cotacao.service.js';
import { criarDepartamentoService } from './services/departamento.service.js';
import { criarHealthService } from './services/health.service.js';
import { criarPainelService } from './services/painel.service.js';
import { criarSolicitacaoService } from './services/solicitacao.service.js';
import { criarLocalStorageService } from './services/storage.service.js';

/** Monta as dependências reais (Prisma + services). */
export function criarDependencias(): Dependencias {
  const usuarioRepo = criarUsuarioRepository(prisma);
  const solicitacaoRepo = criarSolicitacaoRepository(prisma);
  const cotacaoRepo = criarCotacaoRepository(prisma);
  const solicitacaoService = criarSolicitacaoService(solicitacaoRepo, usuarioRepo);
  return {
    healthService: criarHealthService(criarHealthRepository(prisma)),
    authService: criarAuthService(usuarioRepo),
    solicitacaoService,
    departamentoService: criarDepartamentoService(criarDepartamentoRepository(prisma)),
    cotacaoService: criarCotacaoService(cotacaoRepo, solicitacaoRepo),
    painelService: criarPainelService(criarPainelRepository(prisma), usuarioRepo),
    anexoService: criarAnexoService(
      criarAnexoRepository(prisma),
      solicitacaoService,
      criarLocalStorageService(env.UPLOADS_DIR),
    ),
  };
}
