import { render } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// O jsdom não calcula layout: ResponsiveContainer mede 0×0. Aqui ele recebe um tamanho fixo para o SVG ser desenhado de verdade.
vi.mock('recharts', async (importar) => {
  const real = await importar<typeof import('recharts')>();
  return {
    ...real,
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width?: number; height?: number }> }) =>
      React.cloneElement(children, { width: 600, height: 300 }),
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { ESPESSURA_MAXIMA_BARRA, GraficoBarras, margemDireita, rotuloNaBarra } from '@/components/painel/grafico-barras';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

describe('o gráfico desenhado mostra valores e categorias em texto (a cor nunca é a única informação)', () => {
  it('barras verticais em R$: cada barra tem o valor escrito e o mês no eixo', () => {
    const { container } = render(
      <GraficoBarras
        titulo="Valor aprovado por mês" descricao="d" formato="moeda" rotuloCategoria="Mês" rotuloValor="Valor" orientacao="vertical" cor="principal" vazio="v"
        dados={[{ rotulo: 'nov/26', valor: 0 }, { rotulo: 'dez/26', valor: 22950.5 }]}
      />,
    );
    const textos = Array.from(container.querySelectorAll('svg text')).map((t) => t.textContent);
    expect(textos).toContain('R$\u00a022.950,50'); // espaço sem quebra: o valor fica numa linha só
    expect(textos).toContain('dez/26');
    expect(textos).toContain('nov/26');
  });

  it('barras horizontais de contagem: nome da etapa no eixo e o número ao lado da barra', () => {
    const { container } = render(
      <GraficoBarras
        titulo="Atrasadas por etapa" descricao="d" formato="inteiro" rotuloCategoria="Etapa" rotuloValor="Atrasadas" orientacao="horizontal" cor="atraso" vazio="v"
        dados={[{ rotulo: 'Aprovação do gestor', valor: 2 }, { rotulo: 'Cotação', valor: 1 }]}
      />,
    );
    const textos = Array.from(container.querySelectorAll('svg text')).map((t) => t.textContent);
    expect(textos).toEqual(expect.arrayContaining(['Aprovação do gestor', 'Cotação', '2', '1']));
  });

  it('valor em R$ nunca quebra em duas linhas: um único <text> sem <tspan> separando "R$" do número', () => {
    const { container } = render(
      <GraficoBarras
        titulo="Top 5" descricao="d" formato="moeda" rotuloCategoria="Departamento" rotuloValor="Valor" orientacao="horizontal" cor="principal" vazio="v"
        dados={[{ rotulo: 'Tecnologia', valor: 21800 }, { rotulo: 'RH', valor: 900 }]}
      />,
    );
    const rotulo = Array.from(container.querySelectorAll('svg text')).find((t) => t.textContent === 'R$\u00a021.800,00');
    expect(rotulo).toBeDefined();
    expect(rotulo!.querySelectorAll('tspan')).toHaveLength(1);
  });

  it('margem: o rótulo do topo (vertical) e o da direita (horizontal) ficam dentro do desenho', () => {
    const vertical = render(
      <GraficoBarras
        titulo="Mensal" descricao="d" formato="moeda" rotuloCategoria="Mês" rotuloValor="Valor" orientacao="vertical" cor="principal" vazio="v"
        dados={[{ rotulo: 'nov/26', valor: 100 }, { rotulo: 'dez/26', valor: 22950.5 }]}
      />,
    );
    const topo = Array.from(vertical.container.querySelectorAll('svg text')).find((t) => t.textContent === 'R$\u00a022.950,50')!;
    expect(Number(topo.getAttribute('y'))).toBeGreaterThanOrEqual(14); // altura da fonte + folga: não é cortado no topo
    vertical.unmount();

    const horizontal = render(
      <GraficoBarras
        titulo="Top" descricao="d" formato="moeda" rotuloCategoria="Dep" rotuloValor="Valor" orientacao="horizontal" cor="principal" vazio="v"
        dados={[{ rotulo: 'Tecnologia', valor: 21800 }, { rotulo: 'RH', valor: 100 }]}
      />,
    );
    const direita = Array.from(horizontal.container.querySelectorAll('svg text')).find((t) => t.textContent === 'R$\u00a021.800,00')!;
    expect(Number(direita.getAttribute('x')) + 'R$ 21.800,00'.length * 7.5).toBeLessThanOrEqual(600); // cabe antes da borda
  });

  it('barras com poucas categorias têm espessura máxima (não viram blocos enormes)', () => {
    const { container } = render(
      <GraficoBarras
        titulo="Atrasadas" descricao="d" formato="inteiro" rotuloCategoria="Etapa" rotuloValor="Atrasadas" orientacao="horizontal" cor="atraso" vazio="v"
        dados={[{ rotulo: 'Aprovação do gestor', valor: 1 }, { rotulo: 'Cotação', valor: 1 }]}
      />,
    );
    const barras = Array.from(container.querySelectorAll('.recharts-bar-rectangle path, .recharts-bar-rectangle rect'));
    expect(barras.length).toBeGreaterThan(0);
    for (const b of barras) expect(Number(b.getAttribute('height'))).toBeLessThanOrEqual(ESPESSURA_MAXIMA_BARRA);
  });

  it('margemDireita cresce com o maior rótulo; rotuloNaBarra só troca o espaço por espaço sem quebra', () => {
    expect(margemDireita('moeda', [21800])).toBeGreaterThan(margemDireita('moeda', [9]));
    expect(margemDireita('inteiro', [3])).toBeGreaterThan(0);
    expect(rotuloNaBarra('moeda', 21800)).toBe('R$\u00a021.800,00');
    expect(rotuloNaBarra('inteiro', 1234)).toBe('1.234');
  });
});
