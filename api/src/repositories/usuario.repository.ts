import type { PrismaClient } from '../generated/prisma/client.js';
import type { Perfil } from '../generated/prisma/enums.js';

export interface UsuarioParaAuth {
  id: string;
  nome: string;
  email: string;
  senhaHash: string;
  perfil: Perfil;
  ativo: boolean;
  departamentoId: string | null;
}

export interface UsuarioRepository {
  buscarPorEmail(email: string): Promise<UsuarioParaAuth | null>;
  buscarPorId(id: string): Promise<Omit<UsuarioParaAuth, 'senhaHash'> | null>;
}

export function criarUsuarioRepository(prisma: PrismaClient): UsuarioRepository {
  return {
    buscarPorEmail(email) {
      return prisma.usuario.findUnique({
        where: { email },
        select: { id: true, nome: true, email: true, senhaHash: true, perfil: true, ativo: true, departamentoId: true },
      });
    },
    buscarPorId(id) {
      return prisma.usuario.findUnique({
        where: { id },
        select: { id: true, nome: true, email: true, perfil: true, ativo: true, departamentoId: true },
      });
    },
  };
}
