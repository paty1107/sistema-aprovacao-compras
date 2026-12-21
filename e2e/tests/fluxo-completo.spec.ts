import { readFileSync } from 'node:fs';
import { type Page } from '@playwright/test';
import { tituloUnico } from '../support/dados';
import { comoPessoa, expect, test } from '../support/fixtures';

// PDF mínimo e válido gerado aqui mesmo: o teste não depende de nenhum arquivo fora do Git (a pasta exemplos/ não é versionada).
const PDF = {
  name: 'exemplo-solicitacao-3.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
      '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n' +
      'trailer<</Root 1 0 R/Size 4>>\n%%EOF\n',
  ),
};

async function preencherItem(page: Page, posicao: number, descricao: string, quantidade: string, valor: string) {
  const item = page.getByRole('list', { name: 'Itens da solicitação' }).getByRole('listitem').nth(posicao);
  await item.getByLabel('Descrição').fill(descricao);
  await item.getByLabel('Quantidade').fill(quantidade);
  await item.getByLabel('Valor unitário (R$)').fill(valor);
}

test('fluxo completo: Alice cria e envia, Bob aprova, Carol cota, Dan aprova, e a solicitação é concluída', async ({ browser }) => {
  test.setTimeout(120_000); // cinco pessoas, várias telas: é o teste mais longo da suíte
  const titulo = tituloUnico('Notebooks para o time');
  const alice = await comoPessoa(browser, 'alice');
  const bob = await comoPessoa(browser, 'bob');
  const carol = await comoPessoa(browser, 'carol');
  const dan = await comoPessoa(browser, 'dan');
  let id = '';

  await test.step('Alice cria a solicitação com 2 itens e 1 anexo PDF e envia para aprovação', async () => {
    const { page } = alice;
    await page.goto('/solicitacoes/nova');
    await page.getByLabel('Título').fill(titulo);
    await page.getByLabel('Justificativa').fill('Substituir equipamentos antigos que atrasam o time de desenvolvimento.');
    await preencherItem(page, 0, 'Notebook 14 polegadas', '2', '4000,00');
    await page.getByRole('button', { name: 'Adicionar item' }).click();
    await preencherItem(page, 1, 'Mouse sem fio', '5', '100,00');
    await page.getByLabel('Selecionar arquivos para anexar').setInputFiles(PDF);
    await expect(page.getByRole('button', { name: /Remover exemplo-solicitacao-3/ })).toBeVisible();

    await page.getByRole('button', { name: 'Salvar e enviar para aprovação' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, enviar' }).click();

    await expect(page).toHaveURL(/\/solicitacoes\/[0-9a-f-]{36}(\?.*)?$/);
    id = new URL(page.url()).pathname.split('/').pop()!;
    await expect(page.getByRole('heading', { level: 1, name: new RegExp(titulo) })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Aprovação do gestor');
    await expect(page.getByRole('region', { name: 'Anexos' }).getByRole('link', { name: /Baixar.*exemplo-solicitacao-3\.pdf/ })).toBeVisible();
    const itens = page.getByRole('region', { name: 'Itens' }).getByRole('table');
    await expect(itens).toContainText('Notebook 14 polegadas');
    await expect(itens).toContainText('Mouse sem fio');
    await expect(itens).toContainText('R$ 8.500,00'); // 2 × 4.000 + 5 × 100
  });

  await test.step('Bob (gestor do departamento) aprova', async () => {
    const { page } = bob;
    await page.goto(`/solicitacoes/${id}`);
    await page.getByRole('group', { name: 'Ações da solicitação' }).getByRole('button', { name: 'Aprovar', exact: true }).click();
    await expect(page.getByText('Solicitação aprovada e enviada para cotação.')).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Cotação');
  });

  await test.step('Carol cadastra 3 cotações e seleciona uma acima do limite de dispensa', async () => {
    const { page } = carol;
    await page.goto(`/solicitacoes/${id}`);
    const cotacoes: [string, string, string][] = [
      ['Fornecedor A', '7.900,00', '10'],
      ['Fornecedor B', '6.500,00', '7'],
      ['Fornecedor C', '8.200,00', '5'],
    ];
    for (const [fornecedor, valor, prazo] of cotacoes) {
      await page.getByRole('button', { name: 'Adicionar cotação' }).click();
      const dialogo = page.getByRole('dialog');
      await dialogo.getByLabel('Fornecedor').fill(fornecedor);
      await dialogo.getByLabel('Valor total (R$)').fill(valor);
      await dialogo.getByLabel('Prazo de entrega (dias)').fill(prazo);
      await dialogo.getByRole('button', { name: 'Adicionar', exact: true }).click();
      await expect(dialogo).toBeHidden();
      await expect(page.getByRole('region', { name: 'Cotações' })).toContainText(fornecedor);
    }

    await page.getByRole('button', { name: 'Selecionar Fornecedor B como vencedora' }).click();
    await expect(page.getByText('Cotação de Fornecedor B selecionada.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Cotações' }).getByLabel('Fornecedor B (cotação selecionada)')).toBeVisible();

    await page.getByRole('button', { name: 'Encaminhar ao financeiro' }).click();
    const confirmacao = page.getByRole('alertdialog');
    await expect(confirmacao).toContainText('R$ 6.500,00');
    await expect(confirmacao).toContainText('acima do limite');
    await confirmacao.getByRole('button', { name: 'Sim, encaminhar' }).click();
    await expect(page.getByText('Solicitação encaminhada ao financeiro.')).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Aprovação financeira');
  });

  await test.step('Dan (financeiro) aprova e a solicitação fica concluída', async () => {
    const { page } = dan;
    await page.goto(`/solicitacoes/${id}`);
    await page.getByRole('button', { name: 'Aprovar (financeiro)' }).click();
    await expect(page.getByText('Solicitação aprovada pelo financeiro e concluída.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Ações da solicitação' })).toHaveCount(0);
  });

  await test.step('o histórico registra cada passo, com quem fez e a cotação vencedora', async () => {
    const { page } = alice;
    await page.goto(`/solicitacoes/${id}`);
    const historico = page.getByRole('region', { name: 'Histórico' });
    for (const trecho of ['Solicitação criada', 'Alice Souza', 'Bob Lima', 'Carol Dias', 'Dan Rocha', 'Fornecedor B', 'R$ 6.500,00'])
      await expect(historico).toContainText(trecho);
    await expect(historico.getByRole('listitem')).toHaveCount(5); // criada, enviada, aprovada, encaminhada, concluída
    await expect(page.getByRole('main')).toContainText('Concluída');
  });

  await test.step('o PDF da solicitação é baixado', async () => {
    const { page } = alice;
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Baixar PDF' }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    const caminho = await download.path();
    expect(readFileSync(caminho).subarray(0, 5).toString()).toBe('%PDF-');
  });

  await Promise.all([alice, bob, carol, dan].map((s) => s.context.close()));
});
