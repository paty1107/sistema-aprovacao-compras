import type { Dependencias } from './app.js';
import { prisma } from './lib/prisma.js';
import { criarCotacaoRepository } from './repositories/cotacao.repository.js';
import { criarDepartamentoRepository } from './repositories/departamento.repository.js';
import { criarHealthRepository } from './repositories/health.repository.js';
import { criarSolicitacaoRepository } from './repositories/solicitacao.repository.js';
import { criarUsuarioRepository } from './repositories/usuario.repository.js';
import { criarAuthService } from './services/auth.service.js';
import { criarCotacaoService } from './services/cotacao.service.js';
import { criarDepartamentoService } from './services/departamento.service.js';
import { criarHealthService } from './services/health.service.js';
import { criarSolicitacaoService } from './services/solicitacao.service.js';

/** Monta as dependências reais (Prisma + services). */
export function criarDependencias(): Dependencias {
  const usuarioRepo = criarUsuarioRepository(prisma);
  const solicitacaoRepo = criarSolicitacaoRepository(prisma);
  const cotacaoRepo = criarCotacaoRepository(prisma);
  return {
    healthService: criarHealthService(criarHealthRepository(prisma)),
    authService: criarAuthService(usuarioRepo),
    solicitacaoService: criarSolicitacaoService(solicitacaoRepo, usuarioRepo),
    departamentoService: criarDepartamentoService(criarDepartamentoRepository(prisma)),
    cotacaoService: criarCotacaoService(cotacaoRepo, solicitacaoRepo),
  };
}
