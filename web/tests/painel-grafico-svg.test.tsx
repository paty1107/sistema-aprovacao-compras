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

import { GraficoBarras } from '@/components/painel/grafico-barras';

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
    expect(textos).toContain('R$ 22.950,50');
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
});
