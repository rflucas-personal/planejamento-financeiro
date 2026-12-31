import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard } from './helpers.js';

async function addPurchase(page, { description, total, count, categoryId }) {
  await page.getByRole('button', { name: /Nova compra parcelada/ }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova compra parcelada');
  await page.locator('#purchase-description').fill(description);
  await page.locator('#purchase-total').fill(total);
  await page.locator('#purchase-count').fill(String(count));
  await page.locator('#purchase-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#purchase-category').selectOption(categoryId);
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
}

async function addRecurring(page, { description, amount, categoryId, day }) {
  await page.getByRole('button', { name: 'Nova recorrência' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova recorrência');
  await page.locator('#recurring-description').fill(description);
  await page.locator('#recurring-amount').fill(amount);
  await page.locator('#recurring-category').selectOption(categoryId);
  await page.locator('#recurring-method').selectOption('pix');
  await page.locator('#recurring-day').fill(String(day));
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
}

test('excluir ocorrências automáticas de parcela e recorrência tira só aquele mês e persiste', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão Teste');
  await gotoRoute(page, 'compromissos');
  await addPurchase(page, { description: 'Notebook Excluir', total: '300,00', count: 3, categoryId: 'cat-casa' });
  await addRecurring(page, { description: 'Internet Excluir', amount: '100,00', categoryId: 'cat-moradia', day: 10 });

  await gotoRoute(page, 'mes');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const entriesSection = page.locator('section[aria-labelledby="entries-title"]');
  await expect(entriesSection.locator('[data-testid="auto-entry"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 200,00');
  await expect(page.locator('[data-testid="summary-budgets-auto"]')).toContainText('R$ 200,00');
  await expect(page.getByRole('button', { name: 'Lançar', exact: true })).toHaveCount(0);

  // Exclui a parcela 2/3 de setembro; outubro continua com a 3/3.
  await page.getByRole('button', { name: 'Excluir ocorrência Notebook Excluir (2/3)' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Excluir ocorrência automática');
  await expect(page.locator('#dialog-body')).toContainText('Notebook Excluir (2/3)');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(entriesSection.locator('[data-testid="auto-entry"]')).toHaveCount(1);
  await expect(entriesSection).not.toContainText('Notebook Excluir');
  await expect(entriesSection).toContainText('Internet Excluir');
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 100,00');
  await expect(page.locator('[data-testid="summary-budgets-auto"]')).toContainText('R$ 100,00');

  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Outubro de 2026');
  await expect(entriesSection.locator('[data-testid="auto-entry"]')).toHaveCount(2);
  await expect(entriesSection).toContainText('Notebook Excluir (3/3)');

  // Em setembro, exclui a recorrência daquele mês.
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  await page.getByRole('button', { name: 'Excluir ocorrência Internet Excluir' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Excluir ocorrência automática');
  await expect(page.locator('#dialog-body')).toContainText('Setembro de 2026');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(entriesSection.locator('[data-testid="auto-entry"]')).toHaveCount(0);
  await expect(entriesSection).toContainText('Nenhum movimento neste mês');
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 0,00');

  // Compromissos registra as exclusões e agosto segue com as duas ocorrências.
  await gotoRoute(page, 'compromissos');
  const purchaseCard = page.locator('[data-testid="purchase-card"]', { hasText: 'Notebook Excluir' });
  await expect(purchaseCard).toContainText('2 de 3 lançadas');
  await expect(purchaseCard).toContainText('excluídas: 2');
  const recurringRow = page.locator('section[aria-labelledby="recurring-title"] tr', { hasText: 'Internet Excluir' });
  await expect(recurringRow).toContainText('1 mês(es) excluído(s)');

  await page.reload();
  await expect(page.locator('#view .page-head h1')).toBeVisible();
  await expect(page.locator('[data-testid="purchase-card"]', { hasText: 'Notebook Excluir' })).toContainText('2 de 3 lançadas');
  await expect(page.locator('section[aria-labelledby="recurring-title"] tr', { hasText: 'Internet Excluir' })).toContainText('1 mês(es) excluído(s)');
});

test.describe('ocorrências automáticas no celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('excluir ocorrência automática funciona sem rolagem horizontal', async ({ page }) => {
    await openApp(page, '#/ajustes');
    await page.getByRole('button', { name: 'Carregar exemplo' }).click();
    await page.locator('#dialog-submit').tap();
    await expect(page.locator('#app-dialog')).toBeHidden();
    await waitSaved(page);
    await page.locator('.bottom-nav [data-route="mes"]').tap();
    await expect(page.locator('#view')).toHaveAttribute('data-route', 'mes');
    await page.getByRole('button', { name: 'Próximo mês' }).tap();
    await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
    const entriesSection = page.locator('section[aria-labelledby="entries-title"]');
    const autoRows = entriesSection.locator('[data-testid="auto-entry"]');
    const before = await autoRows.count();
    expect(before).toBeGreaterThan(0);
    const firstRow = autoRows.first();
    await firstRow.getByRole('button', { name: /^Excluir ocorrência/ }).tap();
    await expect(page.locator('#dialog-title')).toHaveText('Excluir ocorrência automática');
    await page.locator('#dialog-submit').tap();
    await expect(page.locator('#app-dialog')).toBeHidden();
    await waitSaved(page);
    await expect(autoRows).toHaveCount(before - 1);
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });
});
