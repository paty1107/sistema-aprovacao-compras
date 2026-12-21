import { Router } from 'express';
import { criarSolicitacaoController } from '../controllers/solicitacao.controller.js';
import { autenticar } from '../middlewares/autenticar.js';
import type { SolicitacaoService } from '../services/solicitacao.service.js';

export function criarSolicitacaoRoutes(service: SolicitacaoService): Router {
  const router = Router();
  const ctrl = criarSolicitacaoController(service);

  router.use(autenticar);

  router.post('/', (req, res, next) => void ctrl.criar(req, res, next));
  router.get('/', (req, res, next) => void ctrl.listar(req, res, next));
  router.get('/:id', (req, res, next) => void ctrl.buscarPorId(req, res, next));
  router.put('/:id', (req, res, next) => void ctrl.atualizar(req, res, next));
  router.patch('/:id/transicao', (req, res, next) => void ctrl.transicionar(req, res, next));
  router.post('/:id/itens', (req, res, next) => void ctrl.adicionarItem(req, res, next));
  router.delete('/:id/itens/:itemId', (req, res, next) => void ctrl.removerItem(req, res, next));

  return router;
}
