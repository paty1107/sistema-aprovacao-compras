import { Router } from 'express';
import { criarCotacaoController } from '../controllers/cotacao.controller.js';
import { autenticar } from '../middlewares/autenticar.js';
import type { CotacaoService } from '../services/cotacao.service.js';

export function criarCotacaoRoutes(service: CotacaoService): Router {
  const router = Router({ mergeParams: true });
  const ctrl = criarCotacaoController(service);

  router.use(autenticar);

  router.get('/', (req, res, next) => void ctrl.listar(req, res, next));
  router.post('/', (req, res, next) => void ctrl.criar(req, res, next));
  router.patch('/:cotacaoId', (req, res, next) => void ctrl.atualizar(req, res, next));
  router.delete('/:cotacaoId', (req, res, next) => void ctrl.remover(req, res, next));
  router.patch('/:cotacaoId/selecionar', (req, res, next) => void ctrl.selecionar(req, res, next));

  return router;
}
