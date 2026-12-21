import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import type { PaginaSolicitacoes, SolicitacaoListagem } from '@/lib/api/tipos';
import { ESTADO_PADRAO } from '@/lib/filtros-lista';

const redirecionar = vi.fn((destino: string) => {
  throw new Error(`REDIRECT:${destino}`);
});
vi.mock('next/navigation', () => ({ redirect: (d: string) => redirecionar(d), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/api/servidor', () => ({ clienteDoServidor: vi.fn(), DESTINO_SESSAO_EXPIRADA: '/login?aviso=sessao-expirada' }));

import { ListaSolicitacoes } from '@/components/lista-solicitacoes';

const linha = (n: number): SolicitacaoListagem => ({
  devolvida: false,
  id: `id-${n}`, numero: n, titulo: `Compra ${n}`, etapaAtual: 'COTACAO', criadoEm: '2026-06-01T15:00:00Z',
  prazoEtapaAtual: null, solicitante: { id: 's', nome: 'Alice' }, departamento: { id: 'd', nome: 'TI' }, valorEstimado: 10, valorCotado: null, _count: { itens: 1, cotacoes: 0 },
});
const pagina = (data: SolicitacaoListagem[], total = data.length, page = 1): PaginaSolicitacoes => ({
  data, meta: { page, pageSize: 20, total, totalPages: Math.max(1, Math.ceil(total / 20)) },
});

async function renderizar(carregar: () => Promise<PaginaSolicitacoes>, estado = ESTADO_PADRAO) {
  render(await ListaSolicitacoes({ estado, carregar, agora: new Date('2026-06-10T12:00:00Z') }));
}

beforeEach(() => {
  redirecionar.mockClear();
});

describe('ListaSolicitacoes (Server Component)', () => {
  it('com dados mostra tabela, cartões e paginação', async () => {
    await renderizar(async () => pagina([linha(1), linha(2)]));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Solicitações', hidden: true })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Paginação' })).toBeInTheDocument();
  });

  it('pede à API exatamente o estado da URL', async () => {
    const carregar = vi.fn(async () => pagina([linha(1)]));
    await renderizar(carregar, { ...ESTADO_PADRAO, busca: 'mesa', pagina: 1 });
    expect(carregar).toHaveBeenCalledWith(expect.objectContaining({ busca: 'mesa' }));
  });

  it('lista vazia sem filtros: "nenhuma solicitação encontrada"', async () => {
    await renderizar(async () => pagina([]));
    expect(screen.getByText('Nenhuma solicitação encontrada')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('lista vazia com filtros sugere limpar os filtros', async () => {
    await renderizar(async () => pagina([]), { ...ESTADO_PADRAO, busca: 'zzz' });
    expect(screen.getByRole('link', { name: 'Limpar filtros' })).toBeInTheDocument();
  });

  it('erro de rede: mostra o erro com "Tentar novamente"', async () => {
    await renderizar(async () => { throw new ErroDeRedeError(new Error('x')); });
    expect(screen.getByRole('alert')).toHaveTextContent(/servidor não respondeu/i);
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });

  it('erro inesperado da API (500): mostra o erro', async () => {
    await renderizar(async () => { throw new ApiError(500, 'falhou'); });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });

  it('filtro inválido (422): orienta a limpar filtros', async () => {
    await renderizar(async () => { throw new ApiError(422, 'inválido'); });
    expect(screen.getByRole('alert')).toHaveTextContent(/filtro/i);
  });

  it('sessão expirada (401) redireciona ao login', async () => {
    await expect(renderizar(async () => { throw new SessaoExpiradaError(); })).rejects.toThrow('REDIRECT:/login?aviso=sessao-expirada');
  });

  it('página além do fim redireciona para a última página existente', async () => {
    await expect(renderizar(async () => pagina([], 45, 9), { ...ESTADO_PADRAO, pagina: 9 })).rejects.toThrow('REDIRECT:/solicitacoes?pagina=3');
  });
});
