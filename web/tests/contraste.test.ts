// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');

/** Lê "--token: oklch(L C h)" do :root. */
function oklch(token: string): [number, number, number] {
  const m = new RegExp(`--${token}:\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)`).exec(css);
  if (!m) throw new Error(`token --${token} não encontrado (ou não é oklch literal)`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** oklch → luminância relativa WCAG. */
function luminancia([L, C, h]: [number, number, number]): number {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const [r, g, bl] = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.min(Math.max(v, 0), 1));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
}

const contraste = (a: [number, number, number], b: [number, number, number]) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe('contraste da cor de destaque (WCAG 2.x)', () => {
  it('texto branco sobre o destaque (botões e item ativo do menu) tem ao menos 4,5:1', () => {
    expect(contraste(oklch('destaque-foreground'), oklch('destaque'))).toBeGreaterThanOrEqual(4.5);
  });

  it('texto branco sobre o destaque no hover também passa', () => {
    expect(contraste(oklch('destaque-foreground'), oklch('destaque-hover'))).toBeGreaterThanOrEqual(4.5);
  });

  it('o item ativo se destaca da barra lateral (componente de interface: ao menos 3:1)', () => {
    expect(contraste(oklch('destaque'), oklch('sidebar'))).toBeGreaterThanOrEqual(3);
  });

  it('o destaque sobre o fundo claro (links, foco) tem ao menos 4,5:1', () => {
    expect(contraste(oklch('destaque'), oklch('background'))).toBeGreaterThanOrEqual(4.5);
  });

  it('o botão principal (--primary) usa o destaque', () => {
    expect(css).toMatch(/--primary:\s*var\(--destaque\)/);
    expect(css).toMatch(/--primary-foreground:\s*var\(--destaque-foreground\)/);
  });
});
