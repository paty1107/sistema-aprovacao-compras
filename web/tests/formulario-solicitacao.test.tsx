import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MENSAGENS, MENSAGENS_ANEXO } from '@flowdesk/contrato';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Link from 'next/link';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

import { FormularioSolicitacao } from '@/components/formulario/formulario-solicitacao';

const ID = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b';
const VERSAO = '2026-06-05T15:00:00.000Z';

const inicial = (parcial: Partial<SolicitacaoDetalhe> = {}) =>
  ({
    id: ID, numero: 42, titulo: 'Notebooks do time', justificativa: 'Renovar o parque de equipamentos', atualizadoEm: VERSAO,
    itens: [{ id: 'i1', descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200' }],
    anexos: [{ id: 'a1', nomeOriginal: 'proposta.pdf', mimeType: 'application/pdf', tamanhoBytes: 2048, criadoEm: VERSAO }],
    ...parcial,
  }) as SolicitacaoDetalhe;

type Chamada = { url: string; metodo: string; corpo: unknown };
const fetchMock = vi.fn();
const chamadas = (): Chamada[] =>
  (fetchMock.mock.calls as [string, RequestInit | undefined][]).map(([url, init]) => ({
    url,
    metodo: init?.method ?? 'GET',
    corpo: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
  }));
const resposta = (status: number, corpo: unknown = {}) =>
  Promise.resolve(new Response(status === 204 ? null : JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

const salvarRascunho = () => screen.getByRole('button', { name: 'Salvar rascunho' });
const salvarEnviar = () => screen.getByRole('button', { name: 'Salvar e enviar para aprovação' });
const campo = (nome: string | RegExp) => screen.getByRole('textbox', { name: nome });

async function preencherNova() {
  await userEvent.type(campo(/^Título/), 'Notebooks do time');
  await userEvent.type(campo(/^Justificativa/), 'Renovar o parque de equipamentos');
  await userEvent.type(campo('Descrição'), 'Notebook');
  await userEvent.clear(campo('Quantidade'));
  await userEvent.type(campo('Quantidade'), '2');
  await userEvent.type(campo(/Valor unitário/), '6200,5');
}

describe('formulário: estrutura e cálculos', () => {
  it('nova: campos vazios, um item inicial e as duas formas de salvar', () => {
    render(<FormularioSolicitacao />);
    expect(screen.getByRole('heading', { level: 1, name: 'Nova solicitação' })).toBeInTheDocument();
    expect(campo(/^Título/)).toHaveValue('');
    expect(screen.getAllByRole('listitem', { name: '' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Item 1')).toBeInTheDocument();
    expect(salvarRascunho()).toBeInTheDocument();
    expect(salvarEnviar()).toBeInTheDocument();
  });

  it('editar: vem preenchida com o rascunho, valores em formato brasileiro e anexos listados', () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Editar solicitação #42' })).toBeInTheDocument();
    expect(campo(/^Título/)).toHaveValue('Notebooks do time');
    expect(campo('Descrição')).toHaveValue('Notebook');
    expect(campo(/Valor unitário/)).toHaveValue('6.200,00');
    expect(screen.getByRole('list', { name: 'Anexos da solicitação' })).toHaveTextContent('proposta.pdf');
  });

  it('contador de caracteres do título e da justificativa', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/^Título/), 'abcde');
    expect(campo(/^Título/)).toHaveAccessibleDescription(/5\/120/);
    await userEvent.type(campo(/^Justificativa/), 'x'.repeat(12));
    expect(campo(/^Justificativa/)).toHaveAccessibleDescription(/12\/1000/);
  });

  it('subtotal por item e total estimado atualizam na hora, em formato R$', async () => {
    render(<FormularioSolicitacao />);
    expect(screen.getByTestId('total-estimado')).toHaveTextContent(/R\$\s0,00/);
    await userEvent.clear(campo('Quantidade'));
    await userEvent.type(campo('Quantidade'), '3');
    await userEvent.type(campo(/Valor unitário/), '6.200,50');
    expect(screen.getByTestId('subtotal-0')).toHaveTextContent(/R\$\s18\.601,50/);
    expect(screen.getByTestId('total-estimado')).toHaveTextContent(/R\$\s18\.601,50/);
  });

  it('sem float: 3 × R$ 0,10 = R$ 0,30', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.clear(campo('Quantidade'));
    await userEvent.type(campo('Quantidade'), '3');
    await userEvent.type(campo(/Valor unitário/), '0,10');
    expect(screen.getByTestId('total-estimado')).toHaveTextContent(/R\$\s0,30$/);
  });

  it('o valor é normalizado ao sair do campo ("1234,5" → "1.234,50")', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/Valor unitário/), '1234,5');
    await userEvent.tab();
    expect(campo(/Valor unitário/)).toHaveValue('1.234,50');
  });

  it('adicionar item: o foco vai para a descrição do item novo; total soma os dois', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/Valor unitário/), '10,00');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }));
    const descricoes = screen.getAllByRole('textbox', { name: 'Descrição' });
    expect(descricoes).toHaveLength(2);
    expect(descricoes[1]).toHaveFocus();
    await userEvent.type(screen.getAllByRole('textbox', { name: /Valor unitário/ })[1]!, '5,50');
    expect(screen.getByTestId('total-estimado')).toHaveTextContent(/R\$\s15,50/);
  });

  it('remover item: some da lista, o total recalcula e o foco não se perde', async () => {
    render(<FormularioSolicitacao inicial={inicial({ itens: [
      { id: 'i1', descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200' },
      { id: 'i2', descricao: 'Mouse', quantidade: 10, valorUnitarioEstimado: '45.5' },
    ] })} />);
    expect(screen.getByTestId('total-estimado')).toHaveTextContent(/R\$\s12\.855,00/);
    await userEvent.click(screen.getByRole('button', { name: 'Remover item 1' }));
    expect(screen.queryByDisplayValue('Notebook')).not.toBeInTheDocument();
    expect(screen.getByTestId('total-estimado')).toHaveTextContent(/R\$\s455,00/);
    expect(campo('Descrição')).toHaveFocus(); // o item que sobrou
    await userEvent.click(screen.getByRole('button', { name: 'Remover item 1' }));
    expect(screen.getByText('Nenhum item adicionado.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adicionar item' })).toHaveFocus();
  });
});

