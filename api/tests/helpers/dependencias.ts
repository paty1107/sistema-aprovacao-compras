/**
 * Helper de teste: monta um objeto Dependencias completo com stubs que não
 * fazem nada, permitindo sobrescrever apenas o que cada teste precisa.
 *
 * Uso:
 *   criarApp(criarDependenciasDeTeste())
 *   criarApp(criarDependenciasDeTeste({ authService: meuAuthService }))
 */
import type { Dependencias } from '../../src/app.js';
import type { AnexoDownload } from '../../src/services/anexo.service.js';

const METRICAS_VAZIAS = {
  totalPorEtapa: [],
  atrasadasPorEtapa: [],
  tempoMedioAprovacaoHoras: null as null,
  valorAprovadoPorMes: [], valorAprovadoPeriodo: 0, valorAprovadoUltimosMeses: [],
  topDepartamentos: [],
};

const DOWNLOAD_VAZIO: AnexoDownload = {
  stream: null as never,
  nomeOriginal: '',
  mimeType: '',
  tamanhoBytes: 0,
};

/** Dependências padrão — todos os métodos retornam valores inertes. */
function dependenciasPadrao(): Dependencias {
  return {
    healthService: {
      verificar: async () => ({ status: 'ok' as const, banco: 'ok' as const, uptimeSegundos: 0, timestamp: new Date().toISOString() }),
    },
    authService: {
      login: async () => ({ token: 'stub', usuario: { id: '', nome: '', email: '', perfil: 'SOLICITANTE' as const } }),
      me: async () => ({ id: '', nome: '', email: '', perfil: 'SOLICITANTE' as const }),
    },
    solicitacaoService: {
      criar: async () => ({}),
      buscarPorId: async () => ({}),
      atualizar: async () => ({}),
      listar: async () => ({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 } }),
      transicionar: async () => ({}),
      adicionarItem: async () => ({}),
      removerItem: async () => ({}),
    },
    departamentoService: {
      listar: async () => [],
      buscarPorId: async () => ({}),
    },
    cotacaoService: {
      listar: async () => [],
      criar: async () => ({}),
      atualizar: async () => ({}),
      remover: async () => undefined,
      selecionar: async () => ({}),
    },
    painelService: {
      buscarMetricas: async () => METRICAS_VAZIAS,
    },
    anexoService: {
      upload: async () => ({}),
      download: async () => DOWNLOAD_VAZIO,
      remover: async () => {},
    },
    slaService: {
      executarJobSLA: async () => {},
      executarResumoSemanal: async () => {},
    },
    exportacaoService: {
      gerarPdf: async () => ({ buffer: Buffer.alloc(0), filename: 'solicitacao-0.pdf' }),
      exportarExcel: async () => ({ buffer: Buffer.alloc(0), filename: 'solicitacoes.xlsx' }),
    },
  };
}

export function criarDependenciasDeTeste(sobrescritas: Partial<Dependencias> = {}): Dependencias {
  return { ...dependenciasPadrao(), ...sobrescritas };
}
