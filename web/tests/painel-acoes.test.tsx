import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TEMPO_AVISO_SUCESSO_MS } from '@/components/aviso-flutuante';
import { PainelAcoes } from '@/components/painel-acoes';
import type { AcaoPermitida, AcaoTransicao } from '@/lib/api/tipos';
import type { Etapa } from '@/lib/etapas';
import { configDaAcao } from '@/lib/acoes';

const push = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});

const resposta = (status: number, corpo: unknown = {}) =>
  Promise.resolve(Object.assign(new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })));

function renderizar(acoes: AcaoPermitida[], destinos: Partial<Record<AcaoTransicao, Etapa>> = {}) {
  return render(<PainelAcoes solicitacaoId="sol-1" acoesPermitidas={acoes} destinoDasAcoes={destinos} />);
}
const nomesDosBotoes = () => screen.queryAllByRole('button').map((b) => b.textContent?.trim());
const corpoEnviado = () => JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);

describe('botões vêm só de acoesPermitidas (decisão do back-end)', () => {
  it('lista vazia: nenhum botão nem barra de ações', () => {
    renderizar([]);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ações da solicitação' })).not.toBeInTheDocument();
  });

  it.each<[string, AcaoPermitida[], string[]]>([
    ['dono em rascunho', ['EDITAR', 'SUBMETER', 'CANCELAR'], ['Enviar para aprovação', 'Cancelar solicitação']],
    ['gestor na aprovação', ['APROVAR_GESTOR', 'DEVOLVER', 'REPROVAR_GESTOR'], ['Aprovar', 'Devolver para ajuste', 'Reprovar']],
    ['financeiro', ['APROVAR_FINANCEIRO', 'REPROVAR_FINANCEIRO'], ['Aprovar (financeiro)', 'Reprovar (financeiro)']],
    ['admin', ['CANCELAR'], ['Cancelar solicitação']],
  ])('%s', (_quem, acoes, esperados) => {
    renderizar(acoes);
    expect(nomesDosBotoes()).toEqual(esperados);
  });

  it('só mostra o que a lista traz: sem "Reprovar" na lista, não há botão Reprovar', () => {
    renderizar(['APROVAR_GESTOR']);
    expect(nomesDosBotoes()).toEqual(['Aprovar']);
  });

  it('"Editar" aparece como link para a 11d só quando a lista traz EDITAR', () => {
    const { unmount } = renderizar(['EDITAR', 'SUBMETER']);
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/solicitacoes/sol-1/editar');
    unmount();
    renderizar(['SUBMETER']);
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('Compras: o texto do botão depende do destino informado pela API (Concluir x Encaminhar)', () => {
    const { unmount } = renderizar(['AVANCAR_COTACAO'], { AVANCAR_COTACAO: 'APROVACAO_FINANCEIRA' });
    expect(nomesDosBotoes()).toEqual(['Encaminhar ao financeiro']);
    unmount();
    renderizar(['AVANCAR_COTACAO'], { AVANCAR_COTACAO: 'CONCLUIDA' });
    expect(nomesDosBotoes()).toEqual(['Concluir (dispensa de aprovação financeira)']);
    expect(configDaAcao('AVANCAR_COTACAO', 'CONCLUIDA').rotulo).toBe('Concluir (dispensa de aprovação financeira)');
  });

  it('a barra de ações é fixa no rodapé no celular e volta ao fluxo no desktop', () => {
    renderizar(['SUBMETER']);
    expect(screen.getByRole('group', { name: 'Ações da solicitação' })).toHaveClass('fixed', 'bottom-0', 'lg:static');
  });
});

describe('ação direta', () => {
  it('envia a ação, mostra o sucesso e atualiza a tela', async () => {
    fetchMock.mockReturnValue(resposta(200, { etapaAtual: 'APROVACAO_GESTOR' }));
    renderizar(['SUBMETER', 'CANCELAR']);
    await userEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação' }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/solicitacoes/sol-1/transicao');
    expect(init.method).toBe('POST');
    expect(corpoEnviado()).toEqual({ acao: 'SUBMETER' });
    expect(screen.getByRole('status')).toHaveTextContent('Solicitação enviada para aprovação do gestor.');
  });

  it('clique duplo: a segunda chamada é bloqueada e o botão fica desabilitado durante o envio', async () => {
    let concluir!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((res) => (concluir = res)));
    renderizar(['APROVAR_GESTOR', 'DEVOLVER', 'REPROVAR_GESTOR']);
    const botao = screen.getByRole('button', { name: 'Aprovar' });

    await act(async () => {
      botao.click();
      botao.click(); // dois cliques no mesmo instante, antes de qualquer re-render
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Devolver para ajuste' })).toBeDisabled(); // as demais também

    await act(async () => concluir(new Response('{}', { status: 200 })));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Aprovar' })).toBeEnabled());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('diálogo de texto obrigatório (Reprovar / Devolver)', () => {
  it('abre com o campo focado, é um diálogo modal e fecha com Esc', async () => {
    renderizar(['REPROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Reprovar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Reprovar solicitação' });
    expect(within(dialogo).getByLabelText('Motivo da reprovação')).toHaveFocus();

    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    expect(dialogo).toContainElement(document.activeElement as HTMLElement); // o foco fica preso no diálogo

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('campo vazio ou só com espaços: mostra o erro e NÃO envia', async () => {
    renderizar(['REPROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Reprovar' }));
    const dialogo = await screen.findByRole('dialog');
    await userEvent.type(within(dialogo).getByLabelText('Motivo da reprovação'), '   ');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reprovar' }));

    expect(within(dialogo).getByRole('alert')).toHaveTextContent(/obrigatório/i);
    expect(within(dialogo).getByLabelText('Motivo da reprovação')).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Reprovar envia o texto no campo "motivo"', async () => {
    fetchMock.mockReturnValue(resposta(200, { etapaAtual: 'REPROVADA' }));
    renderizar(['REPROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Reprovar' }));
    const dialogo = await screen.findByRole('dialog');
    await userEvent.type(within(dialogo).getByLabelText('Motivo da reprovação'), '  Fora do orçamento  ');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reprovar' }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(corpoEnviado()).toEqual({ acao: 'REPROVAR_GESTOR', motivo: 'Fora do orçamento' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('Solicitação reprovada.');
  });

  it('Devolver envia o texto no campo "comentario"', async () => {
    fetchMock.mockReturnValue(resposta(200, {}));
    renderizar(['DEVOLVER']);
    await userEvent.click(screen.getByRole('button', { name: 'Devolver para ajuste' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Devolver para ajuste' });
    await userEvent.type(within(dialogo).getByLabelText('O que precisa ser ajustado?'), 'Falta a nota fiscal');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Devolver' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(corpoEnviado()).toEqual({ acao: 'DEVOLVER', comentario: 'Falta a nota fiscal' });
  });

  it('durante o envio o botão do diálogo fica desabilitado e o envio não se repete', async () => {
    let concluir!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((res) => (concluir = res)));
    renderizar(['REPROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Reprovar' }));
    const dialogo = await screen.findByRole('dialog');
    await userEvent.type(within(dialogo).getByLabelText('Motivo da reprovação'), 'Sem verba');
    const enviar = within(dialogo).getByRole('button', { name: 'Reprovar' });
    await userEvent.dblClick(enviar);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(within(dialogo).getByRole('button', { name: 'Enviando…' })).toBeDisabled();
    await act(async () => concluir(new Response('{}', { status: 200 })));
  });

  it('422 da API: a mensagem aparece DENTRO do diálogo, que continua aberto com o texto digitado', async () => {
    fetchMock.mockReturnValue(resposta(422, { mensagem: 'Motivo obrigatório ao reprovar', codigo: 'MOTIVO_OBRIGATORIO' }));
    renderizar(['REPROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Reprovar' }));
    const dialogo = await screen.findByRole('dialog');
    await userEvent.type(within(dialogo).getByLabelText('Motivo da reprovação'), 'Texto');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reprovar' }));

    expect(await within(dialogo).findByText('Motivo obrigatório ao reprovar')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Motivo da reprovação')).toHaveValue('Texto');
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('Cancelar pede confirmação', () => {
  it('abrir a confirmação não envia nada; "Voltar" desiste', async () => {
    renderizar(['CANCELAR']);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar solicitação' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Cancelar esta solicitação?' });
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('confirmar envia CANCELAR e mostra o sucesso', async () => {
    fetchMock.mockReturnValue(resposta(200, {}));
    renderizar(['CANCELAR']);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar solicitação' }));
    const dialogo = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Sim, cancelar' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(corpoEnviado()).toEqual({ acao: 'CANCELAR' });
    expect(screen.getByRole('status')).toHaveTextContent('Solicitação cancelada.');
  });

  it('Esc fecha a confirmação sem cancelar', async () => {
    renderizar(['CANCELAR']);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar solicitação' }));
    await screen.findByRole('alertdialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('erros ao executar a ação', () => {
  it('409: avisa que outra pessoa alterou, recarrega os dados e reabilita os botões', async () => {
    fetchMock.mockReturnValue(resposta(409, { mensagem: 'Solicitação foi alterada simultaneamente', codigo: 'CONCORRENCIA' }));
    renderizar(['APROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('alterada por outra pessoa');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeEnabled();
  });

  it('409 com diálogo aberto: fecha o diálogo, avisa e recarrega', async () => {
    fetchMock.mockReturnValue(resposta(409, { mensagem: 'x' }));
    renderizar(['REPROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Reprovar' }));
    const dialogo = await screen.findByRole('dialog');
    await userEvent.type(within(dialogo).getByLabelText('Motivo da reprovação'), 'Motivo');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reprovar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('alterada por outra pessoa');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(refresh).toHaveBeenCalled();
  });

  it('403: avisa que não tem permissão e recarrega (as ações podem ter mudado)', async () => {
    fetchMock.mockReturnValue(resposta(403, { mensagem: 'Acesso não autorizado' }));
    renderizar(['APROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('não tem permissão');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('422 numa ação direta (ex.: sem itens): mostra a mensagem da API no aviso', async () => {
    fetchMock.mockReturnValue(resposta(422, { mensagem: 'A solicitação deve ter ao menos um item' }));
    renderizar(['SUBMETER']);
    await userEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A solicitação deve ter ao menos um item');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('sessão expirada (401 ou redirecionamento ao login): volta ao login', async () => {
    fetchMock.mockReturnValue(resposta(401, { mensagem: 'Sessão expirada' }));
    renderizar(['APROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?aviso=sessao-expirada'));
  });

  it('sem conexão: mensagem clara e botões liberados para tentar de novo', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderizar(['APROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sem conexão/i);
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeEnabled();
  });

  it('o aviso pode ser fechado', async () => {
    fetchMock.mockReturnValue(resposta(200, {}));
    renderizar(['APROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    await screen.findByText(configDaAcao('APROVAR_GESTOR').sucesso);
    await userEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
    expect(screen.queryByText(configDaAcao('APROVAR_GESTOR').sucesso)).not.toBeInTheDocument();
  });
});

describe('aviso flutuante (toast): não desloca o layout e é anunciado por leitor de tela', () => {
  it('sucesso: fica numa região aria-live=polite de posição FIXA, fora do fluxo da barra de botões', async () => {
    fetchMock.mockReturnValue(resposta(200, {}));
    renderizar(['APROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    const texto = await screen.findByText(configDaAcao('APROVAR_GESTOR').sucesso);
    const regiao = texto.closest('[aria-live]')!;
    expect(regiao).toHaveAttribute('aria-live', 'polite');
    expect(regiao).toHaveAttribute('role', 'status');
    expect(regiao.parentElement).toHaveClass('fixed');
    // não está dentro do grupo de botões (não empurra nada)
    expect(texto.closest('[role="group"]')).toBeNull();
  });

  it('erro: região assertiva (alert) e também fixa', async () => {
    fetchMock.mockReturnValue(resposta(409, { mensagem: 'x', codigo: 'TRANSICAO_INVALIDA' }));
    renderizar(['APROVAR_GESTOR']);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    const texto = await screen.findByText(/alterada por outra pessoa/i);
    expect(texto.closest('[aria-live]')).toHaveAttribute('aria-live', 'assertive');
    expect(texto.closest('.fixed')).not.toBeNull();
  });

  it('as regiões ao vivo já existem antes do aviso (é isso que faz o leitor de tela anunciar)', () => {
    renderizar(['APROVAR_GESTOR']);
    expect(document.querySelector('[role="status"][aria-live="polite"]')).toBeInTheDocument();
    expect(document.querySelector('[role="alert"][aria-live="assertive"]')).toBeInTheDocument();
  });

  it('o aviso de sucesso some sozinho', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fetchMock.mockReturnValue(resposta(200, {}));
      renderizar(['APROVAR_GESTOR']);
      await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
      await screen.findByText(configDaAcao('APROVAR_GESTOR').sucesso);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TEMPO_AVISO_SUCESSO_MS + 100);
      });
      expect(screen.queryByText(configDaAcao('APROVAR_GESTOR').sucesso)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('atualização depois da ação: usa a resposta da própria transição', () => {
  it('entrega o detalhe devolvido pela API a quem o pediu (não depende do router.refresh)', async () => {
    const novo = { id: 'sol-1', etapaAtual: 'COTACAO', acoesPermitidas: [], historico: [{ id: 'h9' }] };
    fetchMock.mockReturnValue(resposta(200, novo));
    const aoAtualizar = vi.fn();
    render(<PainelAcoes solicitacaoId="sol-1" acoesPermitidas={['APROVAR_GESTOR']} destinoDasAcoes={{}} aoAtualizar={aoAtualizar} />);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(aoAtualizar).toHaveBeenCalledWith(novo));
    expect(refresh).toHaveBeenCalled(); // reconciliação em segundo plano
  });

  it('resposta que não parece um detalhe é ignorada (a reconciliação do servidor cuida)', async () => {
    fetchMock.mockReturnValue(resposta(200, { etapaAtual: 'COTACAO' }));
    const aoAtualizar = vi.fn();
    render(<PainelAcoes solicitacaoId="sol-1" acoesPermitidas={['APROVAR_GESTOR']} destinoDasAcoes={{}} aoAtualizar={aoAtualizar} />);
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(aoAtualizar).not.toHaveBeenCalled();
  });
});
