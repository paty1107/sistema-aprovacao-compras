import type { RequestHandler } from 'express';
import type { HealthService } from '../services/health.service.js';

export function criarHealthController(service: HealthService) {
  const verificar: RequestHandler = async (_req, res) => {
    const resultado = await service.verificar();
    res.status(resultado.status === 'ok' ? 200 : 503).json(resultado);
  };

  return { verificar };
}
