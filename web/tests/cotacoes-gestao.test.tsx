import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Cotacoes, LinhaDoTempo } from '@/components/detalhe/secoes';
import { textoDiferenca } from '@/components/detalhe/lista-cotacoes';
import type { CotacaoDetalhe, SolicitacaoDetalhe } from '@/lib/api/tipos';

const refresh = vi.fn();
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));

const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});

const resposta = (status: number, corpo: unknown = {}) =>
  Promise.resolve(new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } }));

const cot = (id: string, fornecedor: string, valorTotal: string, prazoEntregaDias: number, extra: Partial<CotacaoDetalhe> = {}): CotacaoDetalhe => ({
  id, fornecedor, valorTotal, prazoEntregaDias, observacao: null, selecionada: false, criadoEm: '2026-06-02T10:00:00Z', ...extra,
});

// Estimado: 3 × 6.200,00 + 10 × 45,50 = 19.055,00
function detalhe(parcial: Partial<SolicitacaoDetalhe> = {}): SolicitacaoDetalhe {
  return {
    id: 'sol-1', numero: 42, titulo: 'Notebooks', justificativa: 'Renovar', etapaAtual: 'COTACAO', prazoEtapaAtual: null, motivoReprovacao: null,
    criadoEm: '2026-06-01T15:00:00Z', atualizadoEm: '2026-06-05T15:00:00Z',
    solicitante: { id: 's1', nome: 'Alice', email: 'a@x', perfil: 'SOLICITANTE' }, departamento: { id: 'd1', nome: 'TI' },
    itens: [
      { id: 'i1', descricao: 'Notebook', quantidade: 3, valorUnitarioEstimado: '6200' },
      { id: 'i2', descricao: 'Mouse', quantidade: 10, valorUnitarioEstimado: '45.5' },
    ],
    cotacoes: [cot('c1', 'TecnoMais', '18150.00', 7), cot('c2', 'InfoPrime', '17890.00', 10), cot('c3', 'RápidaTec', '20000.00', 3)],
    anexos: [], historico: [], devolvida: false,
    acoesPermitidas: ['GERENCIAR_COTACOES'], destinoDasAcoes: {}, acoesIndisponiveis: [], versaoCotacoes: 4, limiteDispensa: 5000,
    ...parcial,
  };
}

const corpoEnviado = () => JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
const urlEnviada = () => (fetchMock.mock.calls[0] as [string, RequestInit])[0];
const metodoEnviado = () => (fetchMock.mock.calls[0] as [string, RequestInit])[1].method;

describe('comparativo das cotações', () => {
  it('destaca o menor valor e o menor prazo e mostra a diferença para o estimado', () => {
    render(<Cotacoes sol={detalhe({ acoesPermitidas: [] })} />);
    const tec = screen.getByText('TecnoMais').closest('li')!;
    const info = screen.getByText('InfoPrime').closest('li')!;
    const rapida = screen.getByText('RápidaTec').closest('li')!;
    expect(within(info).getByText('Menor valor')).toBeInTheDocument();
    expect(within(rapida).getByText('Menor prazo')).toBeInTheDocument();
    expect(within(tec).queryByText('Menor valor')).not.toBeInTheDocument();
    expect(within(tec).queryByText('Menor prazo')).not.toBeInTheDocument();
    expect(within(tec).getByText(/−R\$\s905,00 \(−4,75%\) abaixo do estimado/)).toBeInTheDocument();
    expect(within(rapida).getByText(/\+R\$\s945,00 \(\+4,96%\) acima do estimado/)).toBeInTheDocument();
    expect(screen.getByText(/Valor estimado da solicitação/)).toHaveTextContent('19.055,00');
  });

  it('uma só cotação não recebe selos de comparação', () => {
    render(<Cotacoes sol={detalhe({ acoesPermitidas: [], cotacoes: [cot('c1', 'TecnoMais', '18150.00', 7)] })} />);
    expect(screen.queryByText('Menor valor')).not.toBeInTheDocument();
    expect(screen.queryByText('Menor prazo')).not.toBeInTheDocument();
  });

  it('textoDiferenca: igual ao estimado, sem estimado e valor ilegível', () => {
    expect(textoDiferenca({ id: 'a', menorValor: false, menorPrazo: false, diferencaCentavos: 0n, diferencaPercentual: 0 })).toBe('Igual ao estimado');
    expect(textoDiferenca({ id: 'a', menorValor: false, menorPrazo: false, diferencaCentavos: null, diferencaPercentual: null })).toBeNull();
    expect(textoDiferenca({ id: 'a', menorValor: false, menorPrazo: false, diferencaCentavos: 1000n, diferencaPercentual: null })).toMatch(/^\+R\$\s10,00 acima do estimado$/);
  });
});

