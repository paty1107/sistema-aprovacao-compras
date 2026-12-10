import { AppError } from '../errors/app-error.js';
import type { CotacaoRepository } from '../repositories/cotacao.repository.js';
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
  selecionar(solicitacaoId: string, cotacaoId: string, usuario: UsuarioReq): Promise<unknown>;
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

  return {
    listar(solicitacaoId) {
      return cotacaoRepo.listar(solicitacaoId);
    },

    async criar(solicitacaoId, dados, usuario) {
      if (usuario.perfil !== 'COMPRAS' && usuario.perfil !== 'ADMIN') {
        throw new AppError(403, 'Apenas COMPRAS pode registrar cotações', 'ACESSO_NEGADO');
      }
      await verificarEtapaCotacao(solicitacaoId);
      return cotacaoRepo.criar({ ...dados, solicitacaoId, criadoPorId: usuario.id });
    },

    async selecionar(solicitacaoId, cotacaoId, usuario) {
      if (usuario.perfil !== 'COMPRAS' && usuario.perfil !== 'ADMIN') {
        throw new AppError(403, 'Apenas COMPRAS pode selecionar a cotação vencedora', 'ACESSO_NEGADO');
      }
      await verificarEtapaCotacao(solicitacaoId);
      const cotacao = await cotacaoRepo.buscarPorId(cotacaoId);
      if (!cotacao || cotacao.solicitacaoId !== solicitacaoId) {
        throw new AppError(404, 'Cotação não encontrada', 'NAO_ENCONTRADO');
      }
      return cotacaoRepo.selecionar(solicitacaoId, cotacaoId);
    },
  };
}
