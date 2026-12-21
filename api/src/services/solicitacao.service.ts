import type { Etapa, Perfil } from '../generated/prisma/enums.js';
import { AppError } from '../errors/app-error.js';
import { logger } from '../lib/logger.js';
import { calcularEscoposDaConsulta, calcularWhereVisibilidade, criarGuardaVisibilidade, escoposParaWhere } from '../helpers/visibilidade.js';
import type { CriarSolicitacaoInput, FiltrosListagem, ItemPersistencia, PaginaListagem, SolicitacaoRepository } from '../repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';
import { type AcaoTransicao, type EntradaTransicao, calcularAcoesPermitidas, resolverTransicao } from './maquina-estados.js';
import type { NotificacaoService } from './notificacao.service.js';

export interface CorpoTransicao {
  acao: AcaoTransicao;
  motivo?: string;
  comentario?: string;
  /** Versão das cotações vista pelo cliente ao confirmar (AVANCAR_COTACAO): se mudou, 409 e nada acontece. */
  versaoCotacoes?: number;
}

export interface UsuarioReq {
  id: string;
  perfil: Perfil;
}

export type ItemInput = ItemPersistencia;

export interface DadosRascunho {
  titulo: string;
  justificativa: string;
  itens: ItemInput[];
  /** Versão (atualizadoEm) que o cliente leu; protege contra sobrescrever alteração de outra aba/pessoa. */
  atualizadoEm?: string;
}

/** Parte do detalhe (INCLUDE_DETALHES) de que o cálculo de ações e do rótulo "Devolvida" precisa. */
interface DetalheBruto {
  etapaAtual: Etapa;
  solicitanteId: string;
  departamento: { gestorId: string | null };
  itens: unknown[];
  cotacoes: { selecionada: boolean; valorTotal: unknown }[];
  historico: { etapaOrigem: Etapa | null; etapaDestino: Etapa }[];
}

/** Devolvida = voltou ao rascunho por devolução do gestor (e continua rascunho). */
export function estaDevolvida(sol: Pick<DetalheBruto, 'etapaAtual' | 'historico'>): boolean {
  return sol.etapaAtual === 'RASCUNHO' && sol.historico.some((h) => h.etapaOrigem === 'APROVACAO_GESTOR' && h.etapaDestino === 'RASCUNHO');
}

export interface SolicitacaoService {
  criar(dados: Omit<CriarSolicitacaoInput, 'solicitanteId' | 'departamentoId'>, usuario: UsuarioReq): Promise<unknown>;
  buscarPorId(id: string, usuario: UsuarioReq): Promise<unknown>;
  atualizar(id: string, dados: DadosRascunho, usuario: UsuarioReq): Promise<unknown>;
  listar(filtros: FiltrosListagem, usuario: UsuarioReq): Promise<PaginaListagem>;
  transicionar(id: string, corpo: CorpoTransicao, usuario: UsuarioReq): Promise<unknown>;
  adicionarItem(solicitacaoId: string, item: ItemInput, usuario: UsuarioReq): Promise<unknown>;
  removerItem(solicitacaoId: string, itemId: string, usuario: UsuarioReq): Promise<unknown>;
}


export function criarSolicitacaoService(
  solicitacaoRepo: SolicitacaoRepository,
  usuarioRepo: UsuarioRepository,
  notificacaoService?: NotificacaoService,
  appUrl?: string,
): SolicitacaoService {
  const garantirVisivel = criarGuardaVisibilidade(solicitacaoRepo, usuarioRepo);

  /** Acrescenta ao detalhe o que depende de quem está olhando: `devolvida`, `acoesPermitidas` e os destinos. */
  async function enriquecerDetalhe(sol: DetalheBruto, usuario: UsuarioReq) {
    const limiteDispensa = await solicitacaoRepo.buscarLimiteDispensa();
    const selecionada = sol.cotacoes.find((c) => c.selecionada);
    const acoes = calcularAcoesPermitidas({
      solicitacao: {
        etapaAtual: sol.etapaAtual,
        solicitanteId: sol.solicitanteId,
        gestorDepartamentoId: sol.departamento.gestorId,
        totalItens: sol.itens.length,
        cotacaoSelecionadaValor: selecionada ? Number(selecionada.valorTotal) : null,
      },
      usuario,
      limiteDispensa,
    });
    // limiteDispensa: a tela de avanço da cotação mostra o limite ao lado do valor selecionado.
    return { ...sol, devolvida: estaDevolvida(sol), ...acoes, limiteDispensa };
  }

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
      return enriquecerDetalhe(sol as DetalheBruto, usuario);
    },

    async atualizar(id, { titulo, justificativa, itens, atualizadoEm }, usuario) {
      const whereVisibilidade = await calcularWhereVisibilidade(usuario, usuarioRepo);
      const atual = (await solicitacaoRepo.buscarComDetalhes(id, whereVisibilidade)) as DetalheBruto | null;
      if (!atual) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
      if (usuario.perfil !== 'SOLICITANTE' || atual.solicitanteId !== usuario.id) {
        throw new AppError(403, 'Apenas o solicitante dono pode editar a solicitação', 'ACESSO_NEGADO');
      }
      if (atual.etapaAtual !== 'RASCUNHO') {
        throw new AppError(409, 'Esta solicitação não está mais em rascunho (foi enviada ou alterada por outra pessoa)', 'ETAPA_INVALIDA');
      }
      const salva = await solicitacaoRepo.atualizarRascunho({
        id,
        titulo,
        justificativa,
        itens,
        atualizadoEmEsperado: atualizadoEm ? new Date(atualizadoEm) : undefined,
      });
      if (!salva) {
        throw new AppError(409, 'Esta solicitação foi alterada por outra pessoa. Recarregue para ver a versão atual.', 'CONCORRENCIA');
      }
      return enriquecerDetalhe(salva as DetalheBruto, usuario);
    },

    async listar(filtros, usuario) {
      const _escopos = await calcularEscoposDaConsulta(usuario, usuarioRepo, filtros.aguardandoMinhaAcao);
      return solicitacaoRepo.listar({ ...filtros, _escopos, _whereVisibilidade: escoposParaWhere(_escopos) });
    },

    async transicionar(id, { acao, motivo, comentario, versaoCotacoes }, usuario) {
      await garantirVisivel(id, usuario);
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
          cotacaoSelecionadaFornecedor: cotacaoSelecionada?.fornecedor ?? null,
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
        versaoCotacoesEsperada: versaoCotacoes,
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

      return enriquecerDetalhe(resultado as DetalheBruto, usuario);
    },

    async adicionarItem(solicitacaoId, item, usuario) {
      await garantirVisivel(solicitacaoId, usuario);
      const sol = await solicitacaoRepo.buscarParaTransicao(solicitacaoId);
      if (!sol) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
      if (sol.etapaAtual !== 'RASCUNHO') throw new AppError(409, 'Itens só podem ser alterados em RASCUNHO', 'ETAPA_INVALIDA');
      if (sol.solicitanteId !== usuario.id) throw new AppError(403, 'Apenas o solicitante pode alterar os itens', 'ACESSO_NEGADO');
      return solicitacaoRepo.adicionarItem(solicitacaoId, item);
    },

    async removerItem(solicitacaoId, itemId, usuario) {
      await garantirVisivel(solicitacaoId, usuario);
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