describe('formulário: validação e acessibilidade', () => {
  it('ao salvar com erro: mensagens embaixo de cada campo (aria-describedby), foco no primeiro inválido e nenhuma chamada', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.click(salvarRascunho());
    const titulo = campo(/^Título/);
    expect(titulo).toHaveAttribute('aria-invalid', 'true');
    expect(titulo).toHaveAccessibleDescription(new RegExp(MENSAGENS.tituloObrigatorio));
    expect(campo(/^Justificativa/)).toHaveAccessibleDescription(new RegExp(MENSAGENS.justificativaObrigatoria));
    // a linha de item em branco é ignorada ao salvar rascunho: não gera erro
    expect(campo('Descrição')).not.toHaveAttribute('aria-invalid');
    expect(campo(/Valor unitário/)).not.toHaveAttribute('aria-invalid');
    expect(titulo).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('o foco vai para o primeiro inválido, mesmo quando está num item', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/^Título/), 'Notebooks do time');
    await userEvent.type(campo(/^Justificativa/), 'Renovar o parque de equipamentos');
    await userEvent.type(campo(/Valor unitário/), '10,00'); // linha parcial (sem descrição): não é "em branco"
    await userEvent.click(salvarRascunho());
    expect(campo('Descrição')).toHaveFocus();
  });

  it('quantidade inválida e valor zero mostram as mensagens do schema compartilhado', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.clear(campo('Quantidade'));
    await userEvent.type(campo('Quantidade'), '0');
    await userEvent.type(campo(/Valor unitário/), '0');
    await userEvent.click(salvarRascunho());
    expect(campo('Quantidade')).toHaveAccessibleDescription(MENSAGENS.quantidadeMinima);
    expect(campo(/Valor unitário/)).toHaveAccessibleDescription(MENSAGENS.valorMinimo);
  });

  it('o erro some quando o campo é corrigido', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.click(salvarRascunho());
    await userEvent.type(campo(/^Título/), 'Notebooks');
    expect(campo(/^Título/)).not.toHaveAttribute('aria-invalid');
  });

  it('enviar sem itens: erro na lista e foco em "Adicionar item"; salvar rascunho sem itens é permitido', async () => {
    fetchMock.mockReturnValue(resposta(201, { id: ID, atualizadoEm: VERSAO }));
    render(<FormularioSolicitacao inicial={inicial({ itens: [] })} />);
    await userEvent.click(salvarEnviar());
    expect(screen.getByText(MENSAGENS.semItens)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adicionar item' })).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockReturnValue(resposta(200, { id: ID, atualizadoEm: VERSAO }));
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalled());
  });
});

