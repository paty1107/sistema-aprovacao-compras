import { describe, expect, it } from 'vitest';
import { ANEXO_QUANTIDADE_MAXIMA, ANEXO_TAMANHO_MAXIMO, MENSAGENS_ANEXO, problemaDoAnexo } from '../src/index.js';

describe('anexos: regras e textos compartilhados', () => {
  it('limites e frases', () => {
    expect(ANEXO_TAMANHO_MAXIMO).toBe(5 * 1024 * 1024);
    expect(ANEXO_QUANTIDADE_MAXIMA).toBe(10);
    expect(MENSAGENS_ANEXO.tipoNaoPermitido).toBe('Tipo de arquivo não permitido. Use PDF, PNG, JPG ou XLSX.');
    expect(MENSAGENS_ANEXO.tamanhoExcedido).toBe('Arquivo excede o tamanho máximo de 5 MB.');
    expect(MENSAGENS_ANEXO.limiteAtingido).toBe('Limite de 10 anexos por solicitação atingido.');
    expect(MENSAGENS_ANEXO.aviso).toBe('PDF, PNG, JPG ou XLSX, de até 5 MB cada (máximo de 10 arquivos).');
  });

  it.each([
    ['proposta.pdf', 1000, null],
    ['foto.JPG', 1000, null],
    ['foto.jpeg', 1000, null],
    ['planilha.xlsx', 1000, null],
    ['virus.exe', 1000, MENSAGENS_ANEXO.tipoNaoPermitido],
    ['semextensao', 1000, MENSAGENS_ANEXO.tipoNaoPermitido],
    ['grande.pdf', ANEXO_TAMANHO_MAXIMO + 1, MENSAGENS_ANEXO.tamanhoExcedido],
    ['no-limite.pdf', ANEXO_TAMANHO_MAXIMO, null],
  ])('%s (%s bytes)', (name, size, esperado) => {
    expect(problemaDoAnexo({ name, size })).toBe(esperado);
  });
});
