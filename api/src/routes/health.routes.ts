import { Router } from 'express';
import { criarHealthController } from '../controllers/health.controller.js';
import type { HealthService } from '../services/health.service.js';

export function criarHealthRoutes(service: HealthService): Router {
  const router = Router();
  const controller = criarHealthController(service);

  router.get('/', controller.verificar);

  return router;
}