describe('ajustes: valor, linha em branco e texto de anexo', () => {
  it('valor zero e valor vazio mostram mensagens diferentes (e diferentes de formato inválido)', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/^Título/), 'Notebooks do time');
    await userEvent.type(campo(/^Justificativa/), 'Renovar o parque de equipamentos');
    await userEvent.type(campo('Descrição'), 'Notebook');
    await userEvent.click(salvarRascunho());
    expect(campo(/Valor unitário/)).toHaveAccessibleDescription('Informe o valor unitário.');
    await userEvent.type(campo(/Valor unitário/), '0,00');
    await userEvent.click(salvarRascunho());
    expect(campo(/Valor unitário/)).toHaveAccessibleDescription('O valor deve ser maior que zero.');
    await userEvent.clear(campo(/Valor unitário/));
    await userEvent.type(campo(/Valor unitário/), '1,999');
    await userEvent.click(salvarRascunho());
    expect(campo(/Valor unitário/)).toHaveAccessibleDescription(MENSAGENS.valorInvalido);
  });

  it('salvar rascunho com a linha inicial em branco funciona e NÃO envia a linha vazia', async () => {
    fetchMock.mockReturnValue(resposta(201, { id: ID, atualizadoEm: VERSAO }));
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/^Título/), 'Rascunho só com título');
    await userEvent.type(campo(/^Justificativa/), 'Ainda vou incluir os itens depois');
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/solicitacoes/${ID}?aviso=criada`));
    expect(chamadas()[0]!.corpo).toMatchObject({ itens: [] });
  });

  it('linhas em branco entre itens preenchidos são ignoradas ao salvar', async () => {
    fetchMock.mockReturnValue(resposta(201, { id: ID, atualizadoEm: VERSAO }));
    render(<FormularioSolicitacao />);
    await preencherNova();
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' })); // segunda linha, em branco
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((chamadas()[0]!.corpo as { itens: unknown[] }).itens).toHaveLength(1);
  });

  it('enviar para aprovação só com linhas em branco: continua exigindo um item válido', async () => {
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/^Título/), 'Notebooks do time');
    await userEvent.type(campo(/^Justificativa/), 'Renovar o parque de equipamentos');
    await userEvent.click(salvarEnviar());
    expect(screen.getByText(MENSAGENS.semItens)).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('erros da API apontam a linha certa mesmo com linha em branco antes', async () => {
    fetchMock.mockReturnValue(resposta(422, { mensagem: 'Dados inválidos', codigo: 'VALIDACAO', detalhes: [{ campo: 'itens.0.quantidade', mensagem: 'Recusada pela API' }] }));
    render(<FormularioSolicitacao />);
    await userEvent.type(campo(/^Título/), 'Notebooks do time');
    await userEvent.type(campo(/^Justificativa/), 'Renovar o parque de equipamentos');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }));
    const descricoes = screen.getAllByRole('textbox', { name: 'Descrição' }); // [0] em branco, [1] preenchida
    await userEvent.type(descricoes[1]!, 'Mouse');
    await userEvent.type(screen.getAllByRole('textbox', { name: /Valor unitário/ })[1]!, '10,00');
    await userEvent.click(salvarRascunho());
    expect(await screen.findByText('Recusada pela API')).toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: 'Quantidade' })[1]).toHaveAccessibleDescription('Recusada pela API');
  });

  it('a mensagem de tipo de anexo é a mesma no aviso do front e na resposta da API', async () => {
    fetchMock.mockReturnValue(resposta(422, { mensagem: MENSAGENS_ANEXO.tipoNaoPermitido, codigo: 'TIPO_ARQUIVO_NAO_PERMITIDO' }));
    render(<FormularioSolicitacao inicial={inicial()} />);
    const area = screen.getByTestId('area-anexos');
    fireEvent.drop(area, { dataTransfer: { files: [new File(['x'], 'virus.exe')] } });
    const antes = await screen.findByRole('list', { name: 'Arquivos não enviados' });
    const textoFront = antes.textContent;
    fireEvent.drop(area, { dataTransfer: { files: [new File(['x'], 'falso.pdf')] } });
    await waitFor(() => expect(screen.getByText(/falso\.pdf/)).toBeInTheDocument());
    expect(textoFront).toContain(MENSAGENS_ANEXO.tipoNaoPermitido);
    expect(screen.getByText(/falso\.pdf/).parentElement).toHaveTextContent(MENSAGENS_ANEXO.tipoNaoPermitido);
  });
});

describe('formulário: salvar', () => {
  it('nova → salvar rascunho: POST com valores em string decimal e volta ao detalhe com a mensagem', async () => {
    fetchMock.mockReturnValue(resposta(201, { id: ID, atualizadoEm: VERSAO }));
    render(<FormularioSolicitacao />);
    await preencherNova();
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/solicitacoes/${ID}?aviso=criada`));
    expect(chamadas()).toEqual([
      {
        url: '/api/solicitacoes',
        metodo: 'POST',
        corpo: { titulo: 'Notebooks do time', justificativa: 'Renovar o parque de equipamentos', itens: [{ descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200.50' }] },
      },
    ]);
  });

  it('editar → salvar: PUT numa única chamada com título, justificativa, itens e a versão lida', async () => {
    fetchMock.mockReturnValue(resposta(200, { id: ID, atualizadoEm: '2026-06-06T10:00:00.000Z' }));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.clear(campo(/^Título/));
    await userEvent.type(campo(/^Título/), 'Título novo');
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/solicitacoes/${ID}?aviso=salva`));
    const c = chamadas();
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ url: `/api/solicitacoes/${ID}`, metodo: 'PUT' });
    expect(c[0]!.corpo).toEqual({
      titulo: 'Título novo',
      justificativa: 'Renovar o parque de equipamentos',
      itens: [{ descricao: 'Notebook', quantidade: 2, valorUnitarioEstimado: '6200.00' }],
      atualizadoEm: VERSAO,
    });
  });

  it('salvar e enviar: pede confirmação; "Voltar" não chama nada', async () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.click(salvarEnviar());
    const dialogo = await screen.findByRole('alertdialog', { name: 'Enviar para aprovação?' });
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Voltar' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('salvar e enviar: confirma → salva (PUT) e depois envia (SUBMETER), na ordem; volta com a mensagem', async () => {
    fetchMock.mockImplementation((url: string) => (url.endsWith('/transicao') ? resposta(200, { id: ID }) : resposta(200, { id: ID, atualizadoEm: VERSAO })));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.click(salvarEnviar());
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, enviar' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/solicitacoes/${ID}?aviso=enviada`));
    const c = chamadas();
    expect(c.map((x) => `${x.metodo} ${x.url}`)).toEqual([`PUT /api/solicitacoes/${ID}`, `POST /api/solicitacoes/${ID}/transicao`]);
    expect(c[1]!.corpo).toEqual({ acao: 'SUBMETER' });
  });

  it('salvou mas o envio falhou: avisa que as alterações foram salvas e NÃO navega', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.endsWith('/transicao') ? resposta(422, { mensagem: 'A solicitação deve ter ao menos um item', codigo: 'SEM_ITENS' }) : resposta(200, { id: ID, atualizadoEm: VERSAO }),
    );
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.click(salvarEnviar());
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, enviar' }));
    expect(await screen.findByText(/As alterações foram salvas, mas não foi possível enviar/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('clique duplo em "Salvar rascunho": uma única chamada', async () => {
    let liberar!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (liberar = r)));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.dblClick(salvarRascunho());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Salvando…' })).toBeDisabled();
    expect(salvarEnviar()).toBeDisabled();
    await act(async () => liberar(new Response(JSON.stringify({ id: ID, atualizadoEm: VERSAO }), { status: 200 })));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  });

  it('os botões de salvar ficam numa barra fixa no rodapé do celular', () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    const barra = screen.getByRole('group', { name: 'Salvar solicitação' });
    expect(barra).toHaveClass('fixed', 'bottom-0', 'lg:static');
  });
});

