import { Router } from 'express';
import { criarExportacaoController } from '../controllers/exportacao.controller.js';
import { autenticar } from '../middlewares/autenticar.js';
import type { ExportacaoService } from '../services/exportacao.service.js';

/** Montado antes do router de solicitações para que /exportar.xlsx não caia em /:id. */
export function criarExportacaoRoutes(service: ExportacaoService): Router {
  const router = Router();
  const ctrl = criarExportacaoController(service);

  router.get('/exportar.xlsx', autenticar, (req, res, next) => void ctrl.excel(req, res, next));
  router.get('/:id/pdf', autenticar, (req, res, next) => void ctrl.pdf(req, res, next));

  return router;
}
