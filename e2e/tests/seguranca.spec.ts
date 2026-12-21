import { criarRascunho, entrarNaApi, tituloUnico } from '../support/dados';
import { comoPessoa, expect, test } from '../support/fixtures';

test.describe('Segurança de acesso', () => {
  test('Alice abre a URL de uma solicitação de outro departamento e vê "não encontrada" (sem revelar que existe)', async ({ browser }) => {
    const eva = await entrarNaApi('eva'); // Marketing: Alice é de Tecnologia
    const deOutroDepartamento = await criarRascunho(eva, tituloUnico('Campanha de fim de ano'));
    await eva.contexto.dispose();

    const { page, context } = await comoPessoa(browser, 'alice');
    for (const caminho of [`/solicitacoes/${deOutroDepartamento.id}`, `/solicitacoes/${deOutroDepartamento.id}/editar`]) {
      await page.goto(caminho);
      await expect(page.getByRole('heading', { level: 1, name: 'Solicitação não encontrada' })).toBeVisible();
      await expect(page.getByText(deOutroDepartamento.titulo)).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Voltar para a lista' })).toBeVisible();
    }

    // Um id que não existe mostra exatamente a mesma página: quem olha de fora não distingue "não existe" de "não pode ver".
    await page.goto('/solicitacoes/00000000-0000-4000-8000-000000000000');
    await expect(page.getByRole('heading', { level: 1, name: 'Solicitação não encontrada' })).toBeVisible();

    // E o arquivo PDF dela também não sai pela API do front.
    const pdf = await page.request.get(`/api/solicitacoes/${deOutroDepartamento.id}/pdf`);
    expect(pdf.status()).toBe(404);
    await context.close();
  });

  test('Alice em /painel volta para /solicitacoes', async ({ browser }) => {
    const { page, context } = await comoPessoa(browser, 'alice');
    await page.goto('/painel');
    await expect(page).toHaveURL(/\/solicitacoes$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Solicitações' })).toBeVisible();
    await context.close();
  });

  test('Alice em /cotacoes também volta para /solicitacoes', async ({ browser }) => {
    const { page, context } = await comoPessoa(browser, 'alice');
    await page.goto('/cotacoes');
    await expect(page).toHaveURL(/\/solicitacoes$/);
    await context.close();
  });

  test('sem sessão, uma tela interna manda para o login', async ({ page }) => {
    await page.goto('/painel');
    await expect(page).toHaveURL(/\/login/);
  });
});
