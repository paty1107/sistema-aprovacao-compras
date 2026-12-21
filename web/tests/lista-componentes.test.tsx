import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AtalhoAguardando } from '@/components/atalho-aguardando';
import { AcoesLista } from '@/components/acoes-lista';
import { BadgeEtapa } from '@/components/badge-etapa';
import { CardsSolicitacoes } from '@/components/cards-solicitacoes';
import { ErroLista, ListaVazia } from '@/components/estados-lista';
import { janelaDePaginas, Paginacao } from '@/components/paginacao';
import { PrazoSolicitacao } from '@/components/prazo-solicitacao';
import { TabelaSolicitacoes } from '@/components/tabela-solicitacoes';
import type { SolicitacaoListagem } from '@/lib/api/tipos';
import { ETAPAS, ROTULO_ETAPA } from '@/lib/etapas';
import { ESTADO_PADRAO } from '@/lib/filtros-lista';
import { PERFIS, rotaPermitida } from '@/lib/perfis';

const push = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => '/solicitacoes',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const AGORA = new Date('2026-06-10T12:00:00Z');

function linha(parcial: Partial<SolicitacaoListagem> = {}): SolicitacaoListagem {
  return {
    id: 'id-1',
    numero: 42,
    titulo: 'Notebooks para o time',
    etapaAtual: 'COTACAO',
    criadoEm: '2026-06-01T15:00:00Z',
    prazoEtapaAtual: '2026-06-20T15:00:00Z',
    solicitante: { id: 's1', nome: 'Alice Souza' },
    departamento: { id: 'd1', nome: 'Tecnologia' },
    valorEstimado: 1000,
    valorCotado: null,
    devolvida: false,
    _count: { itens: 2, cotacoes: 0 },
    ...parcial,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BadgeEtapa', () => {
  it.each(ETAPAS)('etapa %s mostra o texto (não só cor)', (etapa) => {
    render(<BadgeEtapa etapa={etapa} />);
    expect(screen.getByText(ROTULO_ETAPA[etapa])).toBeInTheDocument();
  });
});

describe('BadgeEtapa — Cancelada se distingue do Rascunho', () => {
  it('todas as etapas têm estilos diferentes entre si', () => {
    const estilos = ETAPAS.map((etapa) => {
      const { container, unmount } = render(<BadgeEtapa etapa={etapa} />);
      const classes = container.firstElementChild!.className.split(/\s+/).filter((c) => /^(bg|text|border)-/.test(c)).sort().join(' ');
      unmount();
      return classes;
    });
    expect(new Set(estilos).size).toBe(ETAPAS.length);
  });

  it('Cancelada é sólida e escura; Rascunho é claro — e ambos mantêm o texto', () => {
    const { container: c1 } = render(<BadgeEtapa etapa="CANCELADA" />);
    const { container: c2 } = render(<BadgeEtapa etapa="RASCUNHO" />);
    expect(c1.firstElementChild!.className).toMatch(/bg-zinc-800/);
    expect(c2.firstElementChild!.className).toMatch(/bg-slate-100/);
    expect(screen.getByText('Cancelada')).toBeInTheDocument();
    expect(screen.getByText('Rascunho')).toBeInTheDocument();
  });
});

describe('AtalhoAguardando', () => {
  it('mostra a quantidade e liga o atalho (descartando a etapa escolhida à mão)', () => {
    render(<AtalhoAguardando estado={{ ...ESTADO_PADRAO, etapa: ['CONCLUIDA'], pagina: 3 }} quantidade={7} />);
    const link = screen.getByRole('link', { name: /Aguardando minha ação.*7/ });
    expect(link).not.toHaveAttribute('aria-current');
    const q = new URLSearchParams(link.getAttribute('href')!.split('?')[1]);
    expect(q.get('acao')).toBe('1');
    expect(q.has('etapa')).toBe(false);
    expect(q.has('pagina')).toBe(false);
  });

  it('ativo: marca aria-current e o clique desliga, mantendo os outros filtros', () => {
    render(<AtalhoAguardando estado={{ ...ESTADO_PADRAO, acao: true, busca: 'mesa' }} quantidade={0} />);
    const link = screen.getByRole('link', { name: /Aguardando minha ação.*0/ });
    expect(link).toHaveAttribute('aria-current', 'true');
    expect(link.getAttribute('href')).toBe('/solicitacoes?busca=mesa');
  });

  it('sem contagem (falha ao consultar) o atalho continua utilizável, sem número', () => {
    render(<AtalhoAguardando estado={ESTADO_PADRAO} quantidade={null} />);
    expect(screen.getByRole('link', { name: 'Aguardando minha ação' })).toBeInTheDocument();
  });
});

