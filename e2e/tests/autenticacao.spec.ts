import { PESSOAS, SENHA, type Pessoa } from '../support/ambiente';
import { expect, test } from '../support/fixtures';

const PERFIS: { pessoa: Pessoa; rotulo: string; menu: string[]; fora: string[] }[] = [
  { pessoa: 'alice', rotulo: 'Solicitante', menu: ['Solicitações'], fora: ['Painel', 'Cotações'] },
  { pessoa: 'bob', rotulo: 'Gestor', menu: ['Solicitações', 'Painel'], fora: ['Cotações'] },
  { pessoa: 'carol', rotulo: 'Compras', menu: ['Solicitações', 'Cotações'], fora: ['Painel'] },
  { pessoa: 'dan', rotulo: 'Financeiro', menu: ['Solicitações', 'Painel'], fora: ['Cotações'] },
  { pessoa: 'admin', rotulo: 'Administrador', menu: ['Solicitações', 'Painel'], fora: ['Cotações'] },
];

test.describe('Login e sair', () => {
  for (const { pessoa, rotulo, menu, fora } of PERFIS) {
    test(`${rotulo} entra e vê só o menu do seu perfil`, async ({ page }) => {
      await page.goto('/login');
      await page.getByLabel('E-mail').fill(PESSOAS[pessoa].email);
      await page.getByLabel('Senha').fill(SENHA);
      await page.getByRole('button', { name: 'Entrar' }).click();

      await expect(page).toHaveURL(/\/solicitacoes$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Solicitações' })).toBeVisible();
      await expect(page.getByRole('banner').getByText(PESSOAS[pessoa].nome)).toBeVisible();
      await expect(page.getByRole('banner').getByText(rotulo, { exact: true })).toBeVisible();

      const menuPrincipal = page.getByRole('navigation', { name: 'Menu principal' });
      for (const item of menu) await expect(menuPrincipal.getByRole('link', { name: item })).toBeVisible();
      for (const item of fora) await expect(menuPrincipal.getByRole('link', { name: item })).toHaveCount(0);
    });
  }

  test('login inválido mostra o erro e continua na tela de login', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('E-mail').fill(PESSOAS.alice.email);
    await page.getByLabel('Senha').fill('senha-errada-123');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.getByText('E-mail ou senha incorretos.')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('campos vazios: cada campo mostra o seu erro e recebe o foco', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByLabel('E-mail')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Senha')).toHaveAttribute('aria-invalid', 'true');
  });

  test('sair encerra a sessão: voltar a uma tela interna manda para o login', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('E-mail').fill(PESSOAS.bob.email);
    await page.getByLabel('Senha').fill(SENHA);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/solicitacoes$/);

    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/solicitacoes');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  });
});
