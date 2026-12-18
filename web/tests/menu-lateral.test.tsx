import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MenuLateral } from '@/components/menu-lateral';
import { PERFIS, type Perfil } from '@/lib/perfis';

vi.mock('next/link', () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const ESPERADO: Record<Perfil, string[]> = {
  SOLICITANTE: ['Solicitações'],
  GESTOR: ['Solicitações', 'Painel'],
  COMPRAS: ['Solicitações', 'Cotações'],
  FINANCEIRO: ['Solicitações', 'Painel'],
  ADMIN: ['Solicitações', 'Painel'],
};

describe('MenuLateral', () => {
  it.each(PERFIS)('perfil %s vê apenas os itens permitidos', (perfil) => {
    render(<MenuLateral perfil={perfil} pathname="/solicitacoes" />);
    const links = screen.getAllByRole('link').map((l) => l.textContent);
    expect(links).toEqual(ESPERADO[perfil]);
  });

  it('"Cotações" só aparece para COMPRAS', () => {
    for (const perfil of PERFIS) {
      const { unmount } = render(<MenuLateral perfil={perfil} pathname="/solicitacoes" />);
      expect(screen.queryByRole('link', { name: 'Cotações' }) !== null).toBe(perfil === 'COMPRAS');
      unmount();
    }
  });

  it('"Painel" só aparece para GESTOR, FINANCEIRO e ADMIN', () => {
    for (const perfil of PERFIS) {
      const { unmount } = render(<MenuLateral perfil={perfil} pathname="/solicitacoes" />);
      expect(screen.queryByRole('link', { name: 'Painel' }) !== null).toBe(['GESTOR', 'FINANCEIRO', 'ADMIN'].includes(perfil));
      unmount();
    }
  });

  it('marca a página atual com aria-current e tem navegação rotulada', () => {
    render(<MenuLateral perfil="COMPRAS" pathname="/cotacoes" />);
    expect(screen.getByRole('navigation', { name: 'Menu principal' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cotações' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Solicitações' })).not.toHaveAttribute('aria-current');
  });

  it('cada item tem um ícone diferente', () => {
    const icones = new Set<string>();
    for (const perfil of PERFIS) {
      const { unmount } = render(<MenuLateral perfil={perfil} pathname="/x" />);
      for (const link of screen.getAllByRole('link')) {
        const svg = link.querySelector('svg');
        expect(svg, link.textContent ?? '').not.toBeNull();
        icones.add(`${link.textContent}:${[...svg!.classList].find((c) => c.startsWith('lucide-') && c !== 'lucide')}`);
      }
      unmount();
    }
    // 3 itens, 3 ícones distintos (Solicitações, Cotações, Painel)
    expect(icones.size).toBe(3);
    expect(new Set([...icones].map((i) => i.split(':')[1])).size).toBe(3);
  });

  it('o item ativo usa a cor de destaque e os demais não', () => {
    render(<MenuLateral perfil="COMPRAS" pathname="/cotacoes" />);
    expect(screen.getByRole('link', { name: 'Cotações' })).toHaveClass('bg-destaque', 'text-destaque-foreground');
    expect(screen.getByRole('link', { name: 'Solicitações' })).not.toHaveClass('bg-destaque');
  });
});
