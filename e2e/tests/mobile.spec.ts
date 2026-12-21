import { criarAte, criarRascunho, entrarNaApi, tituloUnico } from '../support/dados';
import { comoPessoa, expect, test } from '../support/fixtures';

// Projeto "mobile": viewport de iPhone.
test('celular: a lista vira cards (sem tabela) e não rola para os lados', async ({ browser }, info) => {
  const alice = await entrarNaApi('alice');
  const titulo = tituloUnico('Compra mobile');
  await criarRascunho(alice, titulo);
  await alice.contexto.dispose();

  const { page, context } = await comoPessoa(browser, 'alice', { ...info.project.use });
  await page.goto('/solicitacoes');
  const cards = page.getByRole('list', { name: 'Solicitações' });
  await expect(cards).toBeVisible();
  await expect(cards.getByRole('link', { name: new RegExp(titulo) })).toBeVisible();
  await expect(page.getByRole('table')).toBeHidden();

  const larguras = await page.evaluate(() => ({ conteudo: document.documentElement.scrollWidth, janela: window.innerWidth }));
  expect(larguras.conteudo).toBeLessThanOrEqual(larguras.janela);
  await context.close();
});

test('celular: no detalhe, a barra de ações fica fixa no rodapé mesmo rolando a página', async ({ browser }, info) => {
  const sol = await criarAte('APROVACAO_GESTOR', tituloUnico('Detalhe mobile'));
  const { page, context } = await comoPessoa(browser, 'bob', { ...info.project.use });
  await page.goto(`/solicitacoes/${sol.id}`);

  const barra = page.getByRole('group', { name: 'Ações da solicitação' });
  await expect(barra.getByRole('button', { name: 'Aprovar', exact: true })).toBeVisible();
  await expect(barra).toHaveCSS('position', 'fixed');

  const noRodape = async () => {
    const caixa = (await barra.boundingBox())!;
    const altura = page.viewportSize()!.height;
    return Math.abs(caixa.y + caixa.height - altura) <= 1;
  };
  expect(await noRodape()).toBe(true);
  await page.mouse.wheel(0, 2000);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await noRodape()).toBe(true);
  await context.close();
});
