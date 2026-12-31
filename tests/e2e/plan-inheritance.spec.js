import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute } from './helpers.js';

test('planejamento e orçamento se repetem nos meses seguintes até um mês ser editado', async ({ page }) => {
  await openApp(page);
  await gotoRoute(page, 'mes');

  // Agosto: receita e orçamentos próprios.
  await page.getByRole('button', { name: 'Gerenciar receitas' }).click();
  await page.locator('#income-label').fill('Salário');
  await page.locator('#income-amount').fill('5.000,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('[data-testid="income-list"]')).toContainText('Salário');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await page.locator('#budget-cat-moradia').fill('800,00');
  await page.locator('#budget-cat-mercado').fill('1.000,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const cells = page.locator('.summary-band .summary-cell');
  await expect(page.locator('[data-testid="plan-origin"]')).toContainText('Plano próprio de Agosto de 2026');
  await expect(cells.nth(0)).toContainText('R$ 5.000,00');
  await expect(cells.nth(1)).toContainText('R$ 1.800,00');
  await expect(cells.nth(3)).toContainText('R$ 3.200,00');

  // Setembro sem plano próprio herda agosto.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  await expect(page.locator('[data-testid="plan-origin"]')).toContainText('Plano herdado de Agosto de 2026');
  await expect(cells.nth(0)).toContainText('R$ 5.000,00');
  await expect(cells.nth(1)).toContainText('R$ 1.800,00');
  await expect(cells.nth(3)).toContainText('R$ 3.200,00');

  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await expect(page.locator('#budget-cat-moradia')).toHaveValue('800,00');
  await expect(page.locator('#budget-cat-mercado')).toHaveValue('1000,00');
  await expect(page.locator('#app-dialog')).toContainText('Valores herdados de Agosto de 2026');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Gerenciar receitas' }).click();
  await expect(page.locator('[data-testid="income-list"]')).toContainText('Salário');
  await expect(page.locator('[data-testid="income-list"]')).toContainText('R$ 5.000,00');
  await expect(page.locator('#app-dialog')).toContainText('Valores herdados de Agosto de 2026');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();

  // Outubro editado: passa a ter plano próprio.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Outubro de 2026');
  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await page.locator('#budget-cat-mercado').fill('1.200,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('[data-testid="plan-origin"]')).toContainText('Plano próprio de Outubro de 2026');
  await expect(cells.nth(0)).toContainText('R$ 5.000,00');
  await expect(cells.nth(1)).toContainText('R$ 2.000,00');
  await expect(cells.nth(3)).toContainText('R$ 3.000,00');

  // Novembro herda outubro.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Novembro de 2026');
  await expect(page.locator('[data-testid="plan-origin"]')).toContainText('Plano herdado de Outubro de 2026');
  await expect(cells.nth(1)).toContainText('R$ 2.000,00');
  await expect(cells.nth(3)).toContainText('R$ 3.000,00');

  // Editar agosto depois muda setembro, mas não outubro/novembro.
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await page.locator('#budget-cat-mercado').fill('1.100,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  await expect(cells.nth(1)).toContainText('R$ 1.900,00');
  await expect(page.locator('[data-testid="plan-origin"]')).toContainText('Plano herdado de Agosto de 2026');

  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Outubro de 2026');
  await expect(cells.nth(1)).toContainText('R$ 2.000,00');
  await expect(page.locator('[data-testid="plan-origin"]')).toContainText('Plano próprio de Outubro de 2026');

  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Novembro de 2026');
  await expect(cells.nth(1)).toContainText('R$ 2.000,00');
});

test('remover uma receita herdada cria plano próprio sem alterar o mês de origem', async ({ page }) => {
  await openApp(page);
  await gotoRoute(page, 'mes');

  await page.getByRole('button', { name: 'Gerenciar receitas' }).click();
  await page.locator('#income-label').fill('Salário');
  await page.locator('#income-amount').fill('5.000,00');
  await page.locator('#dialog-submit').click();
  await page.locator('#income-label').fill('Extra');
  await page.locator('#income-amount').fill('500,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('[data-testid="income-list"]')).toContainText('Extra');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  await page.getByRole('button', { name: 'Gerenciar receitas' }).click();
  await expect(page.locator('[data-testid="income-list"]')).toContainText('Salário');
  await expect(page.locator('[data-testid="income-list"]')).toContainText('R$ 5.000,00');
  await expect(page.locator('[data-testid="income-list"]')).toContainText('Extra');
  await expect(page.locator('[data-testid="income-list"]')).toContainText('R$ 500,00');
  await page.getByRole('button', { name: 'Remover receita Extra' }).click();
  await expect(page.locator('[data-testid="income-list"]')).not.toContainText('Extra');
  await expect(page.locator('[data-testid="income-list"]')).toContainText('R$ 5.000,00');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('.summary-band .summary-cell').nth(0)).toContainText('R$ 5.000,00');
  await expect(page.locator('[data-testid="plan-origin"]')).toContainText('Plano próprio de Setembro de 2026');

  // Voltar para agosto confirma que o mês de origem ficou intacto.
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  await expect(page.locator('.summary-band .summary-cell').nth(0)).toContainText('R$ 5.500,00');
});
