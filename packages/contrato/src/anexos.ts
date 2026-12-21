/**
 * Regras e textos dos anexos, uma só vez para API e front. A API é quem decide de verdade (confere o tipo
 * pelo CONTEÚDO do arquivo); o front usa as mesmas regras e frases só para avisar antes do envio.
 */
export const ANEXO_TAMANHO_MAXIMO = 5 * 1024 * 1024; // 5 MB
export const ANEXO_QUANTIDADE_MAXIMA = 10;
export const ANEXO_EXTENSOES = ['pdf', 'png', 'jpg', 'jpeg', 'xlsx'] as const;

export const MENSAGENS_ANEXO = {
  tipoNaoPermitido: 'Tipo de arquivo não permitido. Use PDF, PNG, JPG ou XLSX.',
  tamanhoExcedido: `Arquivo excede o tamanho máximo de ${ANEXO_TAMANHO_MAXIMO / (1024 * 1024)} MB.`,
  limiteAtingido: `Limite de ${ANEXO_QUANTIDADE_MAXIMA} anexos por solicitação atingido.`,
  /** Dica fixa mostrada ao lado do campo de anexos. */
  aviso: `PDF, PNG, JPG ou XLSX, de até ${ANEXO_TAMANHO_MAXIMO / (1024 * 1024)} MB cada (máximo de ${ANEXO_QUANTIDADE_MAXIMA} arquivos).`,
} as const;

/** Motivo de o arquivo provavelmente ser recusado (pelo nome e tamanho), ou null. Não olha o conteúdo. */
export function problemaDoAnexo(arquivo: { name: string; size: number }): string | null {
  const ext = arquivo.name.includes('.') ? arquivo.name.split('.').pop()!.toLowerCase() : '';
  if (!(ANEXO_EXTENSOES as readonly string[]).includes(ext)) return MENSAGENS_ANEXO.tipoNaoPermitido;
  if (arquivo.size > ANEXO_TAMANHO_MAXIMO) return MENSAGENS_ANEXO.tamanhoExcedido;
  return null;
}
