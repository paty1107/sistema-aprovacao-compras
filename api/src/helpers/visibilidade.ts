import { Prisma } from '../generated/prisma/client.js';
import type { Etapa } from '../generated/prisma/enums.js';
import { AppError } from '../errors/app-error.js';
import type { SolicitacaoRepository } from '../repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';

export interface UsuarioParaVisibilidade {
  id: string;
  perfil: string;
}

/**
 * Recorte de consulta, definido UMA vez e desenhado em dois formatos:
 *  - `escopoParaWhere` (Prisma, usado em contagens, detalhe e exportação);
 *  - `escopoParaSql` (SQL, usado na ordenação por valor feita no banco).
 * Todas as propriedades presentes valem juntas (AND).
 */
export interface EscopoConsulta {
  /** Não enxerga nada. */
  nenhum?: boolean;
  solicitanteId?: string;
  departamentoId?: string;
  etapaAtual?: Etapa;
  /** O histórico tem alguma passagem por esta etapa (como destino). */
  passouPorEtapa?: Etapa;
}

export function escopoParaWhere(e: EscopoConsulta): Prisma.SolicitacaoWhereInput {
  if (e.nenhum) return { id: { in: [] } };
  const where: Prisma.SolicitacaoWhereInput = {};
  if (e.solicitanteId) where.solicitanteId = e.solicitanteId;
  if (e.departamentoId) where.departamentoId = e.departamentoId;
  if (e.etapaAtual) where.etapaAtual = e.etapaAtual;
  if (e.passouPorEtapa) where.historico = { some: { etapaDestino: e.passouPorEtapa } };
  return where;
}

/** Condição SQL sobre a tabela `solicitacoes` com o alias `s`. Escopo vazio = TRUE. */
export function escopoParaSql(e: EscopoConsulta): Prisma.Sql {
  if (e.nenhum) return Prisma.sql`FALSE`;
  const partes: Prisma.Sql[] = [];
  if (e.solicitanteId) partes.push(Prisma.sql`s."solicitanteId" = ${e.solicitanteId}`);
  if (e.departamentoId) partes.push(Prisma.sql`s."departamentoId" = ${e.departamentoId}`);
  if (e.etapaAtual) partes.push(Prisma.sql`s."etapaAtual" = ${e.etapaAtual}::"Etapa"`);
  if (e.passouPorEtapa) {
    partes.push(Prisma.sql`EXISTS (SELECT 1 FROM historico_etapas h WHERE h."solicitacaoId" = s.id AND h."etapaDestino" = ${e.passouPorEtapa}::"Etapa")`);
  }
  return partes.length === 0 ? Prisma.sql`TRUE` : Prisma.sql`(${Prisma.join(partes, ' AND ')})`;
}

export async function calcularEscopoVisibilidade(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
): Promise<EscopoConsulta> {
  if (usuario.perfil === 'ADMIN') return {};
  if (usuario.perfil === 'SOLICITANTE') return { solicitanteId: usuario.id };
  if (usuario.perfil === 'COMPRAS') return { passouPorEtapa: 'COTACAO' };
  if (usuario.perfil === 'FINANCEIRO') return { passouPorEtapa: 'APROVACAO_FINANCEIRA' };
  // GESTOR: só o próprio departamento e só o que já passou por APROVACAO_GESTOR (pelo histórico).
  // Rascunhos nunca enviados ficam de fora; os devolvidos ao rascunho continuam visíveis.
  const u = await usuarioRepo.buscarPorId(usuario.id);
  if (!u?.departamentoId) return { nenhum: true };
  return { departamentoId: u.departamentoId, passouPorEtapa: 'APROVACAO_GESTOR' };
}

/**
 * O que depende do usuário agora ("Aguardando minha ação"):
 *  GESTOR → APROVACAO_GESTOR do seu departamento; COMPRAS → COTACAO; FINANCEIRO → APROVACAO_FINANCEIRA;
 *  SOLICITANTE → seus rascunhos (inclui os devolvidos, que voltam à etapa RASCUNHO). ADMIN: nada.
 * Sempre combinado (AND) com a visibilidade do perfil.
 */
export async function calcularEscopoAguardandoAcao(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
): Promise<EscopoConsulta> {
  if (usuario.perfil === 'SOLICITANTE') return { solicitanteId: usuario.id, etapaAtual: 'RASCUNHO' };
  if (usuario.perfil === 'COMPRAS') return { etapaAtual: 'COTACAO' };
  if (usuario.perfil === 'FINANCEIRO') return { etapaAtual: 'APROVACAO_FINANCEIRA' };
  if (usuario.perfil === 'GESTOR') {
    const u = await usuarioRepo.buscarPorId(usuario.id);
    if (!u?.departamentoId) return { nenhum: true };
    return { etapaAtual: 'APROVACAO_GESTOR', departamentoId: u.departamentoId };
  }
  return { nenhum: true };
}

/** Escopos da consulta: visibilidade do perfil e, quando pedido, o recorte "aguardando minha ação". */
export async function calcularEscoposDaConsulta(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
  aguardandoMinhaAcao?: boolean,
): Promise<EscopoConsulta[]> {
  const escopos = [await calcularEscopoVisibilidade(usuario, usuarioRepo)];
  if (aguardandoMinhaAcao) escopos.push(await calcularEscopoAguardandoAcao(usuario, usuarioRepo));
  return escopos;
}

export function escoposParaWhere(escopos: EscopoConsulta[]): Prisma.SolicitacaoWhereInput {
  const wheres = escopos.map(escopoParaWhere).filter((w) => Object.keys(w).length > 0);
  return wheres.length === 0 ? {} : wheres.length === 1 ? wheres[0]! : { AND: wheres };
}

export async function calcularWhereVisibilidade(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
): Promise<Prisma.SolicitacaoWhereInput> {
  return escopoParaWhere(await calcularEscopoVisibilidade(usuario, usuarioRepo));
}

/** Visibilidade do perfil, mais o recorte "aguardando minha ação" quando pedido (formato Prisma). */
export async function calcularWhereDaConsulta(
  usuario: UsuarioParaVisibilidade,
  usuarioRepo: UsuarioRepository,
  aguardandoMinhaAcao?: boolean,
): Promise<Prisma.SolicitacaoWhereInput> {
  return escoposParaWhere(await calcularEscoposDaConsulta(usuario, usuarioRepo, aguardandoMinhaAcao));
}

export type GuardaVisibilidade = (solicitacaoId: string, usuario: UsuarioParaVisibilidade) => Promise<void>;

/**
 * Guarda ÚNICA de visibilidade para toda rota que recebe o id de uma solicitação. Deve ser a PRIMEIRA coisa que a
 * operação faz: quem não vê a solicitação recebe 404 (igual a "não existe"), antes de qualquer checagem de perfil,
 * etapa ou conteúdo. Assim nenhuma resposta (403, 409, 422) revela que ela existe.
 */
export function criarGuardaVisibilidade(solicitacaoRepo: SolicitacaoRepository, usuarioRepo: UsuarioRepository): GuardaVisibilidade {
  return async (solicitacaoId, usuario) => {
    const where = await calcularWhereVisibilidade(usuario, usuarioRepo);
    if (!(await solicitacaoRepo.existeVisivel(solicitacaoId, where))) {
      throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
    }
  };
}
