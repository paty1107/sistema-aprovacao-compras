import { Router } from 'express';
import type { Dependencias } from '../app.js';
import { criarAnexoRoutes } from './anexo.routes.js';
import { criarAuthRoutes } from './auth.routes.js';
import { criarCotacaoRoutes } from './cotacao.routes.js';
import { criarDepartamentoRoutes } from './departamento.routes.js';
import { criarExportacaoRoutes } from './exportacao.routes.js';
import { criarHealthRoutes } from './health.routes.js';
import { criarPainelRoutes } from './painel.routes.js';
import { criarSolicitacaoRoutes } from './solicitacao.routes.js';

export function criarRotas(deps: Dependencias): Router {
  const router = Router();

  router.use('/health', criarHealthRoutes(deps.healthService));
  router.use('/auth', criarAuthRoutes(deps.authService));
  router.use('/solicitacoes', criarExportacaoRoutes(deps.exportacaoService));
  router.use('/solicitacoes', criarSolicitacaoRoutes(deps.solicitacaoService));
  router.use('/solicitacoes/:id/cotacoes', criarCotacaoRoutes(deps.cotacaoService));
  router.use('/solicitacoes/:id/anexos', criarAnexoRoutes(deps.anexoService));
  router.use('/departamentos', criarDepartamentoRoutes(deps.departamentoService));
  router.use('/painel', criarPainelRoutes(deps.painelService));

  return router;
}
