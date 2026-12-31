import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard, createDebtor } from './helpers.js';

test('edita lançamento inline na tabela: corrige dados, reclassifica e sincroniza reembolsável', async ({ page }) => {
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

  // Edita inline pela tela Mês: descrição, valor, data e categoria.
  await page.getByRole('button', { name: 'Editar na tabela Compra original' }).click();
  const editRow = page.locator('tr.inline-edit-row');
  await expect(editRow).toBeVisible();
  await expect(editRow.locator('[data-inline-field="description"]')).toHaveValue('Compra original');
  await expect(editRow.locator('[data-inline-field="amount"]')).toHaveValue('100,00');
  await expect(editRow.locator('[data-inline-field="date"]')).toHaveValue('2026-08-10');
  await expect(editRow.locator('[data-inline-field="categoryId"]')).toHaveValue('cat-mercado');

  await editRow.locator('[data-inline-field="description"]').fill('Mercado corrigido');
  await editRow.locator('[data-inline-field="amount"]').fill('120,00');
  await editRow.locator('[data-inline-field="date"]').fill('2026-08-15');
  await editRow.locator('[data-inline-field="categoryId"]').selectOption('cat-casa');
  await editRow.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.locator('tr.inline-edit-row')).toHaveCount(0);
  await waitSaved(page);

  await expect(page.locator('section[aria-labelledby="entries-title"]')).toContainText('Mercado corrigido');
  await expect(page.locator('section[aria-labelledby="entries-title"]')).not.toContainText('Compra original');
  await expect(page.locator('.budget-row', { hasText: 'Casa' }).first()).toContainText('R$ 120,00');
  await expect(page.locator('.summary-realized')).toContainText('R$ 120,00');

  // Edita inline pela tela Lançamentos e marca como reembolsável.
  await gotoRoute(page, 'lancamentos');
  await expect(page.locator('section[aria-labelledby="all-entries-title"]')).toContainText('Mercado corrigido');
  await page.getByRole('button', { name: 'Editar na tabela Mercado corrigido' }).click();
  const entriesEditRow = page.locator('tr.inline-edit-row');
  await expect(entriesEditRow.locator('[data-inline-field="date"]')).toHaveValue('2026-08-15');
  await expect(entriesEditRow.locator('[data-inline-field="categoryId"]')).toHaveValue('cat-casa');
  await entriesEditRow.locator('[data-inline-field="reimbursable"]').check();
  const debtorSelect = entriesEditRow.locator('[data-inline-field="debtorId"]');
  await expect(debtorSelect).toBeVisible();
  await debtorSelect.selectOption({ label: 'Ateliê Exemplo' });
  await entriesEditRow.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.locator('tr.inline-edit-row')).toHaveCount(0);
  await waitSaved(page);

  const receivables = page.locator('[data-testid="receivables-section"]');
  await expect(receivables).toContainText('Mercado corrigido');
  await expect(page.locator('[data-testid="receivables-open-total"]')).toHaveText('R$ 120,00');
  const row = page.locator('section[aria-labelledby="all-entries-title"] tbody tr', { hasText: 'Mercado corrigido' });
  await expect(row).toContainText('Reembolsável');
  await expect(row).toContainText('Ateliê Exemplo');

  // Desmarca reembolsável inline: recebível em aberto é removido e o gasto volta ao orçamento.
  await page.getByRole('button', { name: 'Editar na tabela Mercado corrigido' }).click();
  const editRow2 = page.locator('tr.inline-edit-row');
  await expect(editRow2.locator('[data-inline-field="reimbursable"]')).toBeChecked();
  await editRow2.locator('[data-inline-field="reimbursable"]').uncheck();
  await expect(editRow2.locator('[data-inline-field="debtorId"]')).toBeHidden();
  await editRow2.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.locator('tr.inline-edit-row')).toHaveCount(0);
  await waitSaved(page);
  const receivablesEmpty = page.locator('section[aria-labelledby="receivables-title"]');
  await expect(receivablesEmpty).toContainText('Nenhum valor a receber');
  await expect(receivablesEmpty).not.toContainText('Mercado corrigido');
  await expect(page.locator('section[aria-labelledby="all-entries-title"] tbody tr').first()).not.toContainText('Reembolsável');

  // Erro de valor fica em toast e não altera o lançamento; Cancelar sai da edição inline.
  await page.getByRole('button', { name: 'Editar na tabela Mercado corrigido' }).click();
  const editRow3 = page.locator('tr.inline-edit-row');
  await editRow3.locator('[data-inline-field="amount"]').fill('0');
  await editRow3.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.locator('#toast-region')).toContainText('não pode ser zero');
  await expect(page.locator('tr.inline-edit-row')).toBeVisible();
  await editRow3.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.locator('tr.inline-edit-row')).toHaveCount(0);
  await expect(row).toContainText('R$ 120,00');

  // "Mais opções" abre o diálogo completo a partir da edição inline.
  await page.getByRole('button', { name: 'Editar na tabela Mercado corrigido' }).click();
  await page.locator('tr.inline-edit-row').getByRole('button', { name: 'Mais opções' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Editar lançamento');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
});

test('edita lançamento de cartão pelo diálogo completo mudando a fatura de competência', async ({ page }) => {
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

  await page.getByRole('button', { name: 'Editar na tabela Compra no cartão' }).click();
  await page.locator('tr.inline-edit-row').getByRole('button', { name: 'Mais opções' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Editar lançamento');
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

test.describe('edição inline no celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('linha de edição inline cabe na tela sem rolagem horizontal', async ({ page }) => {
    await openApp(page, '#/lancamentos');
    await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
    await page.locator('#entry-description').fill('Compra celular');
    await page.locator('#entry-amount').fill('45,00');
    await page.locator('#entry-date').fill('2026-08-10');
    await page.locator('#entry-method').selectOption('pix');
    await page.locator('#entry-category').selectOption('cat-mercado');
    await page.locator('#dialog-submit').click();
    await expect(page.locator('#app-dialog')).toBeHidden();
    await waitSaved(page);

    await page.getByRole('button', { name: 'Editar na tabela Compra celular' }).click();
    const editRow = page.locator('tr.inline-edit-row');
    await expect(editRow).toBeVisible();
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    await editRow.locator('[data-inline-field="categoryId"]').selectOption('cat-casa');
    await editRow.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page.locator('tr.inline-edit-row')).toHaveCount(0);
    await waitSaved(page);
    await expect(page.locator('section[aria-labelledby="all-entries-title"] tbody tr').first()).toContainText('Casa');
  });
});
