import type { PrismaClient } from '../generated/prisma/client.js';

export interface DepartamentoRepository {
  listar(): Promise<unknown[]>;
  buscarPorId(id: string): Promise<unknown | null>;
}

export function criarDepartamentoRepository(prisma: PrismaClient): DepartamentoRepository {
  return {
    listar() {
      return prisma.departamento.findMany({
        include: {
          gestor: { select: { id: true, nome: true, email: true } },
          _count: { select: { membros: true, solicitacoes: true } },
        },
        orderBy: { nome: 'asc' },
      });
    },

    buscarPorId(id) {
      return prisma.departamento.findUnique({
        where: { id },
        include: {
          gestor: { select: { id: true, nome: true, email: true } },
          membros: { select: { id: true, nome: true, email: true, perfil: true, ativo: true } },
          _count: { select: { solicitacoes: true } },
        },
      });
    },
  };
}
