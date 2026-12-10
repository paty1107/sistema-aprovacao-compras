import { Router } from 'express';
import { criarPainelController } from '../controllers/painel.controller.js';
import { autenticar } from '../middlewares/autenticar.js';
import type { PainelService } from '../services/painel.service.js';

export function criarPainelRoutes(service: PainelService): Router {
  const router = Router();
  const ctrl = criarPainelController(service);

  router.use(autenticar);

  router.get('/', (req, res, next) => void ctrl.buscarMetricas(req, res, next));

  return router;
}
