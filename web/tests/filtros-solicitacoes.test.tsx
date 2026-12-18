import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATRASO_BUSCA_MS, contarFiltrosDoPainel, FiltrosSolicitacoes } from '@/components/filtros-solicitacoes';
import type { Perfil } from '@/lib/perfis';
import { ESTADO_PADRAO, type EstadoLista } from '@/lib/filtros-lista';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/solicitacoes',
}));

const DEPTOS = [
  { id: '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b', nome: 'Tecnologia' },
  { id: '4a3b9d2f-6e5b-4c7a-8b8f-2d3e4f5a6b7c', nome: 'Financeiro' },
];

function renderizar(estado: Partial<EstadoLista> = {}, perfil: Perfil = 'ADMIN') {
  return render(<FiltrosSolicitacoes perfil={perfil} estado={{ ...ESTADO_PADRAO, ...estado }} departamentos={DEPTOS} />);
}
const ultimaUrl = () => push.mock.calls.at(-1)?.[0] as string;
const queryDaUltimaUrl = () => new URLSearchParams(ultimaUrl().split('?')[1] ?? '');

beforeEach(() => {
  push.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('FiltrosSolicitacoes — refletem na URL', () => {
  it('todos os campos têm label', () => {
    renderizar();
    for (const nome of ['Buscar', 'Departamento', 'Criada de', 'até', 'Somente atrasadas']) expect(screen.getByLabelText(nome)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Cotação' })).toBeInTheDocument();
  });

  it('etapa (várias): cada marcação acrescenta à URL', async () => {
    const { rerender } = renderizar();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Cotação' }));
    expect(queryDaUltimaUrl().getAll('etapa')).toEqual(['COTACAO']);

    rerender(<FiltrosSolicitacoes perfil="ADMIN" estado={{ ...ESTADO_PADRAO, etapa: ['COTACAO'] }} departamentos={DEPTOS} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Concluída' }));
    expect(queryDaUltimaUrl().getAll('etapa')).toEqual(['COTACAO', 'CONCLUIDA']);
  });

  it('desmarcar uma etapa a remove da URL', async () => {
    renderizar({ etapa: ['COTACAO', 'CONCLUIDA'] });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Cotação' }));
    expect(queryDaUltimaUrl().getAll('etapa')).toEqual(['CONCLUIDA']);
  });

  it('departamento', async () => {
    renderizar();
    await userEvent.selectOptions(screen.getByLabelText('Departamento'), 'Financeiro');
    expect(queryDaUltimaUrl().get('departamento')).toBe(DEPTOS[1]!.id);
  });

  it('período', async () => {
    renderizar();
    await userEvent.type(screen.getByLabelText('Criada de'), '2026-02-01');
    expect(queryDaUltimaUrl().get('de')).toBe('2026-02-01');
  });

  it('só atrasadas', async () => {
    renderizar();
    await userEvent.click(screen.getByLabelText('Somente atrasadas'));
    expect(queryDaUltimaUrl().get('atrasadas')).toBe('1');
  });

  it('mudar um filtro volta para a página 1', async () => {
    renderizar({ pagina: 4 });
    await userEvent.click(screen.getByLabelText('Somente atrasadas'));
    expect(queryDaUltimaUrl().has('pagina')).toBe(false);
  });

  it('os outros filtros e a ordenação são preservados', async () => {
    renderizar({ busca: 'mesa', ordenarPor: 'numero', ordem: 'asc' });
    await userEvent.click(screen.getByLabelText('Somente atrasadas'));
    const q = queryDaUltimaUrl();
    expect(q.get('busca')).toBe('mesa');
    expect(q.get('ordenarPor')).toBe('numero');
    expect(q.get('ordem')).toBe('asc');
  });
});

describe('FiltrosSolicitacoes — busca com espera (debounce)', () => {
  it('não navega a cada tecla: só depois de ~300 ms sem digitar', () => {
    vi.useFakeTimers();
    renderizar();
    const campo = screen.getByLabelText('Buscar');

    for (const texto of ['m', 'me', 'mes', 'mesa']) {
      act(() => {
        campo.focus();
        // simula a digitação mudando o valor do campo controlado
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(campo, texto);
        campo.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() => void vi.advanceTimersByTime(ATRASO_BUSCA_MS - 100));
    }
    expect(push).not.toHaveBeenCalled();

    act(() => void vi.advanceTimersByTime(ATRASO_BUSCA_MS));
    expect(push).toHaveBeenCalledTimes(1);
    expect(queryDaUltimaUrl().get('busca')).toBe('mesa');
  });

  it('o atraso é de 300 ms', () => {
    expect(ATRASO_BUSCA_MS).toBe(300);
  });

  it('apagar o texto remove "busca" da URL', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderizar({ busca: 'mesa' });
    const campo = screen.getByLabelText('Buscar');
    await userEvent.clear(campo);
    await act(async () => void vi.advanceTimersByTime(ATRASO_BUSCA_MS + 50));
    expect(queryDaUltimaUrl().has('busca')).toBe(false);
  });

  it('o campo acompanha a URL quando ela muda por fora (botão voltar)', () => {
    const { rerender } = renderizar({ busca: 'mesa' });
    expect(screen.getByLabelText('Buscar')).toHaveValue('mesa');
    rerender(<FiltrosSolicitacoes perfil="ADMIN" estado={{ ...ESTADO_PADRAO, busca: undefined }} departamentos={DEPTOS} />);
    expect(screen.getByLabelText('Buscar')).toHaveValue('');
    expect(push).not.toHaveBeenCalled(); // não gera navegação em loop
  });
});

describe('FiltrosSolicitacoes — filtro de departamento por perfil', () => {
  it.each(['SOLICITANTE', 'GESTOR'] as const)('%s não vê o filtro de Departamento', (perfil) => {
    renderizar({}, perfil);
    expect(screen.queryByLabelText('Departamento')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Buscar')).toBeInTheDocument(); // os demais filtros continuam
  });

  it.each(['COMPRAS', 'FINANCEIRO', 'ADMIN'] as const)('%s vê o filtro de Departamento', (perfil) => {
    renderizar({}, perfil);
    expect(screen.getByLabelText('Departamento')).toBeInTheDocument();
  });
});

describe('FiltrosSolicitacoes — Limpar filtros', () => {
  it('fica desabilitado sem filtros', () => {
    renderizar();
    expect(screen.getByRole('button', { name: 'Limpar filtros' })).toBeDisabled();
  });

  it('também desliga o atalho "aguardando minha ação"', async () => {
    renderizar({ acao: true });
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(queryDaUltimaUrl().has('acao')).toBe(false);
  });

  it('remove todos os filtros da URL, mas mantém a ordenação', async () => {
    renderizar({ etapa: ['COTACAO'], atrasadas: true, busca: 'mesa', departamentoId: DEPTOS[0]!.id, ordenarPor: 'numero', ordem: 'asc' });
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    const q = queryDaUltimaUrl();
    expect([...q.keys()].sort()).toEqual(['ordem', 'ordenarPor']);
    expect(screen.getByLabelText('Buscar')).toHaveValue('');
  });
});

describe('FiltrosSolicitacoes — painel recolhível no celular', () => {
  const botao = () => screen.getByRole('button', { name: /^Filtros/ });
  const paineis = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-painel-filtros]')];

  it('começa fechado: aria-expanded="false" e o painel fica oculto em telas pequenas', () => {
    const { container } = renderizar();
    expect(botao()).toHaveAttribute('aria-expanded', 'false');
    expect(botao()).toHaveAccessibleName('Filtros'); // nenhum filtro ativo: sem número
    for (const painel of paineis(container)) expect(painel).toHaveClass('hidden');
  });

  it('a busca continua visível (fora do painel recolhível)', () => {
    const { container } = renderizar();
    const busca = screen.getByLabelText('Buscar');
    expect(busca.closest('[data-painel-filtros]')).toBeNull();
    expect(busca.closest('.hidden')).toBeNull();
    expect(paineis(container).some((p) => p.contains(busca))).toBe(false);
  });

  it('mostra quantos filtros estão ativos: "Filtros (2)"', () => {
    renderizar({ etapa: ['COTACAO', 'CONCLUIDA'], atrasadas: true });
    expect(botao()).toHaveAccessibleName('Filtros (2)');
  });

  it('abrir muda aria-expanded, mostra o painel e leva o foco ao primeiro controle', async () => {
    const { container } = renderizar();
    await userEvent.click(botao());
    expect(botao()).toHaveAttribute('aria-expanded', 'true');
    for (const painel of paineis(container)) expect(painel).not.toHaveClass('hidden');
    expect(screen.getByLabelText('Departamento')).toHaveFocus(); // primeiro controle do painel
  });

  it('sem filtro de departamento (ex.: gestor) o foco vai para o seletor de etapa', async () => {
    renderizar({}, 'GESTOR');
    await userEvent.click(botao());
    expect(document.activeElement?.tagName).toBe('SUMMARY');
  });

  it('o botão aponta (aria-controls) para os dois blocos do painel', () => {
    const { container } = renderizar();
    const ids = botao().getAttribute('aria-controls')!.split(' ');
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(container.querySelector(`#${CSS.escape(id)}`)).toHaveAttribute('data-painel-filtros');
  });

  it('clicar de novo fecha', async () => {
    const { container } = renderizar();
    await userEvent.click(botao());
    await userEvent.click(botao());
    expect(botao()).toHaveAttribute('aria-expanded', 'false');
    for (const painel of paineis(container)) expect(painel).toHaveClass('hidden');
  });

  it('Esc dentro do painel fecha e devolve o foco ao botão', async () => {
    renderizar();
    await userEvent.click(botao());
    await userEvent.keyboard('{Escape}');
    expect(botao()).toHaveAttribute('aria-expanded', 'false');
    expect(botao()).toHaveFocus();
  });

  it('no desktop nada muda: o botão some (md:hidden) e o painel é sempre exibido (md:contents / md:flex)', () => {
    const { container } = renderizar();
    expect(botao().closest('div')).toHaveClass('md:hidden');
    const [a, b] = paineis(container);
    expect(a).toHaveClass('md:contents');
    expect(b).toHaveClass('md:flex');
  });

  it('"Criada de" e "até" ficam lado a lado (duas colunas) quando couber', () => {
    renderizar();
    const grupo = screen.getByLabelText('Criada de').closest('.grid');
    expect(grupo).toHaveClass('grid-cols-2');
    expect(grupo).toContainElement(screen.getByLabelText('até'));
  });

  it('contarFiltrosDoPainel: etapas contam 1, período conta 1, departamento só se o filtro existe, busca e atalho não contam', () => {
    const base = { ...ESTADO_PADRAO };
    expect(contarFiltrosDoPainel(base, true)).toBe(0);
    expect(contarFiltrosDoPainel({ ...base, etapa: ['COTACAO', 'CONCLUIDA'] }, true)).toBe(1);
    expect(contarFiltrosDoPainel({ ...base, de: '2026-01-01', ate: '2026-02-01' }, true)).toBe(1);
    expect(contarFiltrosDoPainel({ ...base, departamentoId: DEPTOS[0]!.id }, true)).toBe(1);
    expect(contarFiltrosDoPainel({ ...base, departamentoId: DEPTOS[0]!.id }, false)).toBe(0);
    expect(contarFiltrosDoPainel({ ...base, busca: 'mesa', acao: true }, true)).toBe(0);
    expect(contarFiltrosDoPainel({ ...base, etapa: ['COTACAO'], de: '2026-01-01', atrasadas: true, departamentoId: DEPTOS[0]!.id }, true)).toBe(4);
  });
});
