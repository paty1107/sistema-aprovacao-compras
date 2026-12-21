import { criarGuardaVisibilidade } from '../helpers/visibilidade.js';
import { AppError } from '../errors/app-error.js';
import { CotacoesAlteradas, type AtualizarCotacaoInput, type CotacaoRepository, type ValorDecimal } from '../repositories/cotacao.repository.js';
import type { SolicitacaoRepository } from '../repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';
import type { UsuarioReq } from './solicitacao.service.js';

export interface CriarCotacaoInput {
  fornecedor: string;
  valorTotal: ValorDecimal;
  prazoEntregaDias: number;
  observacao?: string;
}

export interface CotacaoService {
  listar(solicitacaoId: string, usuario: UsuarioReq): Promise<unknown[]>;
  criar(solicitacaoId: string, dados: CriarCotacaoInput, usuario: UsuarioReq, versaoCotacoes?: number): Promise<unknown>;
  atualizar(solicitacaoId: string, cotacaoId: string, dados: AtualizarCotacaoInput, usuario: UsuarioReq, versaoCotacoes?: number): Promise<unknown>;
  remover(solicitacaoId: string, cotacaoId: string, usuario: UsuarioReq, versaoCotacoes?: number): Promise<void>;
  selecionar(solicitacaoId: string, cotacaoId: string, usuario: UsuarioReq, versaoCotacoes?: number): Promise<unknown>;
}

function apenasCompras(usuario: UsuarioReq, mensagem: string): void {
  if (usuario.perfil !== 'COMPRAS') throw new AppError(403, mensagem, 'ACESSO_NEGADO');
}

const CONFLITO = () =>
  new AppError(409, 'As cotações foram alteradas por outra pessoa. Recarregue para ver a versão atual.', 'CONCORRENCIA');

export function criarCotacaoService(
  cotacaoRepo: CotacaoRepository,
  solicitacaoRepo: SolicitacaoRepository,
  usuarioRepo: UsuarioRepository,
): CotacaoService {
  // 404 para quem não vê a solicitação, ANTES de qualquer outra checagem (perfil, etapa, cotação).
  const garantirVisivel = criarGuardaVisibilidade(solicitacaoRepo, usuarioRepo);

  async function verificarEtapaCotacao(solicitacaoId: string) {
    const sol = await solicitacaoRepo.buscarParaTransicao(solicitacaoId);
    if (!sol) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
    if (sol.etapaAtual !== 'COTACAO') throw new AppError(409, 'Cotações só podem ser gerenciadas na etapa COTACAO', 'ETAPA_INVALIDA');
    return sol;
  }

  async function buscarCotacaoOuErro(solicitacaoId: string, cotacaoId: string) {
    const cotacao = await cotacaoRepo.buscarPorId(cotacaoId);
    if (!cotacao || cotacao.solicitacaoId !== solicitacaoId) throw new AppError(404, 'Cotação não encontrada', 'NAO_ENCONTRADO');
    return cotacao;
  }

  /** Executa a alteração; "cotações alteradas" (lançado na transação) vira 409. */
  async function comConflito<T>(operacao: () => Promise<T>): Promise<T> {
    try {
      return await operacao();
    } catch (erro) {
      if (erro instanceof CotacoesAlteradas) throw CONFLITO();
      throw erro;
    }
  }

  return {
    async listar(solicitacaoId, usuario) {
      await garantirVisivel(solicitacaoId, usuario);
      return cotacaoRepo.listar(solicitacaoId);
    },

    async criar(solicitacaoId, dados, usuario, versaoCotacoes) {
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      apenasCompras(usuario, 'Apenas COMPRAS pode registrar cotações');
      await verificarEtapaCotacao(solicitacaoId);
      return comConflito(() => cotacaoRepo.criar({ ...dados, solicitacaoId, criadoPorId: usuario.id, versaoEsperada: versaoCotacoes }));
    },

    async atualizar(solicitacaoId, cotacaoId, dados, usuario, versaoCotacoes) {
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      apenasCompras(usuario, 'Apenas COMPRAS pode editar cotações');
      await verificarEtapaCotacao(solicitacaoId);
      await buscarCotacaoOuErro(solicitacaoId, cotacaoId);
      return comConflito(() => cotacaoRepo.atualizar(solicitacaoId, cotacaoId, dados, versaoCotacoes));
    },

    async remover(solicitacaoId, cotacaoId, usuario, versaoCotacoes) {
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      apenasCompras(usuario, 'Apenas COMPRAS pode remover cotações');
      await verificarEtapaCotacao(solicitacaoId);
      await buscarCotacaoOuErro(solicitacaoId, cotacaoId);
      const removida = await comConflito(() => cotacaoRepo.remover(solicitacaoId, cotacaoId, versaoCotacoes));
      if (!removida) throw new AppError(404, 'Cotação não encontrada', 'NAO_ENCONTRADO');
    },

    async selecionar(solicitacaoId, cotacaoId, usuario, versaoCotacoes) {
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      await garantirVisivel(solicitacaoId, usuario);
      apenasCompras(usuario, 'Apenas COMPRAS pode selecionar a cotação vencedora');
      await verificarEtapaCotacao(solicitacaoId);
      await buscarCotacaoOuErro(solicitacaoId, cotacaoId);
      return comConflito(() => cotacaoRepo.selecionar(solicitacaoId, cotacaoId, versaoCotacoes));
    },
  };
}
