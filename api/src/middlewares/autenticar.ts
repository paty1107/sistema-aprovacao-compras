import type { NextFunction, Request, Response } from 'express';
import type { Perfil } from '../generated/prisma/enums.js';
import { AppError } from '../errors/app-error.js';
import { verificarToken } from '../lib/jwt.js';

export function autenticar(req: Request, _res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    next(new AppError(401, 'Token de autenticação ausente', 'NAO_AUTENTICADO'));
    return;
  }
  const token = auth.slice(7);
  try {
    const payload = verificarToken(token);
    req.usuario = { id: payload.sub, perfil: payload.perfil };
    next();
  } catch {
    next(new AppError(401, 'Token inválido ou expirado', 'TOKEN_INVALIDO'));
  }
}

export function autorizar(...perfis: Perfil[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.usuario) {
      next(new AppError(401, 'Token de autenticação ausente', 'NAO_AUTENTICADO'));
      return;
    }
    if (!perfis.includes(req.usuario.perfil)) {
      next(new AppError(403, 'Acesso não autorizado', 'ACESSO_NEGADO'));
      return;
    }
    next();
  };
}
