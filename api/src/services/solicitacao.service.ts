import type { Perfil } from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';
import { logger } from '../lib/logger.js';
import type { CriarSolicitacaoInput, FiltrosListagem, PaginaListagem, SolicitacaoRepository } from '../repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';
import { type AcaoTransicao, type EntradaTransicao, resolverTransicao } from './maquina-estados.js';
import type { NotificacaoService } from './notificacao.service.js';

export interface CorpoTransicao {
  acao: AcaoTransicao;
  motivo?: string;
  comentario?: string;
}

export interface UsuarioReq {
  id: string;
  perfil: Perfil;
}

export interface ItemInput {
  descricao: string;
  quantidade: number;
  valorUnitarioEstimado: number;
}

export interface SolicitacaoService {
  criar(dados: Omit<CriarSolicitacaoInput, 'solicitanteId' | 'departamentoId'>, usuario: UsuarioReq): Promise<unknown>;
  buscarPorId(id: string, usuario: UsuarioReq): Promise<unknown>;
  listar(filtros: FiltrosListagem, usuario: UsuarioReq): Promise<PaginaListagem>;
  transicionar(id: string, corpo: CorpoTransicao, usuario: UsuarioReq): Promise<unknown>;
  adicionarItem(solicitacaoId: string, item: ItemInput, usuario: UsuarioReq): Promise<unknown>;
  removerItem(solicitacaoId: string, itemId: string, usuario: UsuarioReq): Promise<unknown>;
}

async function calcularWhereVisibilidade(
  usuario: UsuarioReq,
  usuarioRepo: UsuarioRepository,
): Promise<Prisma.SolicitacaoWhereInput> {
  if (usuario.perfil === 'ADMIN') return {};
  if (usuario.perfil === 'SOLICITANTE') return { solicitanteId: usuario.id };
  // Usa o histórico para garantir que a solicitação de fato chegou à etapa,
  // evitando mostrar REPROVADA/CANCELADA que nunca saíram de RASCUNHO/APROVACAO_GESTOR.
  if (usuario.perfil === 'COMPRAS') return { historico: { some: { etapaDestino: 'COTACAO' } } };
  if (usuario.perfil === 'FINANCEIRO') return { historico: { some: { etapaDestino: 'APROVACAO_FINANCEIRA' } } };

  // GESTOR: vê apenas o próprio departamento
  const u = await usuarioRepo.buscarPorId(usuario.id);
  if (!u?.departamentoId) return { id: { in: [] } };
  return { departamentoId: u.departamentoId };
}

export function criarSolicitacaoService(
  solicitacaoRepo: SolicitacaoRepository,
  usuarioRepo: UsuarioRepository,
  notificacaoService?: NotificacaoService,
  appUrl?: string,
): SolicitacaoService {
  return {
    async criar({ titulo, justificativa, itens }, usuario) {
      if (usuario.perfil !== 'SOLICITANTE') {
        throw new AppError(403, 'Apenas solicitantes podem criar solicitações', 'ACESSO_NEGADO');
      }
      const u = await usuarioRepo.buscarPorId(usuario.id);
      if (!u?.departamentoId) {
        throw new AppError(422, 'Solicitante não está vinculado a um departamento', 'SEM_DEPARTAMENTO');
      }
      return solicitacaoRepo.criar({
        titulo,
        justificativa,
        solicitanteId: usuario.id,
        departamentoId: u.departamentoId,
        itens,
      });
    },

    async buscarPorId(id, usuario) {
      const whereVisibilidade = await calcularWhereVisibilidade(usuario, usuarioRepo);
      const sol = await solicitacaoRepo.buscarComDetalhes(id, whereVisibilidade);
      // 404 (não 403) para não revelar que a solicitação existe
      if (!sol) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
      return sol;
    },

    async listar(filtros, usuario) {
      const _whereVisibilidade = await calcularWhereVisibilidade(usuario, usuarioRepo);
      return solicitacaoRepo.listar({ ...filtros, _whereVisibilidade });
    },

    async transicionar(id, { acao, motivo, comentario }, usuario) {
      const raw = await solicitacaoRepo.buscarParaTransicao(id);
      if (!raw) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');

      const limiteDispensa = await solicitacaoRepo.buscarLimiteDispensa();

      const cotacaoSelecionada = raw.cotacoes[0];
      const entrada: EntradaTransicao = {
        solicitacao: {
          etapaAtual: raw.etapaAtual,
          solicitanteId: raw.solicitanteId,
          gestorDepartamentoId: raw.departamento.gestorId,
          totalItens: raw._count.itens,
          cotacaoSelecionadaValor: cotacaoSelecionada ? Number(cotacaoSelecionada.valorTotal) : null,
        },
        acao,
        usuario,
        motivo,
        comentario,
        limiteDispensa,
      };

      const saida = resolverTransicao(entrada);

      const resultado = await solicitacaoRepo.transicionar({
        id,
        etapaEsperada: raw.etapaAtual,
        novaEtapa: saida.novaEtapa,
        usuarioId: usuario.id,
        motivoReprovacao: saida.motivoReprovacao,
        comentario: saida.comentario,
      });

      if (!resultado) {
        throw new AppError(409, 'Solicitação foi alterada simultaneamente, tente novamente', 'CONCORRENCIA');
      }

      // Fire-and-forget: deferir para o próximo tick do event loop garante que
      // a conexão do $transaction já foi liberada de volta ao pool antes de
      // qualquer query da notificação, evitando "client already executing a query".
      if (notificacaoService && appUrl) {
        setImmediate(() => {
          notificacaoService.notificarTransicao(id, saida.novaEtapa, appUrl!, {
            motivo: saida.motivoReprovacao,
            comentario: saida.comentario,
          }).catch((err: unknown) => {
            logger.error(
              { err, solicitacaoId: id, novaEtapa: saida.novaEtapa },
              'Rejeição não capturada no fire-and-forget de notificação',
            );
          });
        });
      }

      return resultado;
    },

    async adicionarItem(solicitacaoId, item, usuario) {
      const sol = await solicitacaoRepo.buscarParaTransicao(solicitacaoId);
      if (!sol) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
      if (sol.etapaAtual !== 'RASCUNHO') throw new AppError(409, 'Itens só podem ser alterados em RASCUNHO', 'ETAPA_INVALIDA');
      if (sol.solicitanteId !== usuario.id) throw new AppError(403, 'Apenas o solicitante pode alterar os itens', 'ACESSO_NEGADO');
      return solicitacaoRepo.adicionarItem(solicitacaoId, item);
    },

    async removerItem(solicitacaoId, itemId, usuario) {
      const sol = await solicitacaoRepo.buscarParaTransicao(solicitacaoId);
      if (!sol) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
      if (sol.etapaAtual !== 'RASCUNHO') throw new AppError(409, 'Itens só podem ser alterados em RASCUNHO', 'ETAPA_INVALIDA');
      if (sol.solicitanteId !== usuario.id) throw new AppError(403, 'Apenas o solicitante pode alterar os itens', 'ACESSO_NEGADO');
      const item = await solicitacaoRepo.buscarItemDaSolicitacao(solicitacaoId, itemId);
      if (!item) throw new AppError(404, 'Item não encontrado', 'NAO_ENCONTRADO');
      const totalItens = await solicitacaoRepo.contarItens(solicitacaoId);
      if (totalItens <= 1) throw new AppError(422, 'A solicitação deve ter pelo menos um item', 'MINIMO_ITENS');
      await solicitacaoRepo.removerItem(solicitacaoId, itemId);
      return solicitacaoRepo.buscarComDetalhes(solicitacaoId);
    },
  };
}
