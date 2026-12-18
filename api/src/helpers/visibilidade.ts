import type { Prisma } from '../generated/prisma/client.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';

export interface UsuarioParaVisibilidade {
  id: string;
  perfil: string;
}

export async function calcularWhereVisibilidade(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
): Promise<Prisma.SolicitacaoWhereInput> {
  if (usuario.perfil === 'ADMIN') return {};
  if (usuario.perfil === 'SOLICITANTE') return { solicitanteId: usuario.id };
  if (usuario.perfil === 'COMPRAS') return { historico: { some: { etapaDestino: 'COTACAO' } } };
  if (usuario.perfil === 'FINANCEIRO') return { historico: { some: { etapaDestino: 'APROVACAO_FINANCEIRA' } } };
  // GESTOR: vê apenas o próprio departamento
  const u = await usuarioRepo.buscarPorId(usuario.id);
  if (!u?.departamentoId) return { id: { in: [] } };
  return { departamentoId: u.departamentoId };
}
