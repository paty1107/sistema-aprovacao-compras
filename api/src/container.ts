import type { Dependencias } from './app.js';
import { prisma } from './lib/prisma.js';
import { criarHealthRepository } from './repositories/health.repository.js';
import { criarSolicitacaoRepository } from './repositories/solicitacao.repository.js';
import { criarUsuarioRepository } from './repositories/usuario.repository.js';
import { criarAuthService } from './services/auth.service.js';
import { criarHealthService } from './services/health.service.js';
import { criarSolicitacaoService } from './services/solicitacao.service.js';

/** Monta as dependências reais (Prisma + services). */
export function criarDependencias(): Dependencias {
  const usuarioRepo = criarUsuarioRepository(prisma);
  const solicitacaoRepo = criarSolicitacaoRepository(prisma);
  return {
    healthService: criarHealthService(criarHealthRepository(prisma)),
    authService: criarAuthService(usuarioRepo),
    solicitacaoService: criarSolicitacaoService(solicitacaoRepo, usuarioRepo),
  };
}