describe('PrazoSolicitacao — indicador de atrasada', () => {
  it('prazo vencido em etapa em andamento mostra "Atrasada"', () => {
    render(<PrazoSolicitacao etapa="COTACAO" prazo="2026-06-01T12:00:00Z" agora={AGORA} />);
    expect(screen.getByText('Atrasada')).toBeInTheDocument();
  });

  it('prazo no futuro não mostra "Atrasada"', () => {
    render(<PrazoSolicitacao etapa="COTACAO" prazo="2026-06-20T12:00:00Z" agora={AGORA} />);
    expect(screen.queryByText('Atrasada')).not.toBeInTheDocument();
  });

  it('etapa final nunca é atrasada, mesmo com prazo vencido', () => {
    render(<PrazoSolicitacao etapa="CONCLUIDA" prazo="2026-01-01T12:00:00Z" agora={AGORA} />);
    expect(screen.queryByText('Atrasada')).not.toBeInTheDocument();
  });

  it('sem prazo mostra um traço acessível', () => {
    render(<PrazoSolicitacao etapa="RASCUNHO" prazo={null} agora={AGORA} />);
    expect(screen.getByLabelText('Sem prazo')).toBeInTheDocument();
  });
});

describe('TabelaSolicitacoes', () => {
  const estado = { ...ESTADO_PADRAO, ordenarPor: 'numero' as const, ordem: 'asc' as const };

  it('tem caption e cabeçalhos de coluna; cada linha leva ao detalhe', () => {
    render(<TabelaSolicitacoes linhas={[linha()]} estado={estado} total={1} agora={AGORA} />);
    const tabela = screen.getByRole('table');
    expect(within(tabela).getByText(/1 resultado/)).toBeInTheDocument(); // caption
    for (const nome of ['Título', 'Solicitante', 'Departamento', 'Etapa']) expect(screen.getByRole('columnheader', { name: nome })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notebooks para o time' })).toHaveAttribute('href', '/solicitacoes/id-1');
  });

  it('aria-sort: a coluna ordenada informa a direção e as demais "none"', () => {
    render(<TabelaSolicitacoes linhas={[linha()]} estado={estado} total={1} agora={AGORA} />);
    expect(screen.getByRole('columnheader', { name: /Nº/ })).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByRole('columnheader', { name: /Prazo/ })).toHaveAttribute('aria-sort', 'none');
    expect(screen.getByRole('columnheader', { name: /Criada em/ })).toHaveAttribute('aria-sort', 'none');
  });

  it('aria-sort muda para descendente', () => {
    render(<TabelaSolicitacoes linhas={[linha()]} estado={{ ...estado, ordem: 'desc' }} total={1} agora={AGORA} />);
    expect(screen.getByRole('columnheader', { name: /Nº/ })).toHaveAttribute('aria-sort', 'descending');
  });

  it('clicar no cabeçalho alterna a ordem na URL e volta à página 1', () => {
    render(<TabelaSolicitacoes linhas={[linha()]} estado={{ ...estado, pagina: 3 }} total={1} agora={AGORA} />);
    const href = within(screen.getByRole('columnheader', { name: /Nº/ })).getByRole('link').getAttribute('href')!;
    const q = new URLSearchParams(href.split('?')[1]);
    expect(q.get('ordenarPor')).toBe('numero');
    expect(q.get('ordem')).toBe('desc');
    expect(q.has('pagina')).toBe(false);
  });

  it('só os campos permitidos pela API são ordenáveis (Título, Solicitante, Departamento e Etapa não)', () => {
    render(<TabelaSolicitacoes linhas={[linha()]} estado={estado} total={1} agora={AGORA} />);
    for (const nome of ['Título', 'Solicitante', 'Departamento', 'Etapa']) {
      expect(screen.getByRole('columnheader', { name: nome })).not.toHaveAttribute('aria-sort');
    }
  });

  it('clicar na linha navega para o detalhe', async () => {
    render(<TabelaSolicitacoes linhas={[linha()]} estado={estado} total={1} agora={AGORA} />);
    await userEvent.click(screen.getByText('Alice Souza'));
    expect(push).toHaveBeenCalledWith('/solicitacoes/id-1');
  });

  it('mostra "Atrasada" na linha vencida e o valor cotado quando existe', () => {
    render(<TabelaSolicitacoes linhas={[linha({ prazoEtapaAtual: '2026-06-01T12:00:00Z', valorCotado: 850.5 })]} estado={estado} total={1} agora={AGORA} />);
    expect(screen.getByText('Atrasada')).toBeInTheDocument();
    expect(screen.getByText(/850,50/)).toBeInTheDocument();
    expect(screen.getByText('cotado')).toBeInTheDocument();
  });

  it('sem cotação mostra o valor estimado', () => {
    render(<TabelaSolicitacoes linhas={[linha()]} estado={estado} total={1} agora={AGORA} />);
    expect(screen.getByText(/1\.000,00/)).toBeInTheDocument();
    expect(screen.getByText('estimado')).toBeInTheDocument();
  });
});

