import { AppError } from '../errors/app-error.js';
import type { AtualizarCotacaoInput, CotacaoRepository } from '../repositories/cotacao.repository.js';
import type { SolicitacaoRepository } from '../repositories/solicitacao.repository.js';
import type { UsuarioReq } from './solicitacao.service.js';

export interface CriarCotacaoInput {
  fornecedor: string;
  valorTotal: number;
  prazoEntregaDias: number;
  observacao?: string;
}

export interface CotacaoService {
  listar(solicitacaoId: string): Promise<unknown[]>;
  criar(solicitacaoId: string, dados: CriarCotacaoInput, usuario: UsuarioReq): Promise<unknown>;
  atualizar(solicitacaoId: string, cotacaoId: string, dados: AtualizarCotacaoInput, usuario: UsuarioReq): Promise<unknown>;
  selecionar(solicitacaoId: string, cotacaoId: string, usuario: UsuarioReq): Promise<unknown>;
}

function apenasCompras(usuario: UsuarioReq, mensagem: string): void {
  if (usuario.perfil !== 'COMPRAS') throw new AppError(403, mensagem, 'ACESSO_NEGADO');
}

export function criarCotacaoService(
  cotacaoRepo: CotacaoRepository,
  solicitacaoRepo: SolicitacaoRepository,
): CotacaoService {
  async function verificarEtapaCotacao(solicitacaoId: string) {
    const sol = await solicitacaoRepo.buscarParaTransicao(solicitacaoId);
    if (!sol) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
    if (sol.etapaAtual !== 'COTACAO') throw new AppError(409, 'Cotações só podem ser gerenciadas na etapa COTACAO', 'ETAPA_INVALIDA');
    return sol;
  }

  async function buscarCotacaoOuErro(solicitacaoId: string, cotacaoId: string) {
    const cotacao = await cotacaoRepo.buscarPorId(cotacaoId);
    if (!cotacao || cotacao.solicitacaoId !== solicitacaoId) {
      throw new AppError(404, 'Cotação não encontrada', 'NAO_ENCONTRADO');
    }
    return cotacao;
  }

  return {
    listar(solicitacaoId) {
      return cotacaoRepo.listar(solicitacaoId);
    },

    async criar(solicitacaoId, dados, usuario) {
      apenasCompras(usuario, 'Apenas COMPRAS pode registrar cotações');
      await verificarEtapaCotacao(solicitacaoId);
      return cotacaoRepo.criar({ ...dados, solicitacaoId, criadoPorId: usuario.id });
    },

    async atualizar(solicitacaoId, cotacaoId, dados, usuario) {
      apenasCompras(usuario, 'Apenas COMPRAS pode editar cotações');
      await verificarEtapaCotacao(solicitacaoId);
      await buscarCotacaoOuErro(solicitacaoId, cotacaoId);
      return cotacaoRepo.atualizar(cotacaoId, dados);
    },

    async selecionar(solicitacaoId, cotacaoId, usuario) {
      apenasCompras(usuario, 'Apenas COMPRAS pode selecionar a cotação vencedora');
      await verificarEtapaCotacao(solicitacaoId);
      await buscarCotacaoOuErro(solicitacaoId, cotacaoId);
      return cotacaoRepo.selecionar(solicitacaoId, cotacaoId);
    },
  };
}