describe('formulário: erros da API', () => {
  const editar = () => render(<FormularioSolicitacao inicial={inicial()} />);
  const alterarTitulo = async () => {
    await userEvent.clear(campo(/^Título/));
    await userEvent.type(campo(/^Título/), 'Outro título válido');
  };

  it('409 CONCORRENCIA: avisa, preserva o que foi digitado e oferece recarregar', async () => {
    fetchMock.mockReturnValue(resposta(409, { mensagem: 'alterada', codigo: 'CONCORRENCIA' }));
    editar();
    await alterarTitulo();
    await userEvent.click(salvarRascunho());
    const alerta = await screen.findByText(/alterada por outra pessoa ou em outra aba/);
    expect(alerta).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recarregar a versão atual' })).toBeInTheDocument();
    expect(campo(/^Título/)).toHaveValue('Outro título válido'); // nada se perde
    expect(push).not.toHaveBeenCalled();
    expect(salvarRascunho()).toBeEnabled(); // o botão volta a funcionar
  });

  it('409 ETAPA_INVALIDA (enviada em outra aba): oferece ver a solicitação', async () => {
    fetchMock.mockReturnValue(resposta(409, { mensagem: 'enviada', codigo: 'ETAPA_INVALIDA' }));
    editar();
    await alterarTitulo();
    await userEvent.click(salvarRascunho());
    expect(await screen.findByText(/não está mais em rascunho/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver a solicitação' })).toHaveAttribute('href', `/solicitacoes/${ID}`);
  });

  it('422 com detalhes: mostra cada erro no seu campo e leva o foco ao primeiro', async () => {
    fetchMock.mockReturnValue(resposta(422, {
      mensagem: 'Dados inválidos',
      codigo: 'VALIDACAO',
      detalhes: [{ campo: 'justificativa', mensagem: 'Justificativa recusada pela API' }, { campo: 'itens.0.quantidade', mensagem: 'Quantidade recusada pela API' }],
    }));
    editar();
    await alterarTitulo();
    await userEvent.click(salvarRascunho());
    expect(await screen.findByText('Justificativa recusada pela API')).toBeInTheDocument();
    expect(campo('Quantidade')).toHaveAccessibleDescription('Quantidade recusada pela API');
    expect(campo(/^Justificativa/)).toHaveFocus();
  });

  it('403 e falha de conexão: mensagem em aviso, sem navegar', async () => {
    fetchMock.mockReturnValueOnce(resposta(403, { mensagem: 'Apenas o solicitante dono pode editar a solicitação', codigo: 'ACESSO_NEGADO' }));
    editar();
    await alterarTitulo();
    await userEvent.click(salvarRascunho());
    expect(await screen.findByText('Apenas o solicitante dono pode editar a solicitação')).toBeInTheDocument();
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await userEvent.click(salvarRascunho());
    expect(await screen.findByText(/Sem conexão com o servidor/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('401: volta ao login com o aviso de sessão expirada', async () => {
    fetchMock.mockReturnValue(resposta(401, { mensagem: 'Sessão expirada', codigo: 'SESSAO_EXPIRADA' }));
    editar();
    await alterarTitulo();
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?aviso=sessao-expirada'));
  });
});

describe('formulário: alterações não salvas', () => {
  it('fechar a página com alterações: o navegador é avisado; sem alterações, não', async () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    const limpo = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(limpo);
    expect(limpo.defaultPrevented).toBe(false);
    await userEvent.type(campo(/^Título/), '!');
    const sujo = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(sujo);
    expect(sujo.defaultPrevented).toBe(true);
  });

  it('desfazer a alteração (voltar ao texto salvo) também tira o aviso', async () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.type(campo(/^Título/), '!');
    await userEvent.type(campo(/^Título/), '{Backspace}');
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it('clicar num link do menu com alterações: abre o diálogo e NÃO navega; "Continuar editando" fica', async () => {
    render(
      <>
        <Link href="/solicitacoes">Solicitações</Link>
        <FormularioSolicitacao inicial={inicial()} />
      </>,
    );
    await userEvent.type(campo(/^Título/), '!');
    await userEvent.click(screen.getByRole('link', { name: 'Solicitações' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Descartar as alterações?' });
    expect(push).not.toHaveBeenCalled();
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Continuar editando' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(campo(/^Título/)).toHaveValue('Notebooks do time!');
  });

  it('"Sair sem salvar" segue para o destino', async () => {
    render(
      <>
        <Link href="/solicitacoes?pagina=2">Solicitações</Link>
        <FormularioSolicitacao inicial={inicial()} />
      </>,
    );
    await userEvent.type(campo(/^Título/), '!');
    await userEvent.click(screen.getByRole('link', { name: 'Solicitações' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sair sem salvar' }));
    expect(push).toHaveBeenCalledWith('/solicitacoes?pagina=2');
  });

  it('sem alterações, o link navega normalmente (sem diálogo)', async () => {
    render(
      <>
        <Link href="/solicitacoes" onClick={(e) => e.preventDefault()}>Solicitações</Link>
        <FormularioSolicitacao inicial={inicial()} />
      </>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'Solicitações' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('depois de salvar não há aviso na navegação para o detalhe', async () => {
    fetchMock.mockReturnValue(resposta(200, { id: ID, atualizadoEm: VERSAO }));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.type(campo(/^Título/), '!');
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalled());
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });
});

describe('formulário: anexos', () => {
  const arquivo = (nome: string, tamanho = 100, tipo = 'application/pdf') => new File([new Uint8Array(tamanho)], nome, { type: tipo });
  const anexoApi = (nome: string, id = 'a9') => ({ id, nomeOriginal: nome, mimeType: 'application/pdf', tamanhoBytes: 100, criadoEm: VERSAO });
  const seletor = () => screen.getByLabelText('Selecionar arquivos para anexar') as HTMLInputElement;

  it('mostra o aviso de tipo e tamanho antes do envio', () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    expect(screen.getByText(/PDF, PNG, JPG ou XLSX, de até 5 MB cada/)).toBeInTheDocument();
  });

  it('lista com download (link para o BFF) e remoção', () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    expect(screen.getByRole('link', { name: 'Baixar proposta.pdf' })).toHaveAttribute('href', `/api/solicitacoes/${ID}/anexos/a1`);
    expect(screen.getByRole('button', { name: 'Remover proposta.pdf' })).toBeInTheDocument();
  });

  it('botão: escolher um arquivo envia na hora (multipart) e ele entra na lista', async () => {
    fetchMock.mockReturnValue(resposta(201, anexoApi('contrato.pdf')));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.upload(seletor(), arquivo('contrato.pdf'));
    expect(await screen.findByRole('link', { name: 'Baixar contrato.pdf' })).toBeInTheDocument();
    const c = chamadas();
    expect(c[0]).toMatchObject({ url: `/api/solicitacoes/${ID}/anexos`, metodo: 'POST' });
    expect((c[0]!.corpo as FormData).get('arquivo')).toBeInstanceOf(File);
  });

  it('arrastar e soltar funciona como o botão', async () => {
    fetchMock.mockReturnValue(resposta(201, anexoApi('arrastado.pdf')));
    render(<FormularioSolicitacao inicial={inicial()} />);
    const area = screen.getByTestId('area-anexos');
    fireEvent.dragOver(area);
    fireEvent.drop(area, { dataTransfer: { files: [arquivo('arrastado.pdf')] } });
    expect(await screen.findByRole('link', { name: 'Baixar arrastado.pdf' })).toBeInTheDocument();
  });

  it('tipo não permitido e arquivo grande: aviso antes do envio, sem chamar a API', async () => {
    render(<FormularioSolicitacao inicial={inicial()} />);
    const area = screen.getByTestId('area-anexos');
    fireEvent.drop(area, { dataTransfer: { files: [arquivo('virus.exe'), arquivo('enorme.pdf', 5 * 1024 * 1024 + 1)] } });
    const lista = await screen.findByRole('list', { name: 'Arquivos não enviados' });
    expect(within(lista).getByText(new RegExp(MENSAGENS_ANEXO.tipoNaoPermitido))).toBeInTheDocument();
    expect(within(lista).getByText(new RegExp(MENSAGENS_ANEXO.tamanhoExcedido))).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Dispensar aviso sobre virus.exe' }));
    expect(screen.queryByText(new RegExp(MENSAGENS_ANEXO.tipoNaoPermitido))).not.toBeInTheDocument();
  });

  it('a API recusa (validação real): a mensagem dela aparece no aviso do arquivo', async () => {
    fetchMock.mockReturnValue(resposta(422, { mensagem: 'Tipo de arquivo não permitido. Use PDF, PNG, JPG ou XLSX.', codigo: 'TIPO_ARQUIVO_NAO_PERMITIDO' }));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.upload(seletor(), arquivo('disfarcado.pdf'));
    const lista = await screen.findByRole('list', { name: 'Arquivos não enviados' });
    expect(within(lista).getByText(/Tipo de arquivo não permitido/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Baixar disfarcado.pdf' })).not.toBeInTheDocument();
  });

  it('limite de 10 anexos', async () => {
    const muitos = Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, nomeOriginal: `f${i}.pdf`, mimeType: 'application/pdf', tamanhoBytes: 1, criadoEm: VERSAO }));
    render(<FormularioSolicitacao inicial={inicial({ anexos: muitos })} />);
    await userEvent.upload(seletor(), arquivo('onze.pdf'));
    expect(await screen.findByText(new RegExp(MENSAGENS_ANEXO.limiteAtingido))).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('remover: confirma no diálogo, chama DELETE e tira da lista', async () => {
    fetchMock.mockReturnValue(resposta(204));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remover proposta.pdf' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Remover este anexo?' });
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Sim, remover' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Anexos da solicitação' })).not.toBeInTheDocument());
    expect(chamadas()[0]).toMatchObject({ url: `/api/solicitacoes/${ID}/anexos/a1`, metodo: 'DELETE' });
  });

  it('remover com falha (409): o anexo continua e aparece a mensagem', async () => {
    fetchMock.mockReturnValue(resposta(409, { mensagem: 'Só é possível remover anexos em RASCUNHO.', codigo: 'ETAPA_INVALIDA_PARA_ANEXO' }));
    render(<FormularioSolicitacao inicial={inicial()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remover proposta.pdf' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, remover' }));
    expect(await screen.findByText('Só é possível remover anexos em RASCUNHO.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Anexos da solicitação' })).toHaveTextContent('proposta.pdf');
  });

  it('nova: arquivos escolhidos ficam na fila e sobem DEPOIS de criar o rascunho', async () => {
    fetchMock.mockImplementation((url: string) => (url.endsWith('/anexos') ? resposta(201, anexoApi('fila.pdf')) : resposta(201, { id: ID, atualizadoEm: VERSAO })));
    render(<FormularioSolicitacao />);
    await preencherNova();
    await userEvent.upload(seletor(), arquivo('fila.pdf'));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/será enviado ao salvar/)).toBeInTheDocument();
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/solicitacoes/${ID}?aviso=criada`));
    expect(chamadas().map((c) => `${c.metodo} ${c.url}`)).toEqual(['POST /api/solicitacoes', `POST /api/solicitacoes/${ID}/anexos`]);
  });

  it('nova: se um arquivo da fila falha, o rascunho fica salvo, avisa e NÃO navega', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.endsWith('/anexos') ? resposta(422, { mensagem: 'Arquivo excede o tamanho máximo de 5 MB.', codigo: 'TAMANHO_MAXIMO_EXCEDIDO' }) : resposta(201, { id: ID, atualizadoEm: VERSAO }),
    );
    render(<FormularioSolicitacao />);
    await preencherNova();
    await userEvent.upload(seletor(), arquivo('fila.pdf'));
    await userEvent.click(salvarRascunho());
    expect(await screen.findByText(/O rascunho foi salvo, mas alguns arquivos não foram enviados/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    // segundo salvamento já é uma edição (PUT), não cria outro rascunho
    fetchMock.mockImplementation(() => resposta(200, { id: ID, atualizadoEm: VERSAO }));
    await userEvent.click(screen.getByRole('button', { name: 'Remover fila.pdf' }));
    await userEvent.click(salvarRascunho());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(chamadas().at(-1)).toMatchObject({ metodo: 'PUT', url: `/api/solicitacoes/${ID}` });
  });
});
