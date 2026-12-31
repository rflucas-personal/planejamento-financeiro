import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard } from './helpers.js';

test('editar categoria de uma parcela propaga para a compra parcelada e para as ocorrências automáticas', async ({ page }) => {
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

  // Importa a 2/3 de setembro para ter um lançamento real editável vinculado à compra.
  await gotoRoute(page, 'importar');
  await page.locator('#import-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#import-month').fill('2026-09');
  await page.locator('#import-text').fill('data,descricao,valor_centavos,parcela,parcelas\n2026-08-15,Loja Parcelada 02/03,-10000,2,3\n');
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  const preview = page.locator('[data-testid="import-preview"]');
  await expect(preview).toContainText('Vincula à compra "Loja Parcelada" (2/3)');
  await page.locator('[data-testid="import-confirm"]').click();
  await expect(preview).toHaveCount(0);
  await waitSaved(page);

  // Em setembro, edita a categoria da parcela real 2/3 para Lazer.
  await gotoRoute(page, 'mes');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const entries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(entries.locator('tbody tr', { hasText: 'Loja Parcelada 02/03' })).toContainText('Casa');
  await page.getByRole('button', { name: 'Editar na tabela Loja Parcelada 02/03' }).click();
  const editRow = page.locator('tr.inline-edit-row');
  await editRow.locator('[data-inline-field="categoryId"]').selectOption('cat-lazer');
  await editRow.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.locator('tr.inline-edit-row')).toHaveCount(0);
  await waitSaved(page);
  await expect(entries.locator('tbody tr', { hasText: 'Loja Parcelada 02/03' })).toContainText('Lazer');

  // A ocorrência automática 1/3 em agosto já mudou para Lazer.
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  const augAuto = entries.locator('[data-testid="auto-entry"]', { hasText: 'Loja Parcelada (1/3)' });
  await expect(augAuto).toBeVisible();
  await expect(augAuto).toContainText('Lazer');

  // A ocorrência automática 3/3 em outubro também já aparece como Lazer.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Outubro de 2026');
  const future = entries.locator('[data-testid="auto-entry"]', { hasText: 'Loja Parcelada (3/3)' });
  await expect(future).toBeVisible();
  await expect(future).toContainText('Lazer');

  // A compra parcelada em Compromissos também foi atualizada.
  await gotoRoute(page, 'compromissos');
  const card = page.locator('[data-testid="purchase-card"]', { hasText: 'Loja Parcelada' });
  await expect(card).toContainText('Lazer');
  await expect(card).toContainText('3 de 3 lançadas');
});
