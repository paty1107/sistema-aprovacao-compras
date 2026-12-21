import { cadastrarCotacao, concluirPelaApi, criarAte, entrarNaApi, tituloUnico } from '../support/dados';
import { comoPessoa, expect, test, verificarAcessibilidade } from '../support/fixtures';

// axe-core: falha com problemas sérios ou críticos (WCAG 2.0/2.1 A e AA).
test.describe('Acessibilidade (axe)', () => {
  test('login', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
    await verificarAcessibilidade(page);
  });

  test('lista de solicitações', async ({ browser }) => {
    await criarAte('RASCUNHO', tituloUnico('A11y lista'));
    const { page, context } = await comoPessoa(browser, 'alice');
    await page.goto('/solicitacoes');
    await expect(page.getByRole('table')).toBeVisible();
    await verificarAcessibilidade(page);
    await context.close();
  });

  test('detalhe da solicitação (com cotações)', async ({ browser }) => {
    const sol = await criarAte('COTACAO', tituloUnico('A11y detalhe'));
    const carol = await entrarNaApi('carol');
    await cadastrarCotacao(carol, sol.id, 'Fornecedor X', '3000.00');
    await carol.contexto.dispose();
    const { page, context } = await comoPessoa(browser, 'carol');
    await page.goto(`/solicitacoes/${sol.id}`);
    await expect(page.getByRole('region', { name: 'Cotações' })).toContainText('Fornecedor X');
    await verificarAcessibilidade(page);
    await context.close();
  });

  test('formulário de nova solicitação', async ({ browser }) => {
    const { page, context } = await comoPessoa(browser, 'alice');
    await page.goto('/solicitacoes/nova');
    await expect(page.getByLabel('Título')).toBeVisible();
    await verificarAcessibilidade(page);
    await context.close();
  });

  test('fila de cotações', async ({ browser }) => {
    await criarAte('COTACAO', tituloUnico('A11y fila'));
    const { page, context } = await comoPessoa(browser, 'carol');
    await page.goto('/cotacoes');
    await expect(page.getByRole('heading', { level: 1, name: 'Cotações' })).toBeVisible();
    await verificarAcessibilidade(page);
    await context.close();
  });

  test('painel (com gráficos e também no modo tabela)', async ({ browser }) => {
    await concluirPelaApi({ solicitante: 'alice', gestor: 'bob' }, tituloUnico('A11y painel'), '2500.00');
    const { page, context } = await comoPessoa(browser, 'admin');
    await page.goto('/painel');
    const grafico = page.getByRole('region', { name: 'Solicitações por etapa' });
    await expect(grafico.getByRole('img', { name: /Solicitações por etapa/ })).toBeVisible();
    await verificarAcessibilidade(page);

    await grafico.getByRole('button', { name: 'Ver como tabela' }).click();
    await expect(grafico.getByRole('table')).toBeVisible();
    await verificarAcessibilidade(page);
    await context.close();
  });
});
