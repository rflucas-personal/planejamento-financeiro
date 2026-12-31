import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute } from './helpers.js';

test('categoria tem cor própria e as tabelas mostram o indicador colorido', async ({ page }) => {
  await openApp(page);
  await gotoRoute(page, 'ajustes');
  const categoriesCard = page.locator('.manage-card', { hasText: 'Categorias' });

  await categoriesCard.getByRole('button', { name: /Nova/ }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova categoria');
  await page.locator('#category-name').fill('Pet Teste');
  await page.locator('#category-group').fill('Casa');
  await page.locator('#category-color').evaluate((el) => { el.value = '#123456'; });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const categoryRow = categoriesCard.locator('.manage-row', { hasText: 'Pet Teste' });
  await expect(categoryRow).toContainText('Casa');
  const settingsDot = categoryRow.locator('.category-dot');
  await expect(settingsDot).toBeVisible();
  const settingsColor = await settingsDot.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(settingsColor).toBe('rgb(18, 52, 86)');

  // Lança despesa nessa categoria e confere o marcador na tela Mês e em Lançamentos.
  await gotoRoute(page, 'mes');
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Ração Exemplo');
  await page.locator('#entry-amount').fill('80,00');
  await page.locator('#entry-date').fill('2026-08-10');
  await page.locator('#entry-method').selectOption('pix');
  await page.locator('#entry-category').selectOption({ label: 'Pet Teste · Casa' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const monthRow = page.locator('section[aria-labelledby="entries-title"] tbody tr', { hasText: 'Ração Exemplo' });
  const monthDot = monthRow.locator('.category-tag .category-dot');
  await expect(monthDot).toBeVisible();
  expect(await monthDot.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(18, 52, 86)');

  await gotoRoute(page, 'lancamentos');
  const entriesRow = page.locator('section[aria-labelledby="all-entries-title"] tbody tr', { hasText: 'Ração Exemplo' });
  const entriesDot = entriesRow.locator('.category-tag .category-dot');
  await expect(entriesDot).toBeVisible();
  expect(await entriesDot.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(18, 52, 86)');
});

test('resumo do mês mostra totais planejados e realizados', async ({ page }) => {
  await openApp(page);
  await gotoRoute(page, 'mes');

  await page.getByRole('button', { name: 'Gerenciar receitas' }).click();
  await page.locator('#income-label').fill('Salário');
  await page.locator('#income-amount').fill('5.000,00');
  await page.locator('#dialog-submit').click();
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Receitas recebidas' }).click();
  await expect(page.locator('#dialog-title')).toContainText('Receitas recebidas de Agosto de 2026');
  await page.locator('#received-income-date').fill('2026-08-05');
  await page.locator('#received-income-description').fill('Salário recebido');
  await page.locator('#received-income-amount').fill('5.000,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('[data-testid="received-income-list"]')).toContainText('Salário recebido');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await page.locator('#budget-cat-mercado').fill('1.000,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Mercado Exemplo');
  await page.locator('#entry-amount').fill('300,00');
  await page.locator('#entry-date').fill('2026-08-10');
  await page.locator('#entry-method').selectOption('pix');
  await page.locator('#entry-category').selectOption('cat-mercado');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const cells = page.locator('.summary-band .summary-cell');
  await expect(cells.nth(0)).toContainText('R$ 5.000,00');
  await expect(cells.nth(1)).toContainText('R$ 1.000,00');
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 300,00');
  await expect(page.locator('[data-testid="summary-contributions-realized"]')).toContainText('R$ 0,00');
  await expect(cells.nth(3)).toContainText('Sobra planejada');
  await expect(cells.nth(3)).toContainText('R$ 4.000,00');
  await expect(page.locator('[data-testid="summary-realized-leftover"]')).toContainText('R$ 4.700,00');
  await expect(page.locator('.summary-realized')).toContainText('R$ 300,00');
});
