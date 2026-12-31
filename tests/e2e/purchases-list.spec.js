import { test, expect } from '@playwright/test';
import { openApp, gotoRoute, loadDemo } from './helpers.js';

test('compras parceladas em lista e agrupadas por categoria', async ({ page }) => {
  await openApp(page);
  await loadDemo(page);
  await gotoRoute(page, 'compromissos');

  const section = page.locator('section[aria-labelledby="purchases-title"]');
  await expect(section.locator('[data-testid="purchase-table"]')).toBeVisible();
  await expect(section.locator('tbody tr[data-testid="purchase-card"]')).toHaveCount(2);
  await expect(section.locator('.purchase-card')).toHaveCount(0);
  await expect(section.locator('tbody tr[data-testid="purchase-card"] .category-tag .category-dot').first()).toBeVisible();

  const groupButton = section.getByRole('button', { name: 'Agrupar por categoria' });
  await expect(groupButton).toHaveAttribute('aria-pressed', 'false');
  await groupButton.click();

  const ungroupButton = section.getByRole('button', { name: 'Lista única' });
  await expect(ungroupButton).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('.group-row')).toHaveCount(2);
  await expect(section).toContainText('Casa');
  await expect(section).toContainText('Educação');
  await expect(section.locator('tbody tr[data-testid="purchase-card"]')).toHaveCount(2);
  await expect(section).toContainText('Lista agrupada por categoria');

  await ungroupButton.click();
  await expect(section.locator('.group-row')).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Agrupar por categoria' })).toHaveAttribute('aria-pressed', 'false');
});
