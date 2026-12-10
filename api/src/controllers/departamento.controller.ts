import type { NextFunction, Request, Response } from 'express';
import type { DepartamentoService } from '../services/departamento.service.js';

export function criarDepartamentoController(service: DepartamentoService) {
  return {
    async listar(_req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        res.json(await service.listar());
      } catch (err) {
        next(err);
      }
    },

    async buscarPorId(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        res.json(await service.buscarPorId(req.params['id'] as string));
      } catch (err) {
        next(err);
      }
    },
  };
}
