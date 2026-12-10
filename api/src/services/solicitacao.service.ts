import type { Perfil } from '../generated/prisma/enums.js';
import { AppError } from '../errors/app-error.js';
import type { CriarSolicitacaoInput, SolicitacaoRepository } from '../repositories/solicitacao.repository.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';
import { type AcaoTransicao, type EntradaTransicao, resolverTransicao } from './maquina-estados.js';

export interface CorpoTransicao {
  acao: AcaoTransicao;
  motivo?: string;
  comentario?: string;
}

export interface UsuarioReq {
  id: string;
  perfil: Perfil;
}

export interface SolicitacaoService {
  criar(dados: Omit<CriarSolicitacaoInput, 'solicitanteId' | 'departamentoId'>, usuario: UsuarioReq): Promise<unknown>;
  buscarPorId(id: string): Promise<unknown>;
  listar(): Promise<unknown[]>;
  transicionar(id: string, corpo: CorpoTransicao, usuario: UsuarioReq): Promise<unknown>;
}

export function criarSolicitacaoService(
  solicitacaoRepo: SolicitacaoRepository,
  usuarioRepo: UsuarioRepository,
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

    async buscarPorId(id) {
      const sol = await solicitacaoRepo.buscarComDetalhes(id);
      if (!sol) throw new AppError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO');
      return sol;
    },

    listar() {
      return solicitacaoRepo.listar();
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

      return resultado;
    },
  };
}
