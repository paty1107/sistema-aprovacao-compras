import type { Perfil } from '../generated/prisma/enums.js';

declare global {
  namespace Express {
    interface Request {
      usuario?: {
        id: string;
        perfil: Perfil;
      };
    }
  }
}

export {};
