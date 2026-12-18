import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { AuthService } from '../services/auth.service.js';

const loginSchema = z.object({
  email: z.string().email({ message: 'E-mail inválido' }),
  senha: z.string().min(1, { message: 'Senha obrigatória' }),
});

export function criarAuthController(authService: AuthService) {
  return {
    async login(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const dados = loginSchema.parse(req.body);
        const resultado = await authService.login(dados);
        res.status(200).json(resultado);
      } catch (err) {
        next(err);
      }
    },

    async me(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        res.status(200).json(await authService.me(req.usuario!.id));
      } catch (err) {
        next(err);
      }
    },
  };
}
