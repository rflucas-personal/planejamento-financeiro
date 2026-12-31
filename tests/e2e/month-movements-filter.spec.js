import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard } from './helpers.js';

async function addPix(page, { description, amount, date, categoryId }) {
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill(description);
  await page.locator('#entry-amount').fill(amount);
  await page.locator('#entry-date').fill(date);
  await page.locator('#entry-method').selectOption('pix');
  await page.locator('#entry-category').selectOption(categoryId);
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
}

test('movimentos do mês: filtros no cabeçalho e ordenação por coluna', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão Teste');
  await gotoRoute(page, 'mes');

  await addPix(page, { description: 'Mercado A', amount: '100,00', date: '2026-08-10', categoryId: 'cat-mercado' });
  await addPix(page, { description: 'Casa B', amount: '50,00', date: '2026-08-12', categoryId: 'cat-casa' });

  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Cartão C');
  await page.locator('#entry-amount').fill('200,00');
  await page.locator('#entry-date').fill('2026-08-11');
  await page.locator('#entry-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#entry-invoice-month').fill('2026-08');
  await page.locator('#entry-category').selectOption('cat-lazer');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Recorrência automática no mesmo mês para testar filtro de situação e ordenação.
  await gotoRoute(page, 'compromissos');
  await page.getByRole('button', { name: 'Nova recorrência' }).first().click();
  await page.locator('#recurring-description').fill('Recorrente D');
  await page.locator('#recurring-amount').fill('30,00');
  await page.locator('#recurring-category').selectOption('cat-gatas');
  await page.locator('#recurring-method').selectOption('pix');
  await page.locator('#recurring-day').fill('15');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await gotoRoute(page, 'mes');
  const section = page.locator('section[aria-labelledby="entries-title"]');
  const rows = section.locator('tbody tr');
  const summary = page.locator('[data-testid="month-movements-summary"]');
  await expect(rows).toHaveCount(4);
  await expect(summary).toContainText('Mostrando 4 de 4 movimento(s).');

  // Ordenação: padrão data desc; Valor alterna desc/asc.
  await expect(rows.first()).toContainText('Recorrente D');
  await section.getByRole('button', { name: /^Valor/ }).click();
  await expect(rows.first()).toContainText('Cartão C');
  await expect(section.locator('th[aria-sort="descending"]')).toContainText('Valor');
  await section.getByRole('button', { name: /^Valor/ }).click();
  await expect(rows.first()).toContainText('Recorrente D');
  await expect(section.locator('th[aria-sort="ascending"]')).toContainText('Valor');

  await section.getByRole('button', { name: /^Descrição/ }).click();
  await expect(rows.first()).toContainText('Cartão C');
  await section.getByRole('button', { name: /^Descrição/ }).click();
  await expect(rows.first()).toContainText('Recorrente D');

  // Filtro de categoria.
  await page.locator('[data-month-filter="categoryId"]').selectOption('cat-mercado');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Mercado A');
  await expect(summary).toContainText('Mostrando 1 de 4 movimento(s).');
  await page.locator('[data-action="clear-month-movement-filters"]').click();
  await expect(rows).toHaveCount(4);

  // Filtro de forma/cartão: cartão específico, PIX e cartão (todos).
  const cardId = await page.evaluate(() => window.__planejamento.getState().cards[0].id);
  await page.locator('[data-month-filter="form"]').selectOption(`card:${cardId}`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Cartão C');
  await page.locator('[data-month-filter="form"]').selectOption('pix');
  await expect(rows).toHaveCount(3);
  await expect(section).not.toContainText('Cartão C');
  await page.locator('[data-action="clear-month-movement-filters"]').click();

  // Filtro de situação: automáticos e lançamentos manuais.
  await page.locator('[data-month-filter="kind"]').selectOption('auto');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Recorrente D');
  await expect(rows.first()).toContainText('Automático');
  await page.locator('[data-month-filter="kind"]').selectOption('manual');
  await expect(rows).toHaveCount(3);
  await expect(section).not.toContainText('Recorrente D');
  await page.locator('[data-action="clear-month-movement-filters"]').click();

  // Filtro de data.
  await page.locator('[data-month-filter="date"]').fill('2026-08-12');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Casa B');
  await page.locator('[data-action="clear-month-movement-filters"]').click();

  // Busca textual no cabeçalho.
  await page.locator('[data-month-filter="query"]').fill('cartão');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Cartão C');
  await expect(page.locator('[data-month-filter="query"]')).toBeFocused();
  await page.locator('[data-action="clear-month-movement-filters"]').click();

  // Filtros combinados e estado vazio com limpeza.
  await page.locator('[data-month-filter="categoryId"]').selectOption('cat-casa');
  await page.locator('[data-month-filter="form"]').selectOption('pix');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Casa B');
  await page.locator('[data-month-filter="kind"]').selectOption('auto');
  await expect(section).toContainText('Nenhum movimento encontrado com estes filtros.');
  await page.locator('[data-action="clear-month-movement-filters"]').click();
  await expect(rows).toHaveCount(4);
});

test.describe('filtros dos movimentos no celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('cabeçalho com filtros e ordenação aparece sem rolagem horizontal', async ({ page }) => {
    await openApp(page, '#/mes');
    await addPix(page, { description: 'Mercado Celular', amount: '40,00', date: '2026-08-10', categoryId: 'cat-mercado' });
    const section = page.locator('section[aria-labelledby="entries-title"]');
    await expect(section.locator('.movement-filter-row')).toBeVisible();
    await expect(section.getByRole('button', { name: /^Valor/ })).toBeVisible();
    await page.locator('[data-month-filter="categoryId"]').selectOption('cat-mercado');
    await expect(section.locator('tbody tr')).toHaveCount(1);
    await expect(section.locator('tbody tr').first()).toContainText('Mercado Celular');
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });
});
