import type { FiltroVisibilidade, FiltrosPainel, PainelMetricas, PainelRepository } from '../repositories/painel.repository.js';
import type { UsuarioRepository } from '../repositories/usuario.repository.js';
import type { UsuarioReq } from './solicitacao.service.js';

export interface FiltrosConsultaPainel {
  criadoDe?: Date;
  criadoAte?: Date;
}

export interface PainelService {
  buscarMetricas(filtros: FiltrosConsultaPainel, usuario: UsuarioReq): Promise<PainelMetricas>;
}

const ETAPAS_A_PARTIR_DE_COTACAO = ['COTACAO', 'APROVACAO_FINANCEIRA', 'CONCLUIDA', 'REPROVADA', 'CANCELADA'];
const ETAPAS_A_PARTIR_DE_FINANCEIRO = ['APROVACAO_FINANCEIRA', 'CONCLUIDA', 'REPROVADA', 'CANCELADA'];

async function calcularFiltroVisibilidade(
  usuario: UsuarioReq,
  usuarioRepo: UsuarioRepository,
): Promise<FiltroVisibilidade> {
  if (usuario.perfil === 'ADMIN') return { tipo: 'admin' };
  if (usuario.perfil === 'SOLICITANTE') return { tipo: 'solicitante', id: usuario.id };
  if (usuario.perfil === 'COMPRAS') return { tipo: 'etapas', etapas: ETAPAS_A_PARTIR_DE_COTACAO };
  if (usuario.perfil === 'FINANCEIRO') return { tipo: 'etapas', etapas: ETAPAS_A_PARTIR_DE_FINANCEIRO };

  // GESTOR: apenas o próprio departamento
  const u = await usuarioRepo.buscarPorId(usuario.id);
  if (!u?.departamentoId) return { tipo: 'etapas', etapas: [] };
  return { tipo: 'departamento', id: u.departamentoId };
}

export function criarPainelService(
  painelRepo: PainelRepository,
  usuarioRepo: UsuarioRepository,
): PainelService {
  return {
    async buscarMetricas({ criadoDe, criadoAte }, usuario) {
      const visibilidade = await calcularFiltroVisibilidade(usuario, usuarioRepo);
      const filtros: FiltrosPainel = { visibilidade, criadoDe, criadoAte };
      return painelRepo.buscarMetricas(filtros);
    },
  };
}