describe('somente leitura sem GERENCIAR_COTACOES (outro perfil ou outra etapa)', () => {
  it('sem a ação na lista da API: nenhum botão de gestão, mesmo na etapa COTACAO', () => {
    render(<Cotacoes sol={detalhe({ acoesPermitidas: [] })} aoAtualizar={vi.fn()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('TecnoMais')).toBeInTheDocument();
  });

  it('etapa posterior: lista só leitura', () => {
    render(<Cotacoes sol={detalhe({ etapaAtual: 'APROVACAO_FINANCEIRA', acoesPermitidas: [] })} aoAtualizar={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Adicionar/ })).not.toBeInTheDocument();
  });
});

describe('Compras na etapa COTAÇÃO', () => {
  it('mostra adicionar, selecionar, editar e remover por cotação', () => {
    render(<Cotacoes sol={detalhe()} aoAtualizar={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Adicionar cotação' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Selecionar InfoPrime como vencedora' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar cotação de InfoPrime' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remover cotação de InfoPrime' })).toBeInTheDocument();
  });

  it('a cotação já selecionada não tem o botão "Selecionar"', () => {
    render(<Cotacoes sol={detalhe({ cotacoes: [cot('c1', 'TecnoMais', '18150.00', 7, { selecionada: true }), cot('c2', 'InfoPrime', '17890.00', 10)] })} aoAtualizar={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Selecionar TecnoMais como vencedora' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Selecionar InfoPrime como vencedora' })).toBeInTheDocument();
  });

  async function preencher(f: string, v: string, p: string, obs = '') {
    await userEvent.type(screen.getByLabelText(/Fornecedor/), f);
    await userEvent.type(screen.getByLabelText(/Valor total/), v);
    await userEvent.type(screen.getByLabelText(/Prazo de entrega/), p);
    if (obs) await userEvent.type(screen.getByLabelText(/Observações/), obs);
  }

  it('adicionar: envia valor em string decimal (sem float) e a versão lida; a tela troca pelo detalhe devolvido', async () => {
    const novo = detalhe({ versaoCotacoes: 5, cotacoes: [cot('c9', 'Nova Ltda', '1234.56', 5)] });
    fetchMock.mockImplementation(() => resposta(201, novo));
    const aoAtualizar = vi.fn();
    render(<Cotacoes sol={detalhe()} aoAtualizar={aoAtualizar} />);
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar cotação' }));
    await preencher('  Nova Ltda ', '1.234,56', '5', 'Frete incluso');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    await waitFor(() => expect(aoAtualizar).toHaveBeenCalledWith(novo));
    expect(urlEnviada()).toBe('/api/solicitacoes/sol-1/cotacoes');
    expect(metodoEnviado()).toBe('POST');
    expect(corpoEnviado()).toEqual({ fornecedor: 'Nova Ltda', valorTotal: '1234.56', prazoEntregaDias: 5, observacao: 'Frete incluso', versaoCotacoes: 4 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('Cotação adicionada.');
  });

  it('validação no cliente com as mensagens do pacote compartilhado, sem chamar a API', async () => {
    render(<Cotacoes sol={detalhe()} aoAtualizar={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar cotação' }));
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(screen.getByText('Informe o fornecedor.')).toBeInTheDocument();
    expect(screen.getByText('Informe o valor total.')).toBeInTheDocument();
    expect(screen.getByText('Informe o prazo de entrega em dias.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Valor total/), '0,00');
    await userEvent.type(screen.getByLabelText(/Prazo de entrega/), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(screen.getByText('O valor deve ser maior que zero.')).toBeInTheDocument();
    expect(screen.getByText('O prazo deve ser de pelo menos 1 dia.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('editar: abre preenchido (valor em formato brasileiro) e envia PATCH com a versão', async () => {
    fetchMock.mockImplementation(() => resposta(200, detalhe({ versaoCotacoes: 5 })));
    render(<Cotacoes sol={detalhe()} aoAtualizar={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Editar cotação de TecnoMais' }));
    expect(screen.getByLabelText(/Fornecedor/)).toHaveValue('TecnoMais');
    expect(screen.getByLabelText(/Valor total/)).toHaveValue('18.150,00');
    expect(screen.getByLabelText(/Prazo de entrega/)).toHaveValue('7');
    await userEvent.clear(screen.getByLabelText(/Prazo de entrega/));
    await userEvent.type(screen.getByLabelText(/Prazo de entrega/), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(urlEnviada()).toBe('/api/solicitacoes/sol-1/cotacoes/c1');
    expect(metodoEnviado()).toBe('PATCH');
    expect(corpoEnviado()).toMatchObject({ fornecedor: 'TecnoMais', valorTotal: '18150.00', prazoEntregaDias: 4, versaoCotacoes: 4 });
  });

  it('remover pede confirmação; "Voltar" não remove; confirmar envia DELETE com a versão', async () => {
    fetchMock.mockImplementation(() => resposta(200, detalhe({ versaoCotacoes: 5 })));
    render(<Cotacoes sol={detalhe()} aoAtualizar={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remover cotação de InfoPrime' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('InfoPrime');
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Remover cotação de InfoPrime' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sim, remover' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(urlEnviada()).toBe('/api/solicitacoes/sol-1/cotacoes/c2');
    expect(metodoEnviado()).toBe('DELETE');
    expect(corpoEnviado()).toEqual({ versaoCotacoes: 4 });
  });

  it('remover a selecionada avisa que a solicitação ficará sem cotação selecionada', async () => {
    render(<Cotacoes sol={detalhe({ cotacoes: [cot('c1', 'TecnoMais', '18150.00', 7, { selecionada: true })] })} aoAtualizar={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remover cotação de TecnoMais' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/ficará sem cotação selecionada/);
  });

  it('selecionar: POST com a versão; clique duplo envia só uma vez', async () => {
    let liberar: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => { liberar = r; }));
    render(<Cotacoes sol={detalhe()} aoAtualizar={vi.fn()} />);
    const botao = screen.getByRole('button', { name: 'Selecionar InfoPrime como vencedora' });
    await userEvent.dblClick(botao);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlEnviada()).toBe('/api/solicitacoes/sol-1/cotacoes/c2/selecionar');
    expect(corpoEnviado()).toEqual({ versaoCotacoes: 4 });
    liberar(new Response(JSON.stringify(detalhe()), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Cotação de InfoPrime selecionada.'));
  });

  it('409: avisa que outra pessoa alterou, fecha o diálogo e recarrega os dados', async () => {
    fetchMock.mockImplementation(() => resposta(409, { mensagem: 'x', codigo: 'CONCORRENCIA' }));
    const aoAtualizar = vi.fn();
    render(<Cotacoes sol={detalhe()} aoAtualizar={aoAtualizar} />);
    await userEvent.click(screen.getByRole('button', { name: 'Editar cotação de TecnoMais' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/alteradas por outra pessoa/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
    expect(aoAtualizar).not.toHaveBeenCalled();
  });

  it('422 da API: mensagens por campo ficam no formulário aberto', async () => {
    fetchMock.mockImplementation(() => resposta(422, { mensagem: 'Dados inválidos', codigo: 'VALIDACAO', detalhes: [{ campo: 'fornecedor', mensagem: 'Informe o fornecedor.' }] }));
    render(<Cotacoes sol={detalhe()} aoAtualizar={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Editar cotação de TecnoMais' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByText('Informe o fornecedor.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('sessão expirada leva ao login', async () => {
    fetchMock.mockImplementation(() => resposta(401, { mensagem: 'x' }));
    render(<Cotacoes sol={detalhe()} aoAtualizar={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Selecionar InfoPrime como vencedora' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?aviso=sessao-expirada'));
  });
});

describe('linha do tempo: comentário de auditoria do avanço da cotação', () => {
  it.each([
    ['CONCLUIDA', 'Concluída por dispensa: cotação de Fornecedor C, R$ 4.800,00 (limite R$ 5.000,00)'],
    ['APROVACAO_FINANCEIRA', 'Encaminhada ao financeiro: cotação de Fornecedor A, R$ 12.000,00 (acima do limite de R$ 5.000,00)'],
  ] as const)('mostra o texto gravado no passo COTACAO → %s', (destino, texto) => {
    render(
      <LinhaDoTempo
        sol={detalhe({
          etapaAtual: destino,
          historico: [
            { id: 'h1', etapaOrigem: null, etapaDestino: 'RASCUNHO', comentario: null, criadoEm: '2026-06-01T15:00:00Z', usuario: { id: 's1', nome: 'Alice' } },
            { id: 'h2', etapaOrigem: 'COTACAO', etapaDestino: destino, comentario: texto, criadoEm: '2026-06-09T15:00:00Z', usuario: { id: 'c1', nome: 'Carol' } },
          ],
        })}
      />,
    );
    expect(screen.getByText(texto)).toBeInTheDocument();
  });
});
