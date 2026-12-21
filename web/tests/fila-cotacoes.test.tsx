import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import type { PaginaSolicitacoes, SolicitacaoListagem } from '@/lib/api/tipos';

const redirecionar = vi.fn((destino: string) => {
  throw new Error(`NEXT_REDIRECT:${destino}`);
});
vi.mock('next/navigation', () => ({ redirect: (d: string) => redirecionar(d), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock('@/lib/api/servidor', () => ({ clienteDoServidor: vi.fn(), DESTINO_SESSAO_EXPIRADA: '/login?aviso=sessao-expirada' }));

import { CotacoesPendentes, ESTADO_FILA_COTACOES } from '@/components/cotacoes-pendentes';

const AGORA = new Date('2026-06-10T12:00:00Z');
const linha = (n: number, parcial: Partial<SolicitacaoListagem> = {}): SolicitacaoListagem => ({
  id: `id-${n}`, numero: n, titulo: `Compra ${n}`, etapaAtual: 'COTACAO', criadoEm: '2026-06-01T15:00:00Z', prazoEtapaAtual: '2026-06-20T15:00:00Z',
  solicitante: { id: 's', nome: 'Alice' }, departamento: { id: 'd', nome: 'Tecnologia' }, devolvida: false,
  valorEstimado: 19055, valorCotado: null, _count: { itens: 2, cotacoes: 0 }, ...parcial,
});
const pagina = (data: SolicitacaoListagem[], total = data.length, page = 1): PaginaSolicitacoes => ({
  data, meta: { page, pageSize: 20, total, totalPages: Math.max(1, Math.ceil(total / 20)) },
});

beforeEach(() => vi.clearAllMocks());

describe('/cotacoes: fila de COMPRAS', () => {
  it('consulta só a etapa COTAÇÃO, ordenada por prazo (mais urgente primeiro)', async () => {
    const carregar = vi.fn().mockResolvedValue(pagina([linha(1)]));
    render(await CotacoesPendentes({ pagina: 1, carregar, agora: AGORA }));
    expect(carregar).toHaveBeenCalledWith(expect.objectContaining({ etapa: ['COTACAO'], ordenarPor: 'prazoEtapaAtual', ordem: 'asc', pagina: 1 }));
    expect(ESTADO_FILA_COTACOES(3).pagina).toBe(3);
  });

  it('colunas: número, título, departamento, valor estimado, nº de cotações, se há vencedora e prazo', async () => {
    const dados = [
      linha(7, { titulo: 'Notebooks', _count: { itens: 2, cotacoes: 3 }, valorCotado: 18150 }),
      linha(8, { titulo: 'Cadeiras', _count: { itens: 1, cotacoes: 0 }, valorEstimado: 1000 }),
    ];
    render(await CotacoesPendentes({ pagina: 1, carregar: vi.fn().mockResolvedValue(pagina(dados)), agora: AGORA }));
    const tabela = screen.getByRole('table');
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Nº', 'Título', 'Departamento', 'Valor estimado', 'Cotações', 'Vencedora', 'Prazo']);
    const [, l1, l2] = within(tabela).getAllByRole('row');
    expect(within(l1!).getByText('7')).toBeInTheDocument();
    expect(within(l1!).getByText('Selecionada')).toBeInTheDocument();
    expect(within(l1!).getByText('3')).toBeInTheDocument();
    expect(within(l1!).getByText(/19\.055,00/)).toBeInTheDocument();
    expect(within(l2!).getByText('Pendente')).toBeInTheDocument();
    expect(within(l2!).getByRole('link', { name: /Cadeiras/ })).toHaveAttribute('href', '/solicitacoes/id-8');
  });

  it('mostra o selo "Atrasada" quando o prazo venceu e mantém a ordem recebida da API', async () => {
    const dados = [linha(1, { prazoEtapaAtual: '2026-06-05T15:00:00Z' }), linha(2, { prazoEtapaAtual: '2026-06-20T15:00:00Z' })];
    render(await CotacoesPendentes({ pagina: 1, carregar: vi.fn().mockResolvedValue(pagina(dados)), agora: AGORA }));
    const linhas = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(within(linhas[0]!).getByText('Atrasada')).toBeInTheDocument();
    expect(within(linhas[1]!).queryByText('Atrasada')).not.toBeInTheDocument();
    expect(linhas.map((l) => within(l).getAllByRole('cell')[0]!.textContent)).toEqual(['1', '2']);
  });

  it('no celular há cartões (lista) com os mesmos dados e link para o detalhe', async () => {
    render(await CotacoesPendentes({ pagina: 1, carregar: vi.fn().mockResolvedValue(pagina([linha(7, { _count: { itens: 1, cotacoes: 1 } })])), agora: AGORA }));
    const cartoes = screen.getByRole('list', { name: 'Solicitações em cotação' });
    const item = within(cartoes).getByRole('link');
    expect(item).toHaveAttribute('href', '/solicitacoes/id-7');
    expect(within(item).getByText('1 cotação')).toBeInTheDocument();
    expect(within(item).getByText('Tecnologia')).toBeInTheDocument();
  });

  it('vazio: mensagem orientadora', async () => {
    render(await CotacoesPendentes({ pagina: 1, carregar: vi.fn().mockResolvedValue(pagina([])), agora: AGORA }));
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma solicitação aguardando cotação.');
  });

  it('paginação: links anterior/próxima para /cotacoes', async () => {
    render(await CotacoesPendentes({ pagina: 2, carregar: vi.fn().mockResolvedValue(pagina([linha(1)], 45, 2)), agora: AGORA }));
    expect(screen.getByRole('link', { name: 'Anterior' })).toHaveAttribute('href', '/cotacoes');
    expect(screen.getByRole('link', { name: 'Próxima' })).toHaveAttribute('href', '/cotacoes?pagina=3');
  });

  it('página além do fim vai para a última; sessão expirada vai ao login', async () => {
    await expect(CotacoesPendentes({ pagina: 9, carregar: vi.fn().mockResolvedValue(pagina([], 45, 9)), agora: AGORA })).rejects.toThrow('NEXT_REDIRECT:/cotacoes?pagina=3');
    await expect(CotacoesPendentes({ pagina: 1, carregar: vi.fn().mockRejectedValue(new SessaoExpiradaError()), agora: AGORA })).rejects.toThrow('NEXT_REDIRECT:/login?aviso=sessao-expirada');
  });

  it('falha de rede ou da API: mensagem de erro', async () => {
    const { unmount } = render(await CotacoesPendentes({ pagina: 1, carregar: vi.fn().mockRejectedValue(new ErroDeRedeError()), agora: AGORA }));
    expect(screen.getByText(/servidor não respondeu/)).toBeInTheDocument();
    unmount();
    render(await CotacoesPendentes({ pagina: 1, carregar: vi.fn().mockRejectedValue(new ApiError(500, 'x', 'ERRO')), agora: AGORA }));
    expect(screen.getByText(/Não foi possível carregar as cotações pendentes/)).toBeInTheDocument();
  });
});
