import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { join } from 'node:path';
import { PASTA_SESSOES } from './preparar-suite';
import type { Pessoa } from './ambiente';

export interface Sessao {
  page: Page;
  context: BrowserContext;
}

/** Abre o navegador já logado como a pessoa (sessão salva no setup); cada pessoa tem o seu contexto isolado. */
export async function comoPessoa(browser: Browser, pessoa: Pessoa, opcoes: Parameters<Browser['newContext']>[0] = {}): Promise<Sessao> {
  const context = await browser.newContext({ ...opcoes, storageState: join(PASTA_SESSOES, `${pessoa}.json`) });
  return { context, page: await context.newPage() };
}

/**
 * Acessibilidade automática: falha com problemas SÉRIOS ou CRÍTICOS (os de menor impacto ficam fora, para o teste
 * não quebrar por detalhes cosméticos). A mensagem lista cada regra, o impacto e os elementos.
 */
export async function verificarAcessibilidade(page: Page) {
  const resultado = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const graves = resultado.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const resumo = graves.map((v) => `[${v.impact}] ${v.id}: ${v.help}\n   ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join('\n   ')}`).join('\n');
  expect(graves, `Problemas de acessibilidade em ${page.url()}:\n${resumo}`).toEqual([]);
}

export const test = base;
export { expect };
