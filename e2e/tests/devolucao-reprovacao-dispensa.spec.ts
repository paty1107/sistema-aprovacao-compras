import { cadastrarCotacao, criarAte, entrarNaApi, selecionarCotacao, tituloUnico, transicionar } from '../support/dados';
import { comoPessoa, expect, test } from '../support/fixtures';

const barraDeAcoes = (page: import('@playwright/test').Page) => page.getByRole('group', { name: 'Ações da solicitação' });

test('devolução: Bob devolve com comentário; Alice vê o aviso, edita e reenvia', async ({ browser }) => {
  const sol = await criarAte('APROVACAO_GESTOR', tituloUnico('Cadeiras ergonômicas'));
  const bob = await comoPessoa(browser, 'bob');
  const alice = await comoPessoa(browser, 'alice');

  await bob.page.goto(`/solicitacoes/${sol.id}`);
  await barraDeAcoes(bob.page).getByRole('button', { name: 'Devolver para ajuste' }).click();
  const dialogo = bob.page.getByRole('dialog');
  await dialogo.getByRole('button', { name: 'Devolver' }).click(); // sem comentário: o diálogo cobra o campo
  await expect(dialogo.getByRole('alert')).toBeVisible();
  await dialogo.getByLabel('O que precisa ser ajustado?').fill('Detalhe a marca e o modelo das cadeiras.');
  await dialogo.getByRole('button', { name: 'Devolver' }).click();
  await expect(bob.page.getByText('Solicitação devolvida ao solicitante para ajuste.')).toBeVisible();

  await alice.page.goto(`/solicitacoes/${sol.id}`);
  const aviso = alice.page.getByRole('complementary', { name: /Devolvida por Bob Lima/ });
  await expect(aviso).toContainText('Devolvida por Bob Lima');
  await expect(aviso).toContainText('Detalhe a marca e o modelo das cadeiras.');

  await alice.page.getByRole('link', { name: 'Editar' }).click();
  await expect(alice.page).toHaveURL(new RegExp(`/solicitacoes/${sol.id}/editar`));
  await alice.page.getByLabel('Justificativa').fill('Modelo definido: cadeira com ajuste lombar, marca Ergo, para toda a equipe.');
  await alice.page.getByRole('button', { name: 'Salvar e enviar para aprovação' }).click();
  await alice.page.getByRole('alertdialog').getByRole('button', { name: 'Sim, enviar' }).click();

  await expect(alice.page).toHaveURL(new RegExp(`/solicitacoes/${sol.id}(\\?.*)?$`)); // sai do /editar (o ?aviso= pode já ter sido limpo da URL)
  await expect(alice.page.getByRole('main')).toContainText('Aprovação do gestor');
  await expect(aviso).toHaveCount(0); // o aviso de devolução some depois do reenvio
  await Promise.all([bob, alice].map((s) => s.context.close()));
});

test('reprovação pelo financeiro exige motivo e o registra no histórico', async ({ browser }) => {
  const sol = await criarAte('COTACAO', tituloUnico('Licenças de software'));
  const carol = await entrarNaApi('carol');
  const cot = await cadastrarCotacao(carol, sol.id, 'Fornecedor Caro', '9000.00');
  await selecionarCotacao(carol, sol.id, cot.id);
  await transicionar(carol, sol.id, 'AVANCAR_COTACAO');
  await carol.contexto.dispose();

  const { page, context } = await comoPessoa(browser, 'dan');
  await page.goto(`/solicitacoes/${sol.id}`);
  await barraDeAcoes(page).getByRole('button', { name: 'Reprovar (financeiro)' }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByRole('button', { name: 'Reprovar', exact: true }).click(); // sem motivo
  await expect(dialogo.getByRole('alert')).toBeVisible();
  await dialogo.getByLabel('Motivo da reprovação').fill('Orçamento do trimestre esgotado para este tipo de compra.');
  await dialogo.getByRole('button', { name: 'Reprovar', exact: true }).click();

  await expect(page.getByText('Solicitação reprovada pelo financeiro.')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Reprovada');
  await expect(page.getByRole('region', { name: 'Histórico' })).toContainText('Orçamento do trimestre esgotado para este tipo de compra.');
  await expect(barraDeAcoes(page)).toHaveCount(0);
  await context.close();
});

test('dispensa: cotação até o limite conclui sem passar pelo financeiro', async ({ browser }) => {
  const sol = await criarAte('COTACAO', tituloUnico('Material de escritório'));
  const { page, context } = await comoPessoa(browser, 'carol');
  await page.goto(`/solicitacoes/${sol.id}`);

  await page.getByRole('button', { name: 'Adicionar cotação' }).click();
  const formulario = page.getByRole('dialog');
  await formulario.getByLabel('Fornecedor').fill('Papelaria Central');
  await formulario.getByLabel('Valor total (R$)').fill('5.000,00'); // exatamente o limite: ainda dispensa (até o limite, inclusive)
  await formulario.getByLabel('Prazo de entrega (dias)').fill('3');
  await formulario.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(formulario).toBeHidden();
  await page.getByRole('button', { name: 'Selecionar Papelaria Central como vencedora' }).click();
  await expect(page.getByText('Cotação de Papelaria Central selecionada.')).toBeVisible();

  await page.getByRole('button', { name: 'Concluir (dispensa de aprovação financeira)' }).click();
  const confirmacao = page.getByRole('alertdialog');
  await expect(confirmacao).toContainText('a solicitação será concluída');
  await confirmacao.getByRole('button', { name: 'Sim, concluir' }).click();

  await expect(page.getByText('Solicitação concluída (abaixo do limite de dispensa do financeiro).')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Concluída');
  const historico = page.getByRole('region', { name: 'Histórico' });
  await expect(historico).toContainText('Concluída por dispensa');
  await expect(historico).not.toContainText('Aprovação financeira');
  await context.close();
});
