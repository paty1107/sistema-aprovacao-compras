import { concluirPelaApi, criarAte, tituloUnico } from '../support/dados';
import { comoPessoa, expect, test } from '../support/fixtures';

// Departamento "Painel" (Pedro e Paula): só este teste cria dados ali, então os totais são previsíveis mesmo com a suíte em paralelo.
const QUEM = { solicitante: 'pedro', gestor: 'paula' } as const;

test('painel: a barra e o card abrem a lista já filtrada, com o mesmo total, e o período fica na URL', async ({ browser }) => {
  await concluirPelaApi(QUEM, tituloUnico('Painel concluída 1'), '1200.00');
  await concluirPelaApi(QUEM, tituloUnico('Painel concluída 2'), '3000.00');
  await criarAte('COTACAO', tituloUnico('Painel em cotação'), undefined, QUEM);

  const { page, context } = await comoPessoa(browser, 'paula');
  await page.goto('/painel');
  await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible();

  // Os números do cartão e do gráfico vêm da mesma API; o que vale conferir é o que a lista mostra depois do clique.
  const grafico = page.getByRole('region', { name: 'Solicitações por etapa' });
  await grafico.getByRole('button', { name: 'Ver como tabela' }).click();
  const linhas = grafico.getByRole('row');
  const linhaConcluida = linhas.filter({ hasText: 'Concluída' });
  const totalNaTabela = Number((await linhaConcluida.getByRole('cell').nth(1).innerText()).replace(/\D/g, ''));
  expect(totalNaTabela).toBeGreaterThanOrEqual(2); // em nova tentativa (retry) o teste cria mais duas: por isso o total esperado vem da tela, não de um número fixo
  // Barras com valor zero não desenham retângulo: a posição da barra "Concluída" conta só as etapas com solicitações antes dela.
  const dados = (await linhas.allInnerTexts()).slice(1).map((t) => ({ etapa: t.split('\t')[0] ?? '', total: Number((t.split('\t')[1] ?? '').replace(/\D/g, '')) }));
  const ordem = dados.filter((d) => d.total > 0).findIndex((d) => d.etapa.includes('Concluída'));
  expect(ordem).toBeGreaterThanOrEqual(0);
  await grafico.getByRole('button', { name: 'Ver como gráfico' }).click();

  // O clique na barra (SVG do Recharts não tem papel acessível por barra; o gráfico todo é role="img").
  await grafico.getByRole('img', { name: /Solicitações por etapa/ }).locator('.recharts-bar-rectangle').nth(ordem).click();

  await expect(page).toHaveURL(/\/solicitacoes\?.*etapa=CONCLUIDA/);
  await expect(page).toHaveURL(/de=\d{4}-\d{2}-\d{2}&ate=\d{4}-\d{2}-\d{2}/);
  await expect(page.getByRole('heading', { level: 1, name: 'Solicitações' })).toBeVisible();
  await expect(page.getByText(new RegExp(`de\\s*${totalNaTabela}\\s*resultados`))).toBeVisible(); // o mesmo total do gráfico
  await expect(page.getByText('Painel concluída 1', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Painel em cotação')).toHaveCount(0);

  // Período na URL: o atalho muda a URL e o card leva à lista com o mesmo total (neste departamento, as duas concluídas).
  await page.goto('/painel');
  await page.getByRole('link', { name: 'Últimos 90 dias' }).click();
  await expect(page).toHaveURL(/periodo=90d/);
  await expect(page.getByRole('link', { name: 'Últimos 90 dias' })).toHaveAttribute('aria-current', 'true');
  await page.getByRole('link', { name: /Valor aprovado/ }).click();
  await expect(page).toHaveURL(/\/solicitacoes\?.*etapa=CONCLUIDA/);
  await expect(page.getByText(new RegExp(`de\\s*${totalNaTabela}\\s*resultados`))).toBeVisible();
  await context.close();
});
