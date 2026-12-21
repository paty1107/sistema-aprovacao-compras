import type { Etapa } from './etapas';
import type { AcaoPermitida, AcaoTransicao } from './api/tipos';

/**
 * Só APRESENTAÇÃO das ações: texto, estilo e se pedem texto ou confirmação.
 * QUEM pode fazer o quê e QUANDO vem do back-end (`acoesPermitidas`): nada aqui decide permissão.
 */
export interface ConfigAcao {
  rotulo: string;
  variante: 'default' | 'outline' | 'destructive';
  /** 'texto' abre diálogo com campo obrigatório; 'confirmacao' pede só a confirmação; 'direta' executa no clique. */
  modo: 'direta' | 'texto' | 'confirmacao';
  /** Campo da API que recebe o texto do diálogo. */
  campo?: 'motivo' | 'comentario';
  tituloDialogo?: string;
  rotuloCampo?: string;
  ajudaCampo?: string;
  textoConfirmar?: string;
  sucesso: string;
}

export const CONFIG_ACOES: Record<AcaoTransicao, ConfigAcao> = {
  SUBMETER: { rotulo: 'Enviar para aprovação', variante: 'default', modo: 'direta', sucesso: 'Solicitação enviada para aprovação do gestor.' },
  APROVAR_GESTOR: { rotulo: 'Aprovar', variante: 'default', modo: 'direta', sucesso: 'Solicitação aprovada e enviada para cotação.' },
  DEVOLVER: {
    rotulo: 'Devolver para ajuste', variante: 'outline', modo: 'texto', campo: 'comentario',
    tituloDialogo: 'Devolver para ajuste', rotuloCampo: 'O que precisa ser ajustado?',
    ajudaCampo: 'O solicitante verá este comentário e poderá corrigir e reenviar.', textoConfirmar: 'Devolver',
    sucesso: 'Solicitação devolvida ao solicitante para ajuste.',
  },
  REPROVAR_GESTOR: {
    rotulo: 'Reprovar', variante: 'destructive', modo: 'texto', campo: 'motivo',
    tituloDialogo: 'Reprovar solicitação', rotuloCampo: 'Motivo da reprovação',
    ajudaCampo: 'O motivo fica registrado no histórico e é informado ao solicitante.', textoConfirmar: 'Reprovar',
    sucesso: 'Solicitação reprovada.',
  },
  AVANCAR_COTACAO: {
    rotulo: 'Encaminhar ao financeiro', variante: 'default', modo: 'confirmacao',
    tituloDialogo: 'Encaminhar ao financeiro?', textoConfirmar: 'Sim, encaminhar',
    sucesso: 'Solicitação encaminhada ao financeiro.',
  },
  APROVAR_FINANCEIRO: { rotulo: 'Aprovar (financeiro)', variante: 'default', modo: 'direta', sucesso: 'Solicitação aprovada pelo financeiro e concluída.' },
  REPROVAR_FINANCEIRO: {
    rotulo: 'Reprovar (financeiro)', variante: 'destructive', modo: 'texto', campo: 'motivo',
    tituloDialogo: 'Reprovar solicitação', rotuloCampo: 'Motivo da reprovação',
    ajudaCampo: 'O motivo fica registrado no histórico e é informado ao solicitante.', textoConfirmar: 'Reprovar',
    sucesso: 'Solicitação reprovada pelo financeiro.',
  },
  CANCELAR: {
    rotulo: 'Cancelar solicitação', variante: 'outline', modo: 'confirmacao',
    tituloDialogo: 'Cancelar esta solicitação?', textoConfirmar: 'Sim, cancelar',
    sucesso: 'Solicitação cancelada.',
  },
};

/** AVANCAR_COTACAO muda de texto conforme o destino informado pela API (concluir ou ir ao financeiro). */
export function configDaAcao(acao: AcaoTransicao, destino?: Etapa): ConfigAcao {
  const base = CONFIG_ACOES[acao];
  if (acao === 'AVANCAR_COTACAO' && destino === 'CONCLUIDA') {
    return {
      ...base, rotulo: 'Concluir (dispensa de aprovação financeira)', tituloDialogo: 'Concluir a solicitação?', textoConfirmar: 'Sim, concluir',
      sucesso: 'Solicitação concluída (abaixo do limite de dispensa do financeiro).',
    };
  }
  return base;
}

export function ehTransicao(acao: AcaoPermitida): acao is AcaoTransicao {
  return acao !== 'EDITAR' && acao !== 'GERENCIAR_COTACOES';
}

/** Ordem de exibição: ações positivas primeiro, destrutivas por último. */
export const ORDEM_EXIBICAO: AcaoTransicao[] = [
  'SUBMETER', 'APROVAR_GESTOR', 'AVANCAR_COTACAO', 'APROVAR_FINANCEIRO',
  'DEVOLVER', 'REPROVAR_GESTOR', 'REPROVAR_FINANCEIRO', 'CANCELAR',
];
