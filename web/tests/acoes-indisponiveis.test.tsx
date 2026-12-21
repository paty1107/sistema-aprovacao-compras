import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PainelAcoes } from '@/components/painel-acoes';
import type { AcaoIndisponivel, AcaoPermitida, AcaoTransicao } from '@/lib/api/tipos';
import type { Etapa } from '@/lib/etapas';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));

const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});

const ok = () => Promise.resolve(new Response(JSON.stringify({ id: 's', etapaAtual: 'CONCLUIDA', acoesPermitidas: [], historico: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

function renderizar(p: {
  permitidas?: AcaoPermitida[];
  indisponiveis?: AcaoIndisponivel[];
  destinos?: Partial<Record<AcaoTransicao, Etapa>>;
  avanco?: { versaoCotacoes: number; valorSelecionado: string | null; limiteDispensa: number };
}) {
  return render(
    <PainelAcoes solicitacaoId="sol-1" acoesPermitidas={p.permitidas ?? []} destinoDasAcoes={p.destinos ?? {}} acoesIndisponiveis={p.indisponiveis ?? []} avanco={p.avanco} />,
  );
}

describe('ações indisponíveis: botão desabilitado COM o motivo visível', () => {
  it('cotação sem selecionada: botão desabilitado, motivo escrito abaixo e ligado por aria-describedby', () => {
    renderizar({ permitidas: ['GERENCIAR_COTACOES'], indisponiveis: [{ acao: 'AVANCAR_COTACAO', motivo: 'Selecione uma cotação para continuar.' }] });
    const botao = screen.getByRole('button', { name: 'Encaminhar ao financeiro' });
    expect(botao).toBeDisabled();
    const motivo = screen.getByText('Selecione uma cotação para continuar.');
    expect(motivo).toBeVisible();
    expect(botao).toHaveAccessibleDescription('Selecione uma cotação para continuar.');
    expect(botao.getAttribute('aria-describedby')).toBe(motivo.id);
  });

  it('rascunho sem itens: "Enviar para aprovação" desabilitado com o motivo; Editar e Cancelar seguem ativos', () => {
    renderizar({ permitidas: ['EDITAR', 'CANCELAR'], indisponiveis: [{ acao: 'SUBMETER', motivo: 'Adicione ao menos um item para enviar.' }] });
    expect(screen.getByRole('button', { name: 'Enviar para aprovação' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enviar para aprovação' })).toHaveAccessibleDescription('Adicione ao menos um item para enviar.');
    expect(screen.getByRole('button', { name: 'Cancelar solicitação' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Editar' })).toBeInTheDocument();
  });

  it('clicar no botão desabilitado não chama a API', async () => {
    renderizar({ indisponiveis: [{ acao: 'AVANCAR_COTACAO', motivo: 'Selecione uma cotação para continuar.' }] });
    await userEvent.click(screen.getByRole('button', { name: 'Encaminhar ao financeiro' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('o front não inventa: sem indisponíveis na resposta, não há botão desabilitado nem motivo', () => {
    renderizar({ permitidas: ['CANCELAR'] });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByText(/Selecione|Adicione/)).not.toBeInTheDocument();
  });

  it('a ação indisponível ocupa o lugar na ordem de exibição (antes das destrutivas)', () => {
    renderizar({ permitidas: ['CANCELAR'], indisponiveis: [{ acao: 'SUBMETER', motivo: 'Adicione ao menos um item para enviar.' }] });
    expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Enviar para aprovação', 'Cancelar solicitação']);
  });
});

describe('avançar a cotação: confirmação com valor e limite', () => {
  const avanco = { versaoCotacoes: 7, valorSelecionado: '18150.00', limiteDispensa: 5000 };

  it('acima do limite: "Encaminhar ao financeiro"; a confirmação mostra valor, limite e o destino', async () => {
    fetchMock.mockImplementation(ok);
    renderizar({ permitidas: ['AVANCAR_COTACAO'], destinos: { AVANCAR_COTACAO: 'APROVACAO_FINANCEIRA' }, avanco });
    await userEvent.click(screen.getByRole('button', { name: 'Encaminhar ao financeiro' }));
    expect(fetchMock).not.toHaveBeenCalled(); // pede confirmação antes
    const dialogo = screen.getByRole('alertdialog');
    expect(within(dialogo).getByText(/18\.150,00/)).toBeInTheDocument();
    expect(within(dialogo).getByText(/5\.000,00/)).toBeInTheDocument();
    expect(within(dialogo).getByText(/encaminhada ao financeiro/)).toBeInTheDocument();
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Sim, encaminhar' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const corpo = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(corpo).toEqual({ acao: 'AVANCAR_COTACAO', versaoCotacoes: 7 }); // a versão que a pessoa viu na confirmação
  });

  it('dentro do limite: "Concluir (dispensa de aprovação financeira)" e o texto de conclusão', async () => {
    renderizar({ permitidas: ['AVANCAR_COTACAO'], destinos: { AVANCAR_COTACAO: 'CONCLUIDA' }, avanco: { ...avanco, valorSelecionado: '5000.00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Concluir (dispensa de aprovação financeira)' }));
    const dialogo = screen.getByRole('alertdialog');
    expect(within(dialogo).getAllByText(/5\.000,00/).length).toBeGreaterThanOrEqual(2); // valor igual ao limite
    expect(within(dialogo).getByText(/será concluída/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Sim, concluir' })).toBeInTheDocument();
  });

  it('Voltar fecha sem chamar a API', async () => {
    renderizar({ permitidas: ['AVANCAR_COTACAO'], destinos: { AVANCAR_COTACAO: 'APROVACAO_FINANCEIRA' }, avanco });
    await userEvent.click(screen.getByRole('button', { name: 'Encaminhar ao financeiro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('409 (cotações mudaram): avisa que a tela foi atualizada e não conclui', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ mensagem: 'x', codigo: 'CONCORRENCIA' }), { status: 409, headers: { 'Content-Type': 'application/json' } }));
    renderizar({ permitidas: ['AVANCAR_COTACAO'], destinos: { AVANCAR_COTACAO: 'APROVACAO_FINANCEIRA' }, avanco });
    await userEvent.click(screen.getByRole('button', { name: 'Encaminhar ao financeiro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sim, encaminhar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/alterada por outra pessoa/);
  });
});
