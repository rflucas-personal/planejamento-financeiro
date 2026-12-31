import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute } from './helpers.js';

async function createGoal(page, { name, mode, target = '', cap = '' }) {
  await gotoRoute(page, 'reservas');
  await page.getByRole('button', { name: 'Novo objetivo' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo objetivo');
  await page.locator('#goal-name').fill(name);
  await page.locator('#goal-mode').selectOption(mode);
  if (target) await page.locator('#goal-target').fill(target);
  if (cap) await page.locator('#goal-cap').fill(cap);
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

test('melhor estratégia compensa resgate com aporte e aplica só o aporte real restante', async ({ page }) => {
  await openApp(page);

  await createGoal(page, { name: 'Capital de Giro', mode: 'categories', cap: '1.000,00' });
  await createGoal(page, { name: 'Aposentadoria Bia', mode: 'fixed' });
  await createGoal(page, { name: 'Futura Casa', mode: 'fixed' });

  // Mercado e Lazer pertencem ao Capital de Giro.
  await gotoRoute(page, 'ajustes');
  const categoriesCard = page.locator('.manage-card', { hasText: 'Categorias' });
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

  // Investimento e saldo do Capital de Giro vindo do mês anterior.
  await gotoRoute(page, 'reservas');
  await page.getByRole('button', { name: 'Novo investimento' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo investimento');
  await page.locator('#asset-name').fill('CDB Exemplo');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  const goalCard = (name) => page.locator('[data-testid="goal-card"]', { hasText: name });
  await goalCard('Capital de Giro').getByRole('button', { name: 'Aportar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Registrar aporte');
  await page.locator('#contribute-date').fill('2026-07-20');
  await page.getByLabel('Para Capital de Giro', { exact: true }).fill('700,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  const assetCard = page.locator('[data-testid="asset-card"]', { hasText: 'CDB Exemplo' });
  await expect(assetCard).toContainText('R$ 700,00');

  // Plano de agosto: orçamento 500 no CG, aportes de 100 em cada objetivo fixo.
  await gotoRoute(page, 'mes');
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await page.locator(`#budget-${categoryIds.Mercado}`).fill('300,00');
  await page.locator(`#budget-${categoryIds.Lazer}`).fill('200,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await page.getByRole('button', { name: 'Planejar aportes' }).click();
  await expect(page.locator('#dialog-title')).toContainText('Aportes planejados');
  await page.locator('.budget-field', { hasText: 'Aposentadoria Bia' }).locator('input').fill('100,00');
  await page.locator('.budget-field', { hasText: 'Futura Casa' }).locator('input').fill('100,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await addReceivedIncome(page, { date: '2026-08-05', description: 'Salário Exemplo', amount: '1.000,00' });
  await addExpense(page, { description: 'Supermercado Exemplo', amount: '400,00', date: '2026-08-10', categoryId: categoryIds.Mercado });
  await addExpense(page, { description: 'Lazer Exemplo', amount: '200,00', date: '2026-08-11', categoryId: categoryIds.Lazer });

  // Pendências: resgate de 100 no CG e aportes de 100 em cada objetivo fixo.
  const allocations = page.locator('section[aria-labelledby="allocations-title"]');
  const goalRow = (name) => allocations.locator('tbody tr', { hasText: name });
  await expect(goalRow('Capital de Giro')).toContainText('Resgate R$ 100,00');
  await expect(goalRow('Aposentadoria Bia')).toContainText('Aporte R$ 100,00');
  await expect(goalRow('Futura Casa')).toContainText('Aporte R$ 100,00');

  await allocations.getByRole('button', { name: 'Melhor estratégia' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Melhor estratégia de Agosto de 2026');
  await expect(page.locator('[data-testid="strategy-summary"]')).toContainText('É possível compensar R$ 100,00 sem movimentar dinheiro.');
  const moves = page.locator('[data-testid="strategy-moves"]');
  await expect(moves).toContainText('Capital de Giro → Aposentadoria Bia');
  await expect(moves).toContainText('CDB Exemplo');
  await expect(moves).toContainText('R$ 100,00');
  const residual = page.locator('[data-testid="strategy-residual-contribution"]');
  await expect(residual).toHaveCount(1);
  await expect(residual).toContainText('Futura Casa');
  await expect(residual).toContainText('R$ 100,00');
  await expect(page.locator('#strategy-asset')).toHaveValue(await page.evaluate(() => window.__planejamento.getState().assets[0].id));

  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('.toast').last()).toContainText('R$ 100,00 compensados sem movimentar dinheiro');

  // Pendências fechadas e compensação visível nas linhas.
  const pendingCell = (name) => goalRow(name).locator('td[data-label="Pendente"]');
  await expect(pendingCell('Capital de Giro')).toContainText('Compensado R$ 100,00');
  await expect(pendingCell('Capital de Giro')).not.toContainText('Resgate R$');
  await expect(pendingCell('Aposentadoria Bia')).toContainText('Compensado R$ 100,00');
  await expect(pendingCell('Aposentadoria Bia')).not.toContainText('Aporte R$');
  await expect(pendingCell('Futura Casa')).toContainText('—');
  await expect(goalRow('Futura Casa')).toContainText('Confirmado R$ 100,00');
  await expect(allocations).toContainText('Compensado neste mês: R$ 100,00');

  // Estado: saldo do investimento só subiu pelo aporte real restante;
  // a fatia do CG foi transferida virtualmente para Aposentadoria.
  const snapshot = await page.evaluate(() => {
    const s = window.__planejamento.getState();
    const asset = s.assets.find((a) => a.name === 'CDB Exemplo');
    const goals = Object.fromEntries(s.goals.map((g) => [g.name, g.id]));
    const balanceOf = (name) => s.positions
      .filter((p) => p.goalId === goals[name])
      .reduce((acc, p) => acc + p.amountCents, 0);
    return {
      assetBalance: asset.balanceCents,
      cg: balanceOf('Capital de Giro'),
      apos: balanceOf('Aposentadoria Bia'),
      futura: balanceOf('Futura Casa'),
      netting: s.events.filter((e) => e.type === 'netting' && e.month === '2026-08'),
      contributions: s.events.filter((e) => e.type === 'contribution' && e.month === '2026-08' && e.source === 'month-strategy'),
      withdrawals: s.events.filter((e) => e.type === 'withdrawal' && e.month === '2026-08'),
    };
  });
  expect(snapshot.assetBalance).toBe(80000);
  expect(snapshot.cg).toBe(60000);
  expect(snapshot.apos).toBe(10000);
  expect(snapshot.futura).toBe(10000);
  expect(snapshot.netting).toHaveLength(1);
  expect(snapshot.netting[0].amountCents).toBe(10000);
  expect(snapshot.contributions).toHaveLength(1);
  expect(snapshot.contributions[0].amountCents).toBe(10000);
  expect(snapshot.withdrawals).toHaveLength(0);

  // Histórico e persistência após recarregar.
  await gotoRoute(page, 'reservas');
  await expect(assetCard).toContainText('R$ 800,00');
  await expect(goalCard('Capital de Giro')).toContainText('R$ 600,00');
  await expect(goalCard('Aposentadoria Bia')).toContainText('R$ 100,00');
  await expect(goalCard('Futura Casa')).toContainText('R$ 100,00');
  const eventsSection = page.locator('section[aria-labelledby="events-title"]');
  await expect(eventsSection).toContainText('Compensação virtual em CDB Exemplo');
  await expect(eventsSection).toContainText('Capital de Giro → Aposentadoria Bia');
  await page.reload();
  await expect(page.locator('#view .page-head h1')).toBeVisible();
  await expect(page.locator('[data-testid="asset-card"]', { hasText: 'CDB Exemplo' })).toContainText('R$ 800,00');

  // Reabrir a estratégia sem pendências explica que não há o que aplicar.
  await gotoRoute(page, 'mes');
  await page.locator('section[aria-labelledby="allocations-title"]').getByRole('button', { name: 'Melhor estratégia' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Melhor estratégia de Agosto de 2026');
  await expect(page.locator('#dialog-body')).toContainText('Nenhum movimento de reserva pendente neste mês.');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
});
