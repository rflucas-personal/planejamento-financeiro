import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard, createDebtor } from './helpers.js';

test('edita lançamento já inserido: corrige dados, reclassifica e sincroniza reembolsável', async ({ page }) => {
  await openApp(page);
  await createCard(page);
  await createDebtor(page, 'Ateliê Exemplo');
  await gotoRoute(page, 'mes');

  // Orçamentos para conferir a reclassificação.
  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await page.locator('#budget-cat-mercado').fill('500,00');
  await page.locator('#budget-cat-casa').fill('200,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Cria uma despesa PIX em Mercado.
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Compra original');
  await page.locator('#entry-amount').fill('100,00');
  await page.locator('#entry-date').fill('2026-08-10');
  await page.locator('#entry-method').selectOption('pix');
  await page.locator('#entry-category').selectOption('cat-mercado');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('.budget-row', { hasText: 'Mercado' }).first()).toContainText('R$ 100,00');

  // Edita pela tela Mês: descrição, valor, data e categoria.
  await page.getByRole('button', { name: 'Editar lançamento Compra original' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Editar lançamento');
  await expect(page.locator('#dialog-submit')).toHaveText('Salvar alterações');
  await expect(page.locator('#entry-description')).toHaveValue('Compra original');
  await expect(page.locator('#entry-amount')).toHaveValue('100,00');
  await expect(page.locator('#entry-date')).toHaveValue('2026-08-10');
  await expect(page.locator('#entry-method')).toHaveValue('pix');
  await expect(page.locator('#entry-category')).toHaveValue('cat-mercado');

  await page.locator('#entry-description').fill('Mercado corrigido');
  await page.locator('#entry-amount').fill('120,00');
  await page.locator('#entry-date').fill('2026-08-15');
  await page.locator('#entry-category').selectOption('cat-casa');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(page.locator('section[aria-labelledby="entries-title"]')).toContainText('Mercado corrigido');
  await expect(page.locator('section[aria-labelledby="entries-title"]')).not.toContainText('Compra original');
  await expect(page.locator('.budget-row', { hasText: 'Casa' }).first()).toContainText('R$ 120,00');
  await expect(page.locator('.summary-realized')).toContainText('R$ 120,00');

  // Edita pela tela Lançamentos e marca como reembolsável.
  await gotoRoute(page, 'lancamentos');
  await expect(page.locator('section[aria-labelledby="all-entries-title"]')).toContainText('Mercado corrigido');
  await page.getByRole('button', { name: 'Editar lançamento Mercado corrigido' }).click();
  await expect(page.locator('#entry-date')).toHaveValue('2026-08-15');
  await expect(page.locator('#entry-category')).toHaveValue('cat-casa');
  await page.locator('#entry-reimbursable').check();
  await expect(page.locator('[data-field="debtor"]')).toBeVisible();
  await page.locator('#entry-debtor').selectOption({ label: 'Ateliê Exemplo' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const receivables = page.locator('[data-testid="receivables-section"]');
  await expect(receivables).toContainText('Mercado corrigido');
  await expect(page.locator('[data-testid="receivables-open-total"]')).toHaveText('R$ 120,00');
  const row = page.locator('section[aria-labelledby="all-entries-title"] tr', { hasText: 'Mercado corrigido' });
  await expect(row).toContainText('Reembolsável');
  await expect(row).toContainText('Ateliê Exemplo');

  // Desmarca reembolsável: recebível em aberto é removido e o gasto volta ao orçamento.
  await row.getByRole('button', { name: 'Editar lançamento Mercado corrigido' }).click();
  await expect(page.locator('#entry-reimbursable')).toBeChecked();
  await page.locator('#entry-reimbursable').uncheck();
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  const receivablesEmpty = page.locator('section[aria-labelledby="receivables-title"]');
  await expect(receivablesEmpty).toContainText('Nenhum valor a receber');
  await expect(receivablesEmpty).not.toContainText('Mercado corrigido');
  await expect(page.locator('section[aria-labelledby="all-entries-title"] tbody tr').first()).not.toContainText('Reembolsável');

  // Erro de valor fica no diálogo de edição e não altera o lançamento.
  await page.getByRole('button', { name: 'Editar lançamento Mercado corrigido' }).click();
  await page.locator('#entry-amount').fill('0');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#dialog-error')).toContainText('não pode ser zero');
  await expect(page.locator('#app-dialog')).toBeVisible();
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
});

test('edita lançamento de cartão mudando a fatura de competência', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão Teste');
  await gotoRoute(page, 'mes');

  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Compra no cartão');
  await page.locator('#entry-amount').fill('50,00');
  await page.locator('#entry-date').fill('2026-08-10');
  await expect(page.locator('#entry-method')).toHaveValue('card');
  await page.locator('#entry-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#entry-invoice-month').fill('2026-08');
  await page.locator('#entry-category').selectOption('cat-casa');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('section[aria-labelledby="entries-title"]')).toContainText('Compra no cartão');

  await page.getByRole('button', { name: 'Editar lançamento Compra no cartão' }).click();
  await expect(page.locator('#entry-method')).toHaveValue('card');
  await expect(page.locator('#entry-invoice-month')).toHaveValue('2026-08');
  await page.locator('#entry-amount').fill('60,00');
  await page.locator('#entry-invoice-month').fill('2026-09');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Saiu de agosto e entrou em setembro com o valor corrigido.
  await expect(page.locator('section[aria-labelledby="entries-title"]')).not.toContainText('Compra no cartão');
  await expect(page.locator('section[aria-labelledby="entries-title"]')).toContainText('Nenhum movimento neste mês');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const entries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(entries).toContainText('Compra no cartão');
  await expect(entries).toContainText('R$ 60,00');
  await expect(entries).toContainText('Cartão Teste');
});