describe('rótulo "Devolvida" na lista e nos cards', () => {
  const estado = { ...ESTADO_PADRAO };

  it('tabela: aparece junto do badge só na solicitação devolvida', () => {
    render(<TabelaSolicitacoes linhas={[linha({ id: 'a', titulo: 'Com ajuste', devolvida: true, etapaAtual: 'RASCUNHO' }), linha({ id: 'b', numero: 43, titulo: 'Sem ajuste', etapaAtual: 'RASCUNHO' })]} estado={estado} total={2} agora={AGORA} />);
    expect(screen.getAllByText('Devolvida')).toHaveLength(1);
    const linhaDoRotulo = screen.getByText('Devolvida').closest('tr')!;
    expect(within(linhaDoRotulo).getByText('Com ajuste')).toBeInTheDocument();
    expect(within(linhaDoRotulo).getByText('Rascunho')).toBeInTheDocument();
  });

  it('cards: o rótulo e o badge de etapa ficam no mesmo cartão', () => {
    render(<CardsSolicitacoes linhas={[linha({ devolvida: true, etapaAtual: 'RASCUNHO' })]} agora={AGORA} />);
    const cartao = screen.getByRole('link');
    expect(within(cartao).getByText('Devolvida')).toBeInTheDocument();
    expect(within(cartao).getByText('Rascunho')).toBeInTheDocument();
  });

  it('o rótulo tem texto (não depende só da cor) e não aparece quando não é devolvida', () => {
    render(<CardsSolicitacoes linhas={[linha({ devolvida: false, etapaAtual: 'RASCUNHO' })]} agora={AGORA} />);
    expect(screen.queryByText('Devolvida')).not.toBeInTheDocument();
  });
});

describe('CardsSolicitacoes (celular)', () => {
  it('cada solicitação vira um cartão-link com os mesmos dados', () => {
    render(<CardsSolicitacoes linhas={[linha({ prazoEtapaAtual: '2026-06-01T12:00:00Z' })]} agora={AGORA} />);
    const cartao = screen.getByRole('link', { name: /Notebooks para o time/ });
    expect(cartao).toHaveAttribute('href', '/solicitacoes/id-1');
    expect(within(cartao).getByText('Cotação')).toBeInTheDocument();
    expect(within(cartao).getByText('Atrasada')).toBeInTheDocument();
    expect(within(cartao).getByText('Tecnologia')).toBeInTheDocument();
  });
});

