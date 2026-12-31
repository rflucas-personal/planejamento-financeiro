import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute } from './helpers.js';

async function createGoal(page, { name, mode, target = '', cap = '', overflow = '' }) {
  await gotoRoute(page, 'reservas');
  await page.getByRole('button', { name: 'Novo objetivo' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo objetivo');
  await page.locator('#goal-name').fill(name);
  await page.locator('#goal-mode').selectOption(mode);
  if (target) await page.locator('#goal-target').fill(target);
  if (cap) await page.locator('#goal-cap').fill(cap);
  if (overflow) await page.locator('#goal-overflow').selectOption({ label: overflow });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
}

async function addReceivedIncome(page, { date, description, amount }) {
  await page.getByRole('button', { name: 'Receitas recebidas' }).click();
  await expect(page.locator('#dialog-title')).toContainText('Receitas recebidas');
  await page.locator('#received-income-date').fill(date);
  await page.locator('#received-income-description').fill(description);
  await page.locator('#received-income-amount').fill(amount);
  await page.locator('#dialog-submit').click();
  await expect(page.locator('[data-testid="received-income-list"]')).toContainText(description);
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
}

async function addExpense(page, { description, amount, date, categoryId }) {
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo lançamento');
  await page.locator('#entry-description').fill(description);
  await page.locator('#entry-amount').fill(amount);
  await page.locator('#entry-date').fill(date);
  await page.locator('#entry-method').selectOption('pix');
  await page.locator('#entry-category').selectOption(categoryId);
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
}

test('fluxo por reservas: orçamentos vinculados, receita recebida, sobra, transbordo e confirmação', async ({ page }) => {
  await openApp(page);

  await createGoal(page, { name: 'Capital de Giro', mode: 'categories', cap: '1.000,00' });
  await createGoal(page, { name: 'Viagem', mode: 'categories' });
  await createGoal(page, { name: 'Aposentadoria Bia', mode: 'fixed' });
  await createGoal(page, { name: 'Futura Casa', mode: 'fixed', target: '1.000,00' });
  await createGoal(page, { name: 'Reserva de Emergência', mode: 'leftover', target: '500,00', cap: '500,00', overflow: 'Futura Casa' });

  // Categoria Viagem e vínculo das categorias de dia a dia ao Capital de Giro.
  await gotoRoute(page, 'ajustes');
  const categoriesCard = page.locator('.manage-card', { hasText: 'Categorias' });
  await categoriesCard.getByRole('button', { name: /Nova/ }).click();
  await page.locator('#category-name').fill('Viagem');
  await page.locator('#category-group').fill('Viagem');
  await page.locator('#category-goal').selectOption({ label: 'Viagem' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  for (const categoryName of ['Mercado', 'Lazer']) {
    await categoriesCard.locator('.manage-row', { hasText: categoryName }).first().getByRole('button', { name: 'Editar' }).click();
    await page.locator('#category-goal').selectOption({ label: 'Capital de Giro' });
    await page.locator('#dialog-submit').click();
    await expect(page.locator('#app-dialog')).toBeHidden();
    await waitSaved(page);
  }
  const categoryIds = await page.evaluate(() => {
    const cats = window.__planejamento.getState().categories;
    return Object.fromEntries(cats.map((c) => [c.name, c.id]));
  });

  // Investimento para receber as transferências.
  await gotoRoute(page, 'reservas');
  await page.getByRole('button', { name: 'Novo investimento' }).first().click();
  await page.locator('#asset-name').fill('CDB Teste');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await gotoRoute(page, 'mes');
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');

  // Orçamentos: Mercado 300, Lazer 200 (CG = 500) e Viagem 400.
  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await page.locator(`#budget-${categoryIds.Mercado}`).fill('300,00');
  await page.locator(`#budget-${categoryIds.Lazer}`).fill('200,00');
  await page.locator(`#budget-${categoryIds.Viagem}`).fill('400,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Aportes fixos: Aposentadoria 100 e Futura Casa 300.
  await page.getByRole('button', { name: 'Planejar aportes' }).click();
  await expect(page.locator('#dialog-title')).toContainText('Aportes planejados');
  await page.locator('.budget-field', { hasText: 'Aposentadoria Bia' }).locator('input').fill('100,00');
  await page.locator('.budget-field', { hasText: 'Futura Casa' }).locator('input').fill('300,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Receita recebida e gastos reais.
  await addReceivedIncome(page, { date: '2026-08-05', description: 'Salário', amount: '2.000,00' });
  await addExpense(page, { description: 'Mercado', amount: '250,00', date: '2026-08-10', categoryId: categoryIds.Mercado });
  await addExpense(page, { description: 'Lazer', amount: '50,00', date: '2026-08-11', categoryId: categoryIds.Lazer });
  await addExpense(page, { description: 'Viagem', amount: '100,00', date: '2026-08-12', categoryId: categoryIds.Viagem });

  const cells = page.locator('.summary-band .summary-cell');
  await expect(cells.nth(0)).toContainText('R$ 2.000,00');
  await expect(page.locator('[data-testid="summary-received-income"]')).toContainText('R$ 2.000,00');
  await expect(cells.nth(2)).toContainText('R$ 400,00');
  await expect(page.locator('[data-testid="summary-realized-leftover"]')).toContainText('R$ 700,00');

  const allocations = page.locator('[data-testid="allocations-section"]');
  const goalRow = (name) => allocations.locator('tbody tr', { hasText: name });
  await expect(goalRow('Capital de Giro')).toContainText('Gasto R$ 300,00');
  await expect(goalRow('Capital de Giro')).toContainText('Aporte R$ 200,00');
  await expect(goalRow('Viagem')).toContainText('Aporte R$ 300,00');
  await expect(goalRow('Aposentadoria Bia')).toContainText('Aporte R$ 100,00');
  await expect(goalRow('Futura Casa')).toContainText('Transbordo R$ 200,00');
  await expect(goalRow('Reserva de Emergência')).toContainText('Aporte R$ 500,00');

  // Confirmar movimentos: valores editáveis e transferências (não despesas).
  await page.getByRole('button', { name: 'Confirmar movimentos do mês' }).click();
  await expect(page.locator('#dialog-title')).toContainText('Confirmar movimentos de Agosto de 2026');
  const firstContribution = page.locator('[id^="confirm-contrib-"]').first();
  await expect(firstContribution).toBeVisible();
  await expect(firstContribution).toBeEditable();
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Sem pendências depois de confirmar.
  for (const name of ['Capital de Giro', 'Viagem', 'Aposentadoria Bia', 'Futura Casa', 'Reserva de Emergência']) {
    await expect(goalRow(name)).toContainText('—');
  }
  await expect(page.locator('section[aria-labelledby="entries-title"] tbody tr')).toHaveCount(3);
  await expect(page.locator('section[aria-labelledby="entries-title"]')).not.toContainText('Aporte');

  await gotoRoute(page, 'lancamentos');
  await expect(page.locator('[data-testid="received-incomes-table"]')).toContainText('Salário');
  await expect(page.locator('[data-testid="received-incomes-table"]')).toContainText('R$ 2.000,00');
  const transfers = page.locator('[data-testid="transfers-table"]');
  await expect(transfers).toContainText('Aporte para CDB Teste');
  await expect(transfers).toContainText('Capital de Giro R$ 200,00');
  await expect(transfers).toContainText('Reserva de Emergência R$ 500,00');
  await expect(transfers).toContainText('Transbordo');
  await expect(page.locator('section[aria-labelledby="all-entries-title"] tbody tr')).toHaveCount(3);

  await gotoRoute(page, 'reservas');
  for (const [name, value] of [
    ['Capital de Giro', 'R$ 200,00'],
    ['Viagem', 'R$ 300,00'],
    ['Aposentadoria Bia', 'R$ 100,00'],
    ['Futura Casa', 'R$ 500,00'],
    ['Reserva de Emergência', 'R$ 500,00'],
  ]) {
    await expect(page.locator('[data-testid="goal-card"]', { hasText: name })).toContainText(value);
  }
  await expect(page.locator('[data-testid="asset-card"]', { hasText: 'CDB Teste' })).toContainText('R$ 1.600,00');
});
