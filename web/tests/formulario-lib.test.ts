import { MENSAGENS } from '@flowdesk/contrato';
import { describe, expect, it } from 'vitest';
import {
  type DadosForm, assinatura, centavosParaTexto, dadosIniciais, errosDeDetalhes, formatarCentavos, idCampoItem, normalizarValorDigitado,
  paraPayload, primeiroCampoInvalido, problemaDoArquivo, subtotalDoItem, temErros, totalEstimado, validar,
} from '@/lib/formulario';

const item = (chave: string, descricao = 'Notebook', quantidade = '2', valor = '6.200,00') => ({ chave, descricao, quantidade, valor });
const dados = (parcial: Partial<DadosForm> = {}): DadosForm => ({
  titulo: 'Notebooks do time',
  justificativa: 'Renovar o parque de equipamentos',
  itens: [item('a')],
  ...parcial,
});

describe('dinheiro no formulário (sem float)', () => {
  it('converte o texto digitado em string decimal para a API', () => {
    expect(paraPayload(dados()).itens[0]).toEqual({ descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200.00' });
    expect(paraPayload(dados({ itens: [item('a', 'x', '1', 'R$ 45,5')] })).itens[0]!.valorUnitarioEstimado).toBe('45.50');
  });

  it('0,10 × 3 = R$ 0,30 exatos (float daria 0.30000000000000004)', () => {
    const d = dados({ itens: [item('a', 'Clipe', '3', '0,10')] });
    expect(subtotalDoItem(d.itens[0]!)).toBe(30n);
    expect(formatarCentavos(totalEstimado(d))).toMatch(/R\$\s0,30/);
  });

  it('o total soma os subtotais válidos e ignora itens incompletos', () => {
    const d = dados({ itens: [item('a', 'A', '3', '6.200,00'), item('b', 'B', '10', '45,50'), item('c', 'C', '', 'abc')] });
    expect(totalEstimado(d)).toBe(1_860_000n + 45_500n);
    expect(subtotalDoItem(d.itens[2]!)).toBeNull();
  });

  it('normaliza o valor ao sair do campo; texto inválido fica como está', () => {
    expect(normalizarValorDigitado('1234,5')).toBe(centavosParaTexto(123450n));
    expect(normalizarValorDigitado('abc')).toBe('abc');
    expect(normalizarValorDigitado('0')).toBe('0');
  });

  it('carrega do detalhe: "6200.00" vira "6.200,00"', () => {
    const d = dadosIniciais({ titulo: 'T', justificativa: 'J', itens: [{ id: '1', descricao: 'Mesa', quantidade: 2, valorUnitarioEstimado: '6200' }] });
    expect(d.itens[0]).toMatchObject({ descricao: 'Mesa', quantidade: '2', valor: '6.200,00' });
  });
});

describe('validação com o schema compartilhado (mesmas mensagens da API)', () => {
  it('dados válidos: sem erros', () => {
    expect(temErros(validar(dados(), 'rascunho'))).toBe(false);
    expect(temErros(validar(dados(), 'envio'))).toBe(false);
  });

  it('título e justificativa', () => {
    const e = validar(dados({ titulo: 'ab', justificativa: 'curta' }), 'rascunho');
    expect(e.titulo).toBe(MENSAGENS.tituloCurto);
    expect(e.justificativa).toBe(MENSAGENS.justificativaCurta);
    expect(validar(dados({ titulo: '   ' }), 'rascunho').titulo).toBe(MENSAGENS.tituloObrigatorio);
  });

  it('item: descrição, quantidade (inteiro ≥ 1) e valor (> 0)', () => {
    const e = validar(dados({ itens: [item('a', '', '0', '0,00'), item('b', 'ok', '1,5', 'abc'), item('c', 'ok', '', '')] }), 'rascunho');
    expect(e.itensCampos['a']).toEqual({ descricao: MENSAGENS.descricaoObrigatoria, quantidade: MENSAGENS.quantidadeMinima, valor: MENSAGENS.valorMinimo });
    expect(e.itensCampos['b']).toEqual({ quantidade: MENSAGENS.quantidadeInvalida, valor: MENSAGENS.valorInvalido });
    expect(e.itensCampos['c']).toEqual({ quantidade: MENSAGENS.quantidadeInvalida, valor: MENSAGENS.valorInvalido });
  });

  it('rascunho aceita zero itens; envio exige pelo menos 1', () => {
    expect(temErros(validar(dados({ itens: [] }), 'rascunho'))).toBe(false);
    expect(validar(dados({ itens: [] }), 'envio').itens).toBe(MENSAGENS.semItens);
  });

  it('o foco vai para o primeiro campo inválido, na ordem da tela', () => {
    const d = dados({ titulo: 'ab', itens: [item('a', '', '1', '1,00')] });
    expect(primeiroCampoInvalido(validar(d, 'rascunho'), d)).toBe('campo-titulo');
    const d2 = dados({ justificativa: 'x' });
    expect(primeiroCampoInvalido(validar(d2, 'rascunho'), d2)).toBe('campo-justificativa');
    const d3 = dados({ itens: [item('a'), item('b', '', '1', '1,00')] });
    expect(primeiroCampoInvalido(validar(d3, 'rascunho'), d3)).toBe(idCampoItem('b', 'descricao'));
    const d4 = dados({ itens: [] });
    expect(primeiroCampoInvalido(validar(d4, 'envio'), d4)).toBe('adicionar-item');
    expect(primeiroCampoInvalido(validar(dados(), 'envio'), dados())).toBeNull();
  });

  it('erros devolvidos pela API (campo pontuado) caem nos mesmos campos da tela', () => {
    const d = dados({ itens: [item('a'), item('b')] });
    const e = errosDeDetalhes(
      [
        { campo: 'titulo', mensagem: 'T' },
        { campo: 'itens.1.valorUnitarioEstimado', mensagem: 'V' },
        { campo: 'itens.1.quantidade', mensagem: 'Q' },
        { campo: 'itens', mensagem: 'L' },
        { campo: 'itens.9.descricao', mensagem: 'fora' },
      ],
      d,
    );
    expect(e).toEqual({ titulo: 'T', itens: 'L', itensCampos: { b: { valor: 'V', quantidade: 'Q' } } });
  });
});

describe('alterações e anexos', () => {
  it('assinatura ignora a chave de tela e muda quando o conteúdo muda', () => {
    const a = dados({ itens: [item('x')] });
    const b = dados({ itens: [item('y')] });
    expect(assinatura(a)).toBe(assinatura(b));
    expect(assinatura(a)).not.toBe(assinatura({ ...a, titulo: 'Outro título' }));
  });

  it.each([
    ['proposta.pdf', 1000, null],
    ['foto.JPG', 1000, null],
    ['planilha.xlsx', 1000, null],
    ['virus.exe', 1000, 'Tipo não permitido. Use PDF, PNG, JPG ou XLSX.'],
    ['semextensao', 1000, 'Tipo não permitido. Use PDF, PNG, JPG ou XLSX.'],
    ['grande.pdf', 5 * 1024 * 1024 + 1, 'Arquivo maior que 5 MB.'],
    ['vazio.pdf', 0, 'O arquivo está vazio.'],
  ])('arquivo %s (%s bytes)', (name, size, esperado) => {
    expect(problemaDoArquivo({ name, size })).toBe(esperado);
  });
});
