import { Router } from 'express';
import { criarAuthController } from '../controllers/auth.controller.js';
import { autenticar } from '../middlewares/autenticar.js';
import type { AuthService } from '../services/auth.service.js';

export function criarAuthRoutes(authService: AuthService): Router {
  const router = Router();
  const ctrl = criarAuthController(authService);

  router.post('/login', (req, res, next) => void ctrl.login(req, res, next));

  router.get('/me', autenticar, (req, res, next) => void ctrl.me(req, res, next));

  return router;
}
