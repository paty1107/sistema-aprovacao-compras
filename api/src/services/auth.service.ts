import type { Perfil } from '../generated/prisma/enums.js';
import { AppError } from '../errors/app-error.js';
import { compararSenha } from '../lib/hash.js';
import { assinarToken } from '../lib/jwt.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';

export interface UsuarioLogado {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
}

export interface AuthService {
  login(dados: { email: string; senha: string }): Promise<{ token: string; usuario: UsuarioLogado }>;
}

export function criarAuthService(repo: UsuarioRepository): AuthService {
  return {
    async login({ email, senha }) {
      const usuario = await repo.buscarPorEmail(email);
      if (!usuario || !usuario.ativo) {
        throw new AppError(401, 'Credenciais inválidas', 'CREDENCIAIS_INVALIDAS');
      }
      const senhaCorreta = await compararSenha(senha, usuario.senhaHash);
      if (!senhaCorreta) {
        throw new AppError(401, 'Credenciais inválidas', 'CREDENCIAIS_INVALIDAS');
      }
      const token = assinarToken({ sub: usuario.id, perfil: usuario.perfil });
      return {
        token,
        usuario: { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil },
      };
    },
  };
}
