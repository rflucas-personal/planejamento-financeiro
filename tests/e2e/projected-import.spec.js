import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard } from './helpers.js';

test('parcelas e recorrências automáticas entram no realizado; importação futura vincula e não duplica', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão Teste');
  await gotoRoute(page, 'compromissos');

  // Compra parcelada: 3x de R$ 100,00 na categoria Casa, primeira fatura agosto.
  await page.getByRole('button', { name: /Nova compra parcelada/ }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova compra parcelada');
  await page.locator('#purchase-description').fill('Loja Parcelada');
  await page.locator('#purchase-total').fill('300,00');
  await page.locator('#purchase-count').fill('3');
  await page.locator('#purchase-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#purchase-category').selectOption('cat-casa');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Recorrência no cartão: Streaming Teste R$ 29,90 na categoria Lazer, todo dia 10.
  await page.getByRole('button', { name: 'Nova recorrência' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova recorrência');
  await page.locator('#recurring-description').fill('Streaming Teste');
  await page.locator('#recurring-amount').fill('29,90');
  await page.locator('#recurring-category').selectOption('cat-lazer');
  await page.locator('#recurring-method').selectOption('card');
  await page.locator('#recurring-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#recurring-day').fill('10');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Setembro já mostra os dois como movimentações realizadas automáticas.
  await gotoRoute(page, 'mes');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const septEntries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(septEntries.locator('[data-testid="auto-entry"]')).toHaveCount(2);
  await expect(septEntries).toContainText('Loja Parcelada (2/3)');
  await expect(septEntries).toContainText('Streaming Teste');
  await expect(septEntries).toContainText('Automático');
  await expect(septEntries).toContainText('Casa');
  await expect(septEntries).toContainText('Lazer');
  await expect(page.locator('[data-testid="summary-budgets-auto"]')).toContainText('R$ 129,90');
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 129,90');
  await expect(septEntries.getByRole('button', { name: 'Lançar' })).toHaveCount(0);
  await expect(page.locator('section[aria-labelledby="budgets-title"] .budget-row', { hasText: 'Casa' })).toContainText('R$ 100,00');

  // Também aparecem em Lançamentos ao filtrar setembro.
  await gotoRoute(page, 'lancamentos');
  await page.locator('#entries-month').selectOption('2026-09');
  await page.locator('#entries-filter').getByRole('button', { name: 'Filtrar', exact: true }).click();
  const movements = page.locator('section[aria-labelledby="all-entries-title"]');
  await expect(movements.locator('[data-testid="auto-entry"]')).toHaveCount(2);
  await expect(movements).toContainText('Loja Parcelada (2/3)');
  await expect(movements).toContainText('Streaming Teste');
  await expect(movements).toContainText('Automático');

  // Fatura de setembro traz a mesma parcela e a mesma recorrência; os lançamentos
  // reais substituem as ocorrências automáticas, sem duplicar, mantendo a categoria.
  await gotoRoute(page, 'importar');
  const septCsv = `data,descricao,valor_centavos,parcela,parcelas
2026-08-10,Streaming Teste,-2990,,
2026-08-15,Loja Parcelada 02/03,-10000,2,3`;
  await page.locator('#import-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#import-month').fill('2026-09');
  await page.locator('#import-text').fill(septCsv);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  const preview = page.locator('[data-testid="import-preview"]');
  await expect(preview).toContainText('Vincula à recorrência "Streaming Teste"');
  await expect(preview).toContainText('Vincula à compra "Loja Parcelada" (2/3)');
  await expect(page.locator('[data-import-line="2"][data-import-field="categoryId"]')).toHaveValue('cat-lazer');
  await expect(page.locator('[data-import-line="3"][data-import-field="categoryId"]')).toHaveValue('cat-casa');
  await page.locator('[data-testid="import-confirm"]').click();
  await expect(preview).toHaveCount(0);
  await waitSaved(page);

  await gotoRoute(page, 'mes');
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const afterImport = page.locator('section[aria-labelledby="entries-title"]');
  await expect(afterImport.locator('[data-testid="auto-entry"]')).toHaveCount(0);
  await expect(afterImport.locator('tbody tr')).toHaveCount(2);
  await expect(afterImport).toContainText('Loja Parcelada 02/03');
  await expect(afterImport).toContainText('Streaming Teste');
  const purchaseRow = afterImport.locator('tbody tr', { hasText: 'Loja Parcelada 02/03' });
  const streamingRow = afterImport.locator('tbody tr', { hasText: 'Streaming Teste' });
  await expect(purchaseRow).toContainText('Casa');
  await expect(streamingRow).toContainText('Lazer');
  await expect(streamingRow).not.toContainText('Automático');

  // Outro arquivo com datas diferentes, mas mesma parcela/recorrência: identifica
  // como a mesma movimentação, com a categoria existente, e não importa de novo.
  await gotoRoute(page, 'importar');
  const changedDatesCsv = `data,descricao,valor_centavos,parcela,parcelas
2026-08-11,Streaming Teste,-2990,,
2026-08-16,Loja Parcelada 02/03,-10000,2,3`;
  await page.locator('#import-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#import-month').fill('2026-09');
  await page.locator('#import-text').fill(changedDatesCsv);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  await expect(page.locator('[data-testid="import-nothing-new"]')).toBeVisible();
  await expect(preview).toContainText('mesma movimentação');
  await expect(preview).toContainText('Lazer');
  await expect(preview).toContainText('Casa');
});

test('importar recorrência com valor diferente atualiza só aquele mês', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão Teste');
  await gotoRoute(page, 'compromissos');
  await page.getByRole('button', { name: 'Nova recorrência' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova recorrência');
  await page.locator('#recurring-description').fill('Luz (BMB*LIGHT)');
  await page.locator('#recurring-amount').fill('840,41');
  await page.locator('#recurring-category').selectOption('cat-casa');
  await page.locator('#recurring-method').selectOption('card');
  await page.locator('#recurring-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#recurring-day').fill('18');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await gotoRoute(page, 'importar');
  await page.locator('#import-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#import-month').fill('2026-09');
  await page.locator('#import-text').fill('data,descricao,valor_centavos,parcela,parcelas\n2026-08-18,BMB*LIGHT,-95000,,\n');
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  const preview = page.locator('[data-testid="import-preview"]');
  await expect(preview).toContainText('Vincula à recorrência "Luz (BMB*LIGHT)"');
  await page.locator('[data-testid="import-confirm"]').click();
  await expect(preview).toHaveCount(0);
  await waitSaved(page);

  await gotoRoute(page, 'mes');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const entries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(entries.locator('tbody tr')).toHaveCount(1);
  await expect(entries).toContainText('BMB*LIGHT');
  await expect(entries).toContainText('R$ 950,00');
  await expect(entries).toContainText('Recorrente');
  await expect(entries.locator('[data-testid="auto-entry"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 950,00');
  await expect(page.locator('.budget-row', { hasText: 'Casa' }).first()).toContainText('R$ 950,00');

  // No mês seguinte, sem importação, a recorrência volta ao valor base.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Outubro de 2026');
  await expect(entries.locator('[data-testid="auto-entry"]')).toHaveCount(1);
  await expect(entries).toContainText('Luz (BMB*LIGHT)');
  await expect(entries).toContainText('R$ 840,41');
});
