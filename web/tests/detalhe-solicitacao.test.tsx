import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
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
const buscar = vi.fn();
vi.mock('@/lib/api/servidor', () => ({
  clienteDoServidor: vi.fn(async () => ({})),
  exigirAcesso: vi.fn(async () => ({ id: 'u1', perfil: 'SOLICITANTE' })),
  DESTINO_SESSAO_EXPIRADA: '/login?aviso=sessao-expirada',
}));
vi.mock('@/lib/api/solicitacoes', () => ({ buscarSolicitacao: (...a: unknown[]) => buscar(...a) }));

import PaginaDetalheSolicitacao from '@/app/(app)/solicitacoes/[id]/page';
import SolicitacaoNaoEncontrada from '@/app/(app)/solicitacoes/[id]/not-found';
import { CabecalhoDetalhe } from '@/components/detalhe/cabecalho';
import { Anexos, Cotacoes, DadosGerais, Itens, LinhaDoTempo } from '@/components/detalhe/secoes';

const AGORA = new Date('2026-06-10T12:00:00Z');

function detalhe(parcial: Partial<SolicitacaoDetalhe> = {}): SolicitacaoDetalhe {
  return {
    id: 'sol-1', numero: 42, titulo: 'Notebooks para o time', justificativa: 'Renovar o parque de equipamentos',
    etapaAtual: 'COTACAO', prazoEtapaAtual: '2026-06-20T15:00:00Z', motivoReprovacao: null,
    criadoEm: '2026-06-01T15:00:00Z', atualizadoEm: '2026-06-05T15:00:00Z',
    solicitante: { id: 's1', nome: 'Alice Souza', email: 'alice@x', perfil: 'SOLICITANTE' },
    departamento: { id: 'd1', nome: 'Tecnologia' },
    itens: [
      { id: 'i1', descricao: 'Notebook', quantidade: 3, valorUnitarioEstimado: '6200' },
      { id: 'i2', descricao: 'Mouse', quantidade: 10, valorUnitarioEstimado: '45.5' },
    ],
    cotacoes: [], anexos: [],
    historico: [
      { id: 'h1', etapaOrigem: null, etapaDestino: 'RASCUNHO', comentario: null, criadoEm: '2026-06-01T15:00:00Z', usuario: { id: 's1', nome: 'Alice Souza' } },
      { id: 'h2', etapaOrigem: 'RASCUNHO', etapaDestino: 'APROVACAO_GESTOR', comentario: null, criadoEm: '2026-06-02T15:00:00Z', usuario: { id: 's1', nome: 'Alice Souza' } },
      { id: 'h3', etapaOrigem: 'APROVACAO_GESTOR', etapaDestino: 'RASCUNHO', comentario: 'Falta a nota fiscal', criadoEm: '2026-06-03T15:00:00Z', usuario: { id: 'g1', nome: 'Bob Gestor' } },
    ],
    devolvida: false, acoesPermitidas: [], destinoDasAcoes: {},
    ...parcial,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('página de detalhe: 404', () => {
  const params = Promise.resolve({ id: 'qualquer' });

  it('solicitação inexistente ou não visível (404 da API) mostra "não encontrada"', async () => {
    buscar.mockRejectedValue(new ApiError(404, 'Solicitação não encontrada', 'NAO_ENCONTRADO'));
    await expect(PaginaDetalheSolicitacao({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(naoEncontrada).toHaveBeenCalled();
  });

  it('a página 404 explica e oferece voltar à lista', () => {
    render(<SolicitacaoNaoEncontrada />);
    expect(screen.getByRole('heading', { name: 'Solicitação não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a lista' })).toHaveAttribute('href', '/solicitacoes');
  });

  it('sessão expirada redireciona ao login; outros erros sobem para a tela de erro', async () => {
    buscar.mockRejectedValueOnce(new SessaoExpiradaError());
    await expect(PaginaDetalheSolicitacao({ params })).rejects.toThrow('REDIRECT:/login?aviso=sessao-expirada');
    buscar.mockRejectedValueOnce(new ErroDeRedeError());
    await expect(PaginaDetalheSolicitacao({ params })).rejects.toBeInstanceOf(ErroDeRedeError);
    expect(naoEncontrada).not.toHaveBeenCalled();
  });

  it('com dados renderiza o detalhe completo', async () => {
    buscar.mockResolvedValue(detalhe());
    render(await PaginaDetalheSolicitacao({ params }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Notebooks para o time');
    for (const secao of ['Dados gerais', 'Itens', 'Cotações', 'Anexos', 'Histórico']) expect(screen.getByRole('heading', { name: secao })).toBeInTheDocument();
  });
});

describe('cabeçalho', () => {
  it('mostra número, título, etapa, prazo e o selo "Atrasada"', () => {
    render(<CabecalhoDetalhe sol={detalhe({ prazoEtapaAtual: '2026-06-01T12:00:00Z' })} agora={AGORA} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('#42 Notebooks para o time');
    expect(screen.getByText('Cotação')).toBeInTheDocument();
    expect(screen.getByText('Atrasada')).toBeInTheDocument();
  });

  it('sem atraso não mostra o selo', () => {
    render(<CabecalhoDetalhe sol={detalhe()} agora={AGORA} />);
    expect(screen.queryByText('Atrasada')).not.toBeInTheDocument();
  });

  it('rótulo "Devolvida" junto do badge quando a solicitação foi devolvida', () => {
    render(<CabecalhoDetalhe sol={detalhe({ etapaAtual: 'RASCUNHO', devolvida: true, prazoEtapaAtual: null })} agora={AGORA} />);
    expect(screen.getByText('Rascunho')).toBeInTheDocument();
    expect(screen.getByText('Devolvida')).toBeInTheDocument();
  });

  it('sem devolução não há o rótulo', () => {
    render(<CabecalhoDetalhe sol={detalhe({ etapaAtual: 'RASCUNHO', prazoEtapaAtual: null })} agora={AGORA} />);
    expect(screen.queryByText('Devolvida')).not.toBeInTheDocument();
  });

  it('"Baixar PDF" sempre existe e aponta para o handler do Next (token no cookie)', () => {
    render(<CabecalhoDetalhe sol={detalhe()} agora={AGORA} />);
    expect(screen.getByRole('link', { name: 'Baixar PDF' })).toHaveAttribute('href', '/api/solicitacoes/sol-1/pdf');
  });

  it('"Editar" só aparece se a API listar EDITAR (dono em rascunho)', () => {
    const { unmount } = render(<CabecalhoDetalhe sol={detalhe({ acoesPermitidas: ['EDITAR', 'SUBMETER'] })} agora={AGORA} />);
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/solicitacoes/sol-1/editar');
    unmount();
    render(<CabecalhoDetalhe sol={detalhe({ acoesPermitidas: ['CANCELAR'] })} agora={AGORA} />);
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('solicitação reprovada mostra o motivo', () => {
    render(<CabecalhoDetalhe sol={detalhe({ etapaAtual: 'REPROVADA', motivoReprovacao: 'Fora do orçamento', prazoEtapaAtual: null })} agora={AGORA} />);
    expect(screen.getByRole('note')).toHaveTextContent('Fora do orçamento');
  });
});

describe('seções', () => {
  it('itens: subtotal por linha e total estimado, em tabela com caption', () => {
    render(<Itens sol={detalhe()} />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    const linhaNotebook = screen.getByText('Notebook').closest('tr')!;
    expect(linhaNotebook).toHaveTextContent('R$ 18.600,00'); // 3 x 6.200
    const linhaMouse = screen.getByText('Mouse').closest('tr')!;
    expect(linhaMouse).toHaveTextContent('R$ 455,00'); // 10 x 45,50
    expect(screen.getByText('Total estimado').closest('tr')).toHaveTextContent('R$ 19.055,00');
  });

  it('cotações: a selecionada fica destacada com texto; sem cotações há mensagem', () => {
    const { unmount } = render(<Cotacoes sol={detalhe()} />);
    expect(screen.getByText('Nenhuma cotação registrada.')).toBeInTheDocument();
    unmount();
    render(
      <Cotacoes
        sol={detalhe({
          cotacoes: [
            { id: 'c1', fornecedor: 'TecnoMais', valorTotal: '18150', prazoEntregaDias: 7, observacao: null, selecionada: false, criadoEm: '2026-06-04T10:00:00Z' },
            { id: 'c2', fornecedor: 'InfoStore', valorTotal: '17890', prazoEntregaDias: 1, observacao: 'Garantia de 36 meses', selecionada: true, criadoEm: '2026-06-04T11:00:00Z' },
          ],
        })}
      />,
    );
    const itens = screen.getAllByRole('listitem');
    expect(within(itens[1]!).getByText('Selecionada')).toBeInTheDocument();
    expect(within(itens[0]!).queryByText('Selecionada')).not.toBeInTheDocument();
    expect(itens[1]).toHaveAccessibleName('InfoStore (cotação selecionada)');
    expect(itens[1]).toHaveTextContent('R$ 17.890,00');
    expect(itens[1]).toHaveTextContent('1 dia');
    expect(itens[1]).toHaveTextContent('Garantia de 36 meses');
  });

  it('anexos: link de download pelo Next com o nome do arquivo para leitores de tela', () => {
    render(<Anexos sol={detalhe({ anexos: [{ id: 'a1', nomeOriginal: 'proposta.pdf', mimeType: 'application/pdf', tamanhoBytes: 204800, criadoEm: '2026-06-02T10:00:00Z' }] })} />);
    const link = screen.getByRole('link', { name: /Baixar proposta\.pdf/ });
    expect(link).toHaveAttribute('href', '/api/solicitacoes/sol-1/anexos/a1');
    expect(link).toHaveAttribute('download');
    expect(screen.getByText(/200,0 KB/)).toBeInTheDocument();
  });

  it('sem anexos mostra mensagem', () => {
    render(<Anexos sol={detalhe()} />);
    expect(screen.getByText('Nenhum anexo.')).toBeInTheDocument();
  });

  it('dados gerais: solicitante, departamento, datas e justificativa', () => {
    render(<DadosGerais sol={detalhe()} />);
    expect(screen.getByText('Alice Souza')).toBeInTheDocument();
    expect(screen.getByText('Tecnologia')).toBeInTheDocument();
    expect(screen.getByText('Renovar o parque de equipamentos')).toBeInTheDocument();
  });

  it('histórico: lista ordenada (ol) em ordem cronológica, com quem, quando e comentário', () => {
    render(<LinhaDoTempo sol={detalhe()} />);
    const lista = screen.getByRole('list');
    expect(lista.tagName).toBe('OL');
    const passos = within(lista).getAllByRole('listitem');
    expect(passos).toHaveLength(3);
    expect(passos[0]).toHaveTextContent('Solicitação criada');
    expect(passos[1]).toHaveTextContent('Aprovação do gestor');
    expect(passos[2]).toHaveTextContent('Bob Gestor');
    expect(passos[2]).toHaveTextContent('Falta a nota fiscal');
    expect(passos[2]).toHaveTextContent('03/06/2026');
  });

  it('histórico: reprovação antiga sem comentário usa o motivo da solicitação', () => {
    const sol = detalhe({
      etapaAtual: 'REPROVADA', motivoReprovacao: 'Sem verba',
      historico: [{ id: 'h9', etapaOrigem: 'APROVACAO_GESTOR', etapaDestino: 'REPROVADA', comentario: null, criadoEm: '2026-06-03T15:00:00Z', usuario: { id: 'g1', nome: 'Bob Gestor' } }],
    });
    render(<LinhaDoTempo sol={sol} />);
    expect(screen.getByText('Sem verba')).toBeInTheDocument();
  });
});
