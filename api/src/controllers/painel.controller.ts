import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { PainelService } from '../services/painel.service.js';

const querySchema = z.object({
  criadoDe: z.coerce.date().optional(),
  criadoAte: z.coerce.date().optional(),
});

export function criarPainelController(service: PainelService) {
  return {
    async buscarMetricas(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const parsed = querySchema.safeParse(req.query);
        if (!parsed.success) {
          res.status(422).json({ codigo: 'PARAMETROS_INVALIDOS', erros: parsed.error.flatten() });
          return;
        }
        const metricas = await service.buscarMetricas(parsed.data, req.usuario!);
        res.json(metricas);
      } catch (err) {
        next(err);
      }
    },
  };
}
