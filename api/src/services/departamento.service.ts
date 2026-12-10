import { AppError } from '../errors/app-error.js';
import type { DepartamentoRepository } from '../repositories/departamento.repository.js';

export interface DepartamentoService {
  listar(): Promise<unknown[]>;
  buscarPorId(id: string): Promise<unknown>;
}

export function criarDepartamentoService(repo: DepartamentoRepository): DepartamentoService {
  return {
    listar() {
      return repo.listar();
    },

    async buscarPorId(id) {
      const dept = await repo.buscarPorId(id);
      if (!dept) throw new AppError(404, 'Departamento não encontrado', 'NAO_ENCONTRADO');
      return dept;
    },
  };
}
