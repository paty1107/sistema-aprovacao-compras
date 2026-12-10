import { Router } from 'express';
import { criarDepartamentoController } from '../controllers/departamento.controller.js';
import { autenticar } from '../middlewares/autenticar.js';
import type { DepartamentoService } from '../services/departamento.service.js';

export function criarDepartamentoRoutes(service: DepartamentoService): Router {
  const router = Router();
  const ctrl = criarDepartamentoController(service);

  router.use(autenticar);

  router.get('/', (req, res, next) => void ctrl.listar(req, res, next));
  router.get('/:id', (req, res, next) => void ctrl.buscarPorId(req, res, next));

  return router;
}
