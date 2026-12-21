import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, SessaoExpiradaError } from '@/lib/api/cliente';
import type { SolicitacaoDetalhe } from '@/lib/api/tipos';

const naoEncontrada = vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});
const redirecionar = vi.fn((d: string) => {
  throw new Error(`REDIRECT:${d}`);
});
vi.mock('next/navigation', () => ({
  notFound: () => naoEncontrada(),
  redirect: (d: string) => redirecionar(d),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));
const acesso = vi.fn();
const buscar = vi.fn();
vi.mock('@/lib/api/servidor', () => ({
  clienteDoServidor: vi.fn(async () => ({})),
  exigirAcesso: (...a: unknown[]) => acesso(...a),
  DESTINO_SESSAO_EXPIRADA: '/login?aviso=sessao-expirada',
}));
vi.mock('@/lib/api/solicitacoes', () => ({ buscarSolicitacao: (...a: unknown[]) => buscar(...a) }));

import PaginaEditar from '@/app/(app)/solicitacoes/[id]/editar/page';
import PaginaNova from '@/app/(app)/solicitacoes/nova/page';
import NovaNaoEncontrada from '@/app/(app)/solicitacoes/nova/not-found';
import { DetalheSolicitacao } from '@/components/detalhe/detalhe-solicitacao';

const params = Promise.resolve({ id: '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b' });

function detalhe(parcial: Partial<SolicitacaoDetalhe> = {}): SolicitacaoDetalhe {
  return {
    id: '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b', numero: 7, titulo: 'Cadeiras', justificativa: 'Renovar o mobiliário do time',
    etapaAtual: 'RASCUNHO', prazoEtapaAtual: null, motivoReprovacao: null,
    criadoEm: '2026-06-01T15:00:00Z', atualizadoEm: '2026-06-05T15:00:00.000Z',
    solicitante: { id: 's1', nome: 'Alice', email: 'a@x', perfil: 'SOLICITANTE' }, departamento: { id: 'd1', nome: 'TI' },
    itens: [{ id: 'i1', descricao: 'Cadeira', quantidade: 2, valorUnitarioEstimado: '500' }], cotacoes: [], anexos: [], historico: [],
    devolvida: false, acoesPermitidas: ['EDITAR', 'SUBMETER', 'CANCELAR'], destinoDasAcoes: {},
    acoesIndisponiveis: [], versaoCotacoes: 0, limiteDispensa: 5000,
    ...parcial,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  acesso.mockResolvedValue({ id: 'u1', perfil: 'SOLICITANTE' });
});

describe('/solicitacoes/nova', () => {
  it('solicitante: mostra o formulário', async () => {
    render(await PaginaNova());
    expect(screen.getByRole('heading', { level: 1, name: 'Nova solicitação' })).toBeInTheDocument();
  });

  it.each(['GESTOR', 'COMPRAS', 'FINANCEIRO', 'ADMIN'])('%s: 404', async (perfil) => {
    acesso.mockResolvedValue({ id: 'u1', perfil });
    await expect(PaginaNova()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(naoEncontrada).toHaveBeenCalled();
  });

  it('a página 404 explica e oferece voltar à lista', () => {
    render(<NovaNaoEncontrada />);
    expect(screen.getByRole('heading', { name: 'Página não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a lista' })).toHaveAttribute('href', '/solicitacoes');
  });
});

describe('/solicitacoes/[id]/editar', () => {
  it('dono em rascunho (a API informa EDITAR): mostra o formulário preenchido', async () => {
    buscar.mockResolvedValue(detalhe());
    render(await PaginaEditar({ params }));
    expect(screen.getByRole('heading', { level: 1, name: 'Editar solicitação #7' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Título/ })).toHaveValue('Cadeiras');
  });

  it('devolvida (continua rascunho): também edita', async () => {
    buscar.mockResolvedValue(detalhe({ devolvida: true }));
    render(await PaginaEditar({ params }));
    expect(screen.getByRole('textbox', { name: /^Título/ })).toBeInTheDocument();
  });

  it('sem EDITAR na lista (não é o dono, ou não está em rascunho): 404', async () => {
    buscar.mockResolvedValue(detalhe({ acoesPermitidas: ['CANCELAR'] }));
    await expect(PaginaEditar({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    buscar.mockResolvedValue(detalhe({ etapaAtual: 'APROVACAO_GESTOR', acoesPermitidas: [] }));
    await expect(PaginaEditar({ params })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('inexistente ou invisível (404 da API): 404', async () => {
    buscar.mockRejectedValue(new ApiError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO'));
    await expect(PaginaEditar({ params })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('sessão expirada: login; erro inesperado: sobe para o error.tsx', async () => {
    buscar.mockRejectedValue(new SessaoExpiradaError());
    await expect(PaginaEditar({ params })).rejects.toThrow('REDIRECT:/login?aviso=sessao-expirada');
    buscar.mockRejectedValue(new ApiError(500, 'falhou'));
    await expect(PaginaEditar({ params })).rejects.toThrow('falhou');
  });
});

describe('detalhe: mensagem depois de salvar (?aviso=)', () => {
  const replaceState = vi.spyOn(window.history, 'replaceState');

  it.each([
    ['criada', 'Rascunho criado com sucesso.'],
    ['salva', 'Alterações salvas com sucesso.'],
    ['enviada', 'Solicitação enviada para aprovação.'],
  ])('%s', (aviso, texto) => {
    render(<DetalheSolicitacao inicial={detalhe()} agoraIso="2026-06-10T12:00:00Z" avisoInicial={aviso} />);
    expect(screen.getByText(texto).closest('[role="status"]')).toHaveAttribute('aria-live', 'polite');
    expect(replaceState).toHaveBeenCalled(); // tira ?aviso= do endereço: F5 não repete a mensagem
  });

  it('aviso desconhecido ou ausente: nada é mostrado (o texto nunca vem do endereço)', () => {
    render(<DetalheSolicitacao inicial={detalhe()} agoraIso="2026-06-10T12:00:00Z" avisoInicial="<b>invasão</b>" />);
    expect(screen.queryByText(/invasão/)).not.toBeInTheDocument();
  });
});