describe('Paginacao', () => {
  const meta = { page: 2, pageSize: 10, total: 45, totalPages: 5 };

  it('mostra o total de resultados e o intervalo', () => {
    render(<Paginacao estado={{ ...ESTADO_PADRAO, pagina: 2, itens: 10 }} meta={meta} />);
    expect(screen.getByText(/11–20/)).toBeInTheDocument();
    expect(screen.getByText(/45/)).toBeInTheDocument();
  });

  it('marca a página atual com aria-current e liga as demais pela URL', () => {
    render(<Paginacao estado={{ ...ESTADO_PADRAO, busca: 'mesa', pagina: 2, itens: 10 }} meta={meta} />);
    expect(screen.getByRole('link', { name: 'Página 2' })).toHaveAttribute('aria-current', 'page');
    const href = screen.getByRole('link', { name: 'Página 4' }).getAttribute('href')!;
    const q = new URLSearchParams(href.split('?')[1]);
    expect(q.get('pagina')).toBe('4');
    expect(q.get('busca')).toBe('mesa'); // os filtros acompanham a navegação
    expect(q.get('itens')).toBe('10');
  });

  it('na primeira página "Anterior" fica desabilitado; na última, "Próxima"', () => {
    const { unmount } = render(<Paginacao estado={ESTADO_PADRAO} meta={{ ...meta, page: 1 }} />);
    expect(screen.queryByRole('link', { name: /Anterior/ })).not.toBeInTheDocument();
    unmount();
    render(<Paginacao estado={{ ...ESTADO_PADRAO, pagina: 5 }} meta={{ ...meta, page: 5 }} />);
    expect(screen.queryByRole('link', { name: /Próxima/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Anterior/ })).toBeInTheDocument();
  });

  it('escolher itens por página atualiza a URL e volta à página 1', async () => {
    render(<Paginacao estado={{ ...ESTADO_PADRAO, pagina: 3 }} meta={{ ...meta, page: 3 }} />);
    await userEvent.selectOptions(screen.getByLabelText('Itens por página'), '50');
    expect(push).toHaveBeenCalledWith('/solicitacoes?itens=50');
  });

  it('janelaDePaginas resume páginas distantes com lacunas', () => {
    expect(janelaDePaginas(1, 3)).toEqual([1, 2, 3]);
    expect(janelaDePaginas(10, 20)).toEqual([1, 'lacuna', 8, 9, 10, 11, 12, 'lacuna', 20]);
  });
});

describe('estados da lista', () => {
  it('vazia com filtros sugere limpá-los', () => {
    render(<ListaVazia filtrosAtivos />);
    expect(screen.getByText('Nenhuma solicitação encontrada')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Limpar filtros' })).toHaveAttribute('href', '/solicitacoes');
  });

  it('vazia sem filtros não oferece "Limpar filtros"', () => {
    render(<ListaVazia filtrosAtivos={false} />);
    expect(screen.getByText('Nenhuma solicitação encontrada')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('erro avisa (role=alert) e "Tentar novamente" recarrega os dados', async () => {
    render(<ErroLista mensagem="O servidor não respondeu." />);
    expect(screen.getByRole('alert')).toHaveTextContent('O servidor não respondeu.');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('AcoesLista — "Nova solicitação" só para SOLICITANTE', () => {
  it.each(PERFIS)('perfil %s', (perfil) => {
    render(<AcoesLista perfil={perfil} queryFiltros="" />);
    const link = screen.queryByRole('link', { name: 'Nova solicitação' });
    if (perfil === 'SOLICITANTE') expect(link).toHaveAttribute('href', '/solicitacoes/nova');
    else expect(link).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar Excel' })).toBeInTheDocument();
  });

  it('a rota /solicitacoes/nova passa pelo proxy para todos; é a própria página que responde 404 aos demais perfis', () => {
    for (const perfil of PERFIS) expect(rotaPermitida('/solicitacoes/nova', perfil)).toBe(true);
    for (const perfil of PERFIS) expect(rotaPermitida('/solicitacoes', perfil)).toBe(true);
  });
});
