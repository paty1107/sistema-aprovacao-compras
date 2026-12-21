import { describe, expect, it } from 'vitest';
import { LIMITES, MENSAGENS, edicaoSchema, envioSchema, itemSchema, rascunhoSchema } from '../src/index.js';

const item = { descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200.00' };
const valido = { titulo: 'Notebooks do time', justificativa: 'Renovar o parque de equipamentos', itens: [item] };

function mensagens(resultado: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  // A tela mostra a PRIMEIRA mensagem de cada campo.
  const saida: Record<string, string> = {};
  for (const i of resultado.error?.issues ?? []) saida[i.path.join('.')] ??= i.message;
  return saida;
}

describe('schemas compartilhados de solicitação', () => {
  it('aceita um rascunho válido e normaliza o valor para string com 2 casas', () => {
    const r = rascunhoSchema.parse({ ...valido, itens: [{ ...item, valorUnitarioEstimado: 45.5 }] });
    expect(r.itens[0]!.valorUnitarioEstimado).toBe('45.50');
  });

  it('apara espaços antes de validar (só espaços não conta como preenchido)', () => {
    const r = rascunhoSchema.safeParse({ ...valido, titulo: '   ' });
    expect(mensagens(r)['titulo']).toBe(MENSAGENS.tituloObrigatorio);
    expect(rascunhoSchema.parse({ ...valido, titulo: '  Abc  ' }).titulo).toBe('Abc');
  });

  it('título: 3 a 120 caracteres', () => {
    expect(mensagens(rascunhoSchema.safeParse({ ...valido, titulo: 'ab' }))['titulo']).toBe(MENSAGENS.tituloCurto);
    expect(rascunhoSchema.safeParse({ ...valido, titulo: 'abc' }).success).toBe(true);
    expect(rascunhoSchema.safeParse({ ...valido, titulo: 'a'.repeat(LIMITES.tituloMax) }).success).toBe(true);
    expect(mensagens(rascunhoSchema.safeParse({ ...valido, titulo: 'a'.repeat(LIMITES.tituloMax + 1) }))['titulo']).toBe(MENSAGENS.tituloLongo);
  });

  it('justificativa: 10 a 1000 caracteres', () => {
    expect(mensagens(rascunhoSchema.safeParse({ ...valido, justificativa: 'curta' }))['justificativa']).toBe(MENSAGENS.justificativaCurta);
    expect(rascunhoSchema.safeParse({ ...valido, justificativa: 'a'.repeat(10) }).success).toBe(true);
    expect(rascunhoSchema.safeParse({ ...valido, justificativa: 'a'.repeat(1000) }).success).toBe(true);
    expect(mensagens(rascunhoSchema.safeParse({ ...valido, justificativa: 'a'.repeat(1001) }))['justificativa']).toBe(MENSAGENS.justificativaLonga);
  });

  it('campos ausentes têm mensagem em português', () => {
    const m = mensagens(rascunhoSchema.safeParse({ itens: [] }));
    expect(m['titulo']).toBe(MENSAGENS.tituloObrigatorio);
    expect(m['justificativa']).toBe(MENSAGENS.justificativaObrigatoria);
  });

  it('quantidade: inteiro ≥ 1', () => {
    expect(mensagens(itemSchema.safeParse({ ...item, quantidade: 0 }))['quantidade']).toBe(MENSAGENS.quantidadeMinima);
    expect(mensagens(itemSchema.safeParse({ ...item, quantidade: -2 }))['quantidade']).toBe(MENSAGENS.quantidadeMinima);
    expect(mensagens(itemSchema.safeParse({ ...item, quantidade: 1.5 }))['quantidade']).toBe(MENSAGENS.quantidadeInvalida);
    expect(mensagens(itemSchema.safeParse({ ...item, quantidade: '2' }))['quantidade']).toBe(MENSAGENS.quantidadeInvalida);
    expect(mensagens(itemSchema.safeParse({ ...item, quantidade: LIMITES.quantidadeMax + 1 }))['quantidade']).toBe(MENSAGENS.quantidadeMaxima);
  });

  it('valor unitário: > 0, até 2 casas, sem float com ruído', () => {
    const v = (valorUnitarioEstimado: unknown) => mensagens(itemSchema.safeParse({ ...item, valorUnitarioEstimado }))['valorUnitarioEstimado'];
    expect(v('0')).toBe(MENSAGENS.valorMinimo);
    expect(v('')).toBe(MENSAGENS.valorObrigatorio);
    expect(v('   ')).toBe(MENSAGENS.valorObrigatorio);
    expect(v('0.00')).toBe(MENSAGENS.valorMinimo);
    expect(v('-5')).toBe(MENSAGENS.valorInvalido);
    expect(v('10.999')).toBe(MENSAGENS.valorInvalido);
    expect(v('abc')).toBe(MENSAGENS.valorInvalido);
    expect(v(0.1 + 0.2)).toBe(MENSAGENS.valorInvalido);
    expect(v('99999999999.00')).toBe(MENSAGENS.valorInvalido);
    expect(v(undefined)).toBe(MENSAGENS.valorObrigatorio);
    expect(itemSchema.parse({ ...item, valorUnitarioEstimado: '9999999999.99' }).valorUnitarioEstimado).toBe('9999999999.99');
  });

  it('descrição do item: obrigatória e com limite', () => {
    expect(mensagens(itemSchema.safeParse({ ...item, descricao: ' ' }))['descricao']).toBe(MENSAGENS.descricaoObrigatoria);
    expect(mensagens(itemSchema.safeParse({ ...item, descricao: 'a'.repeat(201) }))['descricao']).toBe(MENSAGENS.descricaoLonga);
  });

  it('rascunho aceita zero itens; envio exige pelo menos 1', () => {
    expect(rascunhoSchema.safeParse({ ...valido, itens: [] }).success).toBe(true);
    expect(mensagens(envioSchema.safeParse({ ...valido, itens: [] }))['itens']).toBe(MENSAGENS.semItens);
    expect(envioSchema.safeParse(valido).success).toBe(true);
  });

  it('o erro de um item aponta o caminho do item (itens.1.quantidade)', () => {
    const r = rascunhoSchema.safeParse({ ...valido, itens: [item, { ...item, quantidade: 0 }] });
    expect(mensagens(r)['itens.1.quantidade']).toBe(MENSAGENS.quantidadeMinima);
  });

  it('limite de itens', () => {
    const muitos = Array.from({ length: LIMITES.itensMax + 1 }, () => item);
    expect(mensagens(rascunhoSchema.safeParse({ ...valido, itens: muitos }))['itens']).toBe(MENSAGENS.itensDemais);
  });

  it('edição aceita a versão lida (atualizadoEm) e rejeita lixo', () => {
    expect(edicaoSchema.safeParse({ ...valido, atualizadoEm: '2026-06-05T15:00:00.000Z' }).success).toBe(true);
    expect(edicaoSchema.safeParse(valido).success).toBe(true);
    expect(edicaoSchema.safeParse({ ...valido, atualizadoEm: 'ontem' }).success).toBe(false);
  });
});

describe('sem mensagens duplicadas', () => {
  it('descrição vazia gera um único erro', () => {
    const r = itemSchema.safeParse({ descricao: '', quantidade: 1, valorUnitarioEstimado: '1' });
    expect(r.error?.issues.filter((i) => i.path[0] === 'descricao')).toHaveLength(1);
  });
});

describe('mensagens distintas para o valor unitário', () => {
  const v = (valorUnitarioEstimado: unknown) =>
    itemSchema.safeParse({ descricao: 'x', quantidade: 1, valorUnitarioEstimado }).error?.issues.map((i) => i.message);

  it('zero, vazio e formato inválido dizem coisas diferentes', () => {
    expect(v('0.00')).toEqual(['O valor deve ser maior que zero.']);
    expect(v('')).toEqual(['Informe o valor unitário.']);
    expect(v('10.999')).toEqual([MENSAGENS.valorInvalido]);
    expect(v('abc')).toEqual([MENSAGENS.valorInvalido]);
    expect(new Set([MENSAGENS.valorMinimo, MENSAGENS.valorObrigatorio, MENSAGENS.valorInvalido]).size).toBe(3);
  });
});
