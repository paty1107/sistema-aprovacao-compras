import { Router } from 'express';
import type { Dependencias } from '../app.js';
import { criarAuthRoutes } from './auth.routes.js';
import { criarHealthRoutes } from './health.routes.js';
import { criarSolicitacaoRoutes } from './solicitacao.routes.js';

export function criarRotas(deps: Dependencias): Router {
  const router = Router();

  router.use('/health', criarHealthRoutes(deps.healthService));
  router.use('/auth', criarAuthRoutes(deps.authService));
  router.use('/solicitacoes', criarSolicitacaoRoutes(deps.solicitacaoService));

  return router;
}
