import jwt from 'jsonwebtoken';
import type { Perfil } from '../generated/prisma/enums.js';
import { env } from '../config/env.js';

export interface TokenPayload {
  sub: string;
  perfil: Perfil;
}

export function assinarToken(payload: TokenPayload): string {
  return jwt.sign({ perfil: payload.perfil }, env.JWT_SECRET, {
    subject: payload.sub,
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verificarToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
  return {
    sub: decoded['sub'] as string,
    perfil: decoded['perfil'] as Perfil,
  };
}
