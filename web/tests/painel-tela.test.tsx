import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ErroDeRedeError, SessaoExpiradaError } from '@/lib/api/cliente';
import type { PainelMetricas } from '@/lib/api/tipos';

const refresh = vi.fn();
const push = vi.fn();
const redirecionar = vi.fn((d: string) => {
  throw new Error(`REDIRECT:${d}`);
});
vi.mock('next/navigation', () => ({ redirect: (d: string) => redirecionar(d), useRouter: () => ({ push, refresh }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock('@/lib/api/servidor', () => ({ clienteDoServidor: vi.fn(), exigirAcesso: vi.fn(), DESTINO_SESSAO_EXPIRADA: '/login?aviso=sessao-expirada' }));

import { PainelConteudo, dadosDosGraficos } from '@/components/painel/painel-conteudo';
import { SeletorPeriodo } from '@/components/painel/seletor-periodo';
import { SkeletonPainel } from '@/components/painel/skeleton-painel';
import { exigirAcesso } from '@/lib/api/servidor';
import { lerPeriodo } from '@/lib/painel';
import PaginaPainel from '@/app/(app)/painel/page';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

const AGORA = new Date('2026-12-21T15:00:00Z');
const periodo = lerPeriodo({ periodo: 'custom', de: '2026-12-01', ate: '2026-12-21' }, AGORA);

const metricas = (parcial: Partial<PainelMetricas> = {}): PainelMetricas => ({
  totalPorEtapa: [
    { etapa: 'RASCUNHO', total: 2 }, { etapa: 'APROVACAO_GESTOR', total: 4 }, { etapa: 'COTACAO', total: 5 },
    { etapa: 'APROVACAO_FINANCEIRA', total: 1 }, { etapa: 'CONCLUIDA', total: 7 }, { etapa: 'REPROVADA', total: 1 },
  ],
  atrasadasPorEtapa: [{ etapa: 'APROVACAO_GESTOR', total: 2 }, { etapa: 'COTACAO', total: 1 }],
  tempoMedioAprovacaoHoras: 52.4,
  topDepartamentos: [{ id: 'd-ti', nome: 'Tecnologia', total: 18150 }, { id: 'd-rh', nome: 'RH', total: 4800.5 }],
  valorAprovadoPeriodo: 22950.5,
  valorAprovadoUltimosMeses: [
    { mes: '2026-07', total: 0 }, { mes: '2026-08', total: 1000 }, { mes: '2026-09', total: 0 },
    { mes: '2026-10', total: 2500.75 }, { mes: '2026-11', total: 0 }, { mes: '2026-12', total: 22950.5 },
  ],
  ...parcial,
});

async function renderizar(m: PainelMetricas = metricas()) {
  return render(await PainelConteudo({ periodo, carregar: vi.fn().mockResolvedValue(m) }));
}
const card = (id: string) => document.querySelector(`[data-indicador="${id}"]`) as HTMLElement;

describe('cards de indicadores', () => {
  it('mostram os números da API', async () => {
    await renderizar();
    expect(within(card('andamento')).getByText('10')).toBeInTheDocument(); // 4 + 5 + 1 (rascunho não conta)
    expect(within(card('atrasadas')).getByText('3')).toBeInTheDocument(); // 2 + 1
    expect(within(card('tempo')).getByText('2 d 4 h')).toBeInTheDocument();
    expect(within(card('valor')).getByText('R$ 22.950,50')).toBeInTheDocument();
  });

  it('drill-down: cada card abre a lista já filtrada, com o período do painel', async () => {
    await renderizar();
    expect(card('atrasadas')).toHaveAttribute('href', '/solicitacoes?de=2026-12-01&ate=2026-12-21&atrasadas=1');
    expect(card('andamento')).toHaveAttribute('href', '/solicitacoes?etapa=APROVACAO_GESTOR&etapa=COTACAO&etapa=APROVACAO_FINANCEIRA&de=2026-12-01&ate=2026-12-21');
    expect(card('valor')).toHaveAttribute('href', '/solicitacoes?etapa=CONCLUIDA&de=2026-12-01&ate=2026-12-21');
    expect(card('tempo').tagName).not.toBe('A'); // informativo, sem lista correspondente
  });

  it('o rótulo do valor deixa claro o recorte: criadas no período (não "aprovado dentro do período")', async () => {
    await renderizar();
    expect(within(card('valor')).getByText('Valor aprovado (criadas no período)')).toBeInTheDocument();
    expect(within(card('valor')).getByText(/entre as solicitações criadas no período/)).toBeInTheDocument();
  });

  it('sem concluídas: tempo médio "—" com explicação (nunca "0 h")', async () => {
    await renderizar(metricas({ tempoMedioAprovacaoHoras: null }));
    expect(within(card('tempo')).getByText('—')).toBeInTheDocument();
    expect(within(card('tempo')).getByText('nenhuma concluída no período')).toBeInTheDocument();
  });

  it('atrasadas em destaque só quando há alguma (e o número continua escrito)', async () => {
    await renderizar(metricas({ atrasadasPorEtapa: [] }));
    expect(within(card('atrasadas')).getByText('0')).not.toHaveClass('text-red-800');
  });
});

describe('gráficos: título, descrição e "Ver como tabela" com os mesmos dados', () => {
  const grafico = (titulo: string) => screen.getByRole('region', { name: titulo });

  it('cada gráfico tem título, descrição curta e nome acessível', async () => {
    await renderizar();
    for (const t of ['Solicitações por etapa', 'Atrasadas por etapa', 'Valor aprovado por mês', 'Top 5 departamentos por valor aprovado']) {
      const g = grafico(t);
      expect(g).toHaveAccessibleDescription(/\w+/);
      expect(within(g).getByRole('heading', { level: 3, name: t })).toBeInTheDocument();
      expect(within(g).getByRole('img', { name: new RegExp(`^${t}`) })).toBeInTheDocument();
      expect(within(g).getByRole('button', { name: 'Ver como tabela', pressed: false })).toBeInTheDocument();
    }
  });

  it('por etapa: a tabela traz todas as etapas com os mesmos números e links filtrados', async () => {
    await renderizar();
    const g = grafico('Solicitações por etapa');
    await userEvent.click(within(g).getByRole('button', { name: 'Ver como tabela' }));
    expect(within(g).getByRole('button', { name: 'Ver como gráfico', pressed: true })).toBeInTheDocument();
    const linhas = within(g).getAllByRole('row').slice(1).map((l) => within(l).getAllByRole('cell').map((c) => c.textContent));
    expect(linhas).toContainEqual(['Cotação', '5', 'Ver solicitações de Cotação']);
    expect(linhas).toContainEqual(['Rascunho', '2', 'Ver solicitações de Rascunho']);
    expect(linhas).toContainEqual(['Cancelada', '0', '']); // etapa sem solicitações: valor 0 e sem link
    expect(within(g).getByRole('link', { name: 'Ver solicitações de Cotação' })).toHaveAttribute('href', '/solicitacoes?etapa=COTACAO&de=2026-12-01&ate=2026-12-21');
  });

  it('atrasadas por etapa: tabela e link com atrasadas=1', async () => {
    await renderizar();
    const g = grafico('Atrasadas por etapa');
    await userEvent.click(within(g).getByRole('button', { name: 'Ver como tabela' }));
    expect(within(g).getByRole('row', { name: /Aprovação do gestor 2/ })).toBeInTheDocument();
    expect(within(g).getByRole('link', { name: 'Ver solicitações de Aprovação do gestor' })).toHaveAttribute(
      'href', '/solicitacoes?etapa=APROVACAO_GESTOR&de=2026-12-01&ate=2026-12-21&atrasadas=1',
    );
  });

  it('valor por mês: 6 meses em R$, com nome completo na tabela e sem links (grupo por mês de conclusão)', async () => {
    await renderizar();
    const g = grafico('Valor aprovado por mês');
    await userEvent.click(within(g).getByRole('button', { name: 'Ver como tabela' }));
    const linhas = within(g).getAllByRole('row').slice(1).map((l) => within(l).getAllByRole('cell').map((c) => c.textContent));
    expect(linhas).toEqual([
      ['julho de 2026', 'R$ 0,00'], ['agosto de 2026', 'R$ 1.000,00'], ['setembro de 2026', 'R$ 0,00'],
      ['outubro de 2026', 'R$ 2.500,75'], ['novembro de 2026', 'R$ 0,00'], ['dezembro de 2026', 'R$ 22.950,50'],
    ]);
    expect(within(g).queryByRole('link')).not.toBeInTheDocument();
  });

  it('top 5 departamentos: valores em R$ e link por departamento (concluídas)', async () => {
    await renderizar();
    const g = grafico('Top 5 departamentos por valor aprovado');
    await userEvent.click(within(g).getByRole('button', { name: 'Ver como tabela' }));
    expect(within(g).getByRole('row', { name: /Tecnologia R\$ 18\.150,00/ })).toBeInTheDocument();
    expect(within(g).getByRole('row', { name: /RH R\$ 4\.800,50/ })).toBeInTheDocument();
    expect(within(g).getByRole('link', { name: 'Ver solicitações de Tecnologia' })).toHaveAttribute('href', '/solicitacoes?etapa=CONCLUIDA&departamento=d-ti&de=2026-12-01&ate=2026-12-21');
  });

  it('cada card ajusta a altura ao conteúdo (a tabela não herda a altura do gráfico vizinho)', async () => {
    await renderizar();
    const grade = grafico('Solicitações por etapa').parentElement!;
    expect(grade).toHaveClass('items-start');
  });

  it('a tabela volta para o gráfico', async () => {
    await renderizar();
    const g = grafico('Solicitações por etapa');
    await userEvent.click(within(g).getByRole('button', { name: 'Ver como tabela' }));
    await userEvent.click(within(g).getByRole('button', { name: 'Ver como gráfico' }));
    expect(within(g).queryByRole('table')).not.toBeInTheDocument();
    expect(within(g).getByRole('img')).toBeInTheDocument();
  });

  it('sem atrasadas: mensagem amigável no lugar do gráfico vazio (e sem botão de tabela)', async () => {
    await renderizar(metricas({ atrasadasPorEtapa: [] }));
    const g = grafico('Atrasadas por etapa');
    expect(within(g).getByRole('status')).toHaveTextContent('Nenhuma solicitação atrasada no período');
    expect(within(g).queryByRole('button')).not.toBeInTheDocument();
  });

  it('dadosDosGraficos: mesma fonte para gráfico e tabela, em ordem de fluxo', () => {
    const g = dadosDosGraficos(metricas(), periodo);
    expect(g.porEtapa.map((d) => d.rotulo)[0]).toBe('Rascunho');
    expect(g.porEtapa.reduce((s, d) => s + d.valor, 0)).toBe(20);
    expect(g.porMes).toHaveLength(6);
    expect(g.porMes.every((d) => d.href === undefined)).toBe(true);
  });
});

describe('estados', () => {
  it('sem solicitações no período: mensagem amigável, sem cards nem gráficos', async () => {
    await renderizar(metricas({ totalPorEtapa: [], atrasadasPorEtapa: [], topDepartamentos: [], valorAprovadoPeriodo: 0, tempoMedioAprovacaoHoras: null }));
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma solicitação neste período');
    expect(screen.queryByRole('region', { name: /Solicitações por etapa/ })).not.toBeInTheDocument();
    expect(document.querySelector('[data-indicador]')).toBeNull();
  });

  it('erro de rede e erro da API: mensagem com "Tentar novamente" que recarrega', async () => {
    const { unmount } = render(await PainelConteudo({ periodo, carregar: vi.fn().mockRejectedValue(new ErroDeRedeError()) }));
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar o painel');
    expect(screen.getByText(/servidor não respondeu/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(refresh).toHaveBeenCalledTimes(1);
    unmount();
    render(await PainelConteudo({ periodo, carregar: vi.fn().mockRejectedValue(new ApiError(500, 'x', 'ERRO')) }));
    expect(screen.getByText(/erro inesperado/)).toBeInTheDocument();
  });

  it('sessão expirada vai ao login; 422 explica o período', async () => {
    await expect(PainelConteudo({ periodo, carregar: vi.fn().mockRejectedValue(new SessaoExpiradaError()) })).rejects.toThrow('REDIRECT:/login?aviso=sessao-expirada');
    render(await PainelConteudo({ periodo, carregar: vi.fn().mockRejectedValue(new ApiError(422, 'x', 'VALIDACAO')) }));
    expect(screen.getByText(/período informado é inválido/)).toBeInTheDocument();
  });

  it('carregando: esqueleto com status acessível', () => {
    render(<SkeletonPainel />);
    expect(screen.getByRole('status', { name: 'Carregando o painel' })).toBeInTheDocument();
  });

  it('consulta a API com o período do painel', async () => {
    const carregar = vi.fn().mockResolvedValue(metricas());
    await PainelConteudo({ periodo, carregar });
    expect(carregar).toHaveBeenCalledWith(periodo);
  });
});

describe('seletor de período', () => {
  it('atalhos são links (padrão sem query); o ativo é marcado', () => {
    render(<SeletorPeriodo periodo={lerPeriodo({ periodo: '90d' }, AGORA)} agora={AGORA} />);
    expect(screen.getByRole('link', { name: 'Últimos 30 dias' })).toHaveAttribute('href', '/painel');
    expect(screen.getByRole('link', { name: 'Últimos 90 dias' })).toHaveAttribute('href', '/painel?periodo=90d');
    expect(screen.getByRole('link', { name: 'Este ano' })).toHaveAttribute('href', '/painel?periodo=ano');
    expect(screen.getByRole('link', { name: 'Últimos 90 dias' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'Últimos 30 dias' })).not.toHaveAttribute('aria-current');
  });

  it('personalizado: formulário GET para /painel com periodo=custom, datas obrigatórias e preenchidas pela URL', () => {
    render(<SeletorPeriodo periodo={periodo} agora={AGORA} />);
    const form = screen.getByRole('form', { name: 'Período personalizado' });
    expect(form).toHaveAttribute('method', 'get');
    expect(form).toHaveAttribute('action', '/painel');
    expect(form.querySelector('input[name="periodo"]')).toHaveValue('custom');
    expect(screen.getByLabelText('Criadas de')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('até')).toHaveValue('2026-12-21');
    expect(screen.getByLabelText('Criadas de')).toBeRequired();
    expect(screen.getByText(/01\/12\/2026 a 21\/12\/2026/)).toBeInTheDocument();
  });

  it('com atalho ativo, os campos personalizados ficam vazios e nenhum link marca o personalizado', () => {
    render(<SeletorPeriodo periodo={lerPeriodo({}, AGORA)} agora={AGORA} />);
    expect(screen.getByLabelText('Criadas de')).toHaveValue('');
    expect(screen.getByRole('link', { name: 'Últimos 30 dias' })).toHaveAttribute('aria-current', 'true');
  });
});

describe('página /painel', () => {
  it('confere o acesso da rota; perfil sem acesso é redirecionado (a exceção do redirect interrompe a página)', async () => {
    vi.mocked(exigirAcesso).mockRejectedValue(new Error('REDIRECT:/solicitacoes'));
    await expect(PaginaPainel({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT:/solicitacoes');
    expect(exigirAcesso).toHaveBeenCalledWith('/painel');
  });

  it('com acesso: título, seletor de período e área do conteúdo', async () => {
    vi.mocked(exigirAcesso).mockResolvedValue({ id: 'u', perfil: 'GESTOR' } as never);
    render(await PaginaPainel({ searchParams: Promise.resolve({ periodo: '90d' }) }));
    expect(screen.getByRole('heading', { level: 1, name: 'Painel' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Últimos 90 dias' })).toHaveAttribute('aria-current', 'true');
  });
});
