import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard } from './helpers.js';

test('editar categoria de uma parcela propagada para toda a compra parcelada e previsões', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão Teste');
  await gotoRoute(page, 'compromissos');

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

  await gotoRoute(page, 'mes');
  const entries = page.locator('section[aria-labelledby="entries-title"]');

  // Lança a 1/3 em agosto (categoria Casa).
  await entries.locator('[data-testid="projected-entry"]', { hasText: 'Loja Parcelada (1/3)' })
    .getByRole('button', { name: 'Lançar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Lançar parcela');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(entries.locator('tbody tr', { hasText: 'Loja Parcelada (1/3)' })).toContainText('Casa');

  // Lança a 2/3 em setembro (Casa) e depois reclassifica essa parcela para Lazer.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  await entries.locator('[data-testid="projected-entry"]', { hasText: 'Loja Parcelada (2/3)' })
    .getByRole('button', { name: 'Lançar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Lançar parcela');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await page.getByRole('button', { name: 'Editar na tabela Loja Parcelada (2/3)' }).click();
  const editRow = page.locator('tr.inline-edit-row');
  await editRow.locator('[data-inline-field="categoryId"]').selectOption('cat-lazer');
  await editRow.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.locator('tr.inline-edit-row')).toHaveCount(0);
  await waitSaved(page);
  await expect(entries.locator('tbody tr', { hasText: 'Loja Parcelada (2/3)' })).toContainText('Lazer');

  // A 1/3 em agosto já mudou para Lazer.
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  await expect(entries.locator('tbody tr', { hasText: 'Loja Parcelada (1/3)' })).toContainText('Lazer');

  // A 3/3 prevista em outubro também já aparece como Lazer.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Outubro de 2026');
  const future = entries.locator('[data-testid="projected-entry"]', { hasText: 'Loja Parcelada (3/3)' });
  await expect(future).toBeVisible();
  await expect(future).toContainText('Lazer');

  // A compra parcelada em Compromissos também foi atualizada.
  await gotoRoute(page, 'compromissos');
  await expect(page.locator('[data-testid="purchase-card"]', { hasText: 'Loja Parcelada' })).toContainText('Lazer');
});
