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
  // GESTOR: só o próprio departamento e só o que já passou por APROVACAO_GESTOR (pelo histórico).
  // Rascunhos que nunca foram enviados ficam de fora; os devolvidos ao rascunho continuam visíveis.
  const u = await usuarioRepo.buscarPorId(usuario.id);
  if (!u?.departamentoId) return { id: { in: [] } };
  return { departamentoId: u.departamentoId, historico: { some: { etapaDestino: 'APROVACAO_GESTOR' } } };
}

/**
 * O que depende do usuário agora ("Aguardando minha ação"):
 *  GESTOR → APROVACAO_GESTOR do seu departamento; COMPRAS → COTACAO; FINANCEIRO → APROVACAO_FINANCEIRA;
 *  SOLICITANTE → seus rascunhos (inclui os devolvidos, que voltam à etapa RASCUNHO). ADMIN: nada.
 * Sempre combinado (AND) com a visibilidade do perfil.
 */
export async function calcularWhereAguardandoAcao(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
): Promise<Prisma.SolicitacaoWhereInput> {
  if (usuario.perfil === 'SOLICITANTE') return { solicitanteId: usuario.id, etapaAtual: 'RASCUNHO' };
  if (usuario.perfil === 'COMPRAS') return { etapaAtual: 'COTACAO' };
  if (usuario.perfil === 'FINANCEIRO') return { etapaAtual: 'APROVACAO_FINANCEIRA' };
  if (usuario.perfil === 'GESTOR') {
    const u = await usuarioRepo.buscarPorId(usuario.id);
    if (!u?.departamentoId) return { id: { in: [] } };
    return { etapaAtual: 'APROVACAO_GESTOR', departamentoId: u.departamentoId };
  }
  return { id: { in: [] } };
}

/** Visibilidade do perfil, mais o recorte "aguardando minha ação" quando pedido. */
export async function calcularWhereDaConsulta(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
  aguardandoMinhaAcao?: boolean,
): Promise<Prisma.SolicitacaoWhereInput> {
  const visibilidade = await calcularWhereVisibilidade(usuario, usuarioRepo);
  if (!aguardandoMinhaAcao) return visibilidade;
  return { AND: [visibilidade, await calcularWhereAguardandoAcao(usuario, usuarioRepo)] };
}
