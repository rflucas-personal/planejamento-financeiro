import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute } from './helpers.js';

async function createCard(page, name = 'Cartão Teste') {
  await gotoRoute(page, 'ajustes');
  const cardsCard = page.locator('.manage-card', { hasText: 'Cartões' });
  await cardsCard.getByRole('button', { name: /Novo/ }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo cartão');
  await page.locator('#card-name').fill(name);
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(cardsCard).toContainText(name);
}

test('planeja o mês: receitas, orçamentos, cartão por competência, débito por data, erro e persistência', async ({ page }) => {
  await openApp(page);
  await createCard(page);

  await gotoRoute(page, 'mes');
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');

  // Receitas planejadas (o diálogo permanece aberto para adicionar várias linhas)
  await page.getByRole('button', { name: 'Gerenciar receitas' }).click();
  await expect(page.locator('#dialog-title')).toContainText('Receitas de Agosto de 2026');
  await page.locator('#income-label').fill('Salário');
  await page.locator('#income-amount').fill('5.000,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('[data-testid="income-list"]')).toContainText('Salário');
  await expect(page.locator('[data-testid="income-list"]')).toContainText('R$ 5.000,00');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Orçamentos por categoria
  await page.getByRole('button', { name: 'Definir orçamentos' }).first().click();
  await expect(page.locator('#dialog-title')).toContainText('Orçamentos de Agosto de 2026');
  await page.locator('#budget-cat-moradia').fill('800,00');
  await page.locator('#budget-cat-mercado').fill('1.000,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const summaryCells = page.locator('.summary-band .summary-cell');
  await expect(summaryCells.nth(0)).toContainText('R$ 5.000,00');
  await expect(summaryCells.nth(1)).toContainText('R$ 1.800,00');
  await expect(summaryCells.nth(3)).toContainText('R$ 3.200,00');

  // Despesa no cartão com competência de agosto
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo lançamento');
  await page.locator('#entry-description').fill('Mercado Exemplo');
  await page.locator('#entry-amount').fill('450,00');
  await expect(page.locator('#entry-method')).toHaveValue('card');
  await expect(page.locator('#entry-invoice-month')).toHaveValue('2026-08');
  await page.locator('#entry-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#entry-category').selectOption('cat-mercado');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(page.locator('.summary-realized')).toContainText('R$ 450,00');
  const mercadoRow = page.locator('.budget-row', { hasText: 'Mercado' }).first();
  await expect(mercadoRow).toContainText('R$ 450,00');
  await expect(mercadoRow).toContainText('R$ 550,00');

  // Mesma data de compra, mas fatura de setembro: fica fora de agosto
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Compra Setembro');
  await page.locator('#entry-amount').fill('100,00');
  await page.locator('#entry-invoice-month').fill('2026-09');
  await page.locator('#entry-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#entry-category').selectOption('cat-casa');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const monthEntries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(monthEntries).toContainText('Mercado Exemplo');
  await expect(monthEntries).not.toContainText('Compra Setembro');

  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  await expect(page.locator('section[aria-labelledby="entries-title"]')).toContainText('Compra Setembro');
  await expect(page.locator('.budget-row', { hasText: 'Casa' })).toContainText('R$ 100,00');
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');

  // Débito/PIX usa o mês da data e esconde cartão/fatura
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Feira Exemplo');
  await page.locator('#entry-amount').fill('80,00');
  await page.locator('#entry-date').fill('2026-08-10');
  await page.locator('#entry-method').selectOption('pix');
  await expect(page.locator('[data-field="card"]')).toBeHidden();
  await expect(page.locator('[data-field="invoice"]')).toBeHidden();
  await page.locator('#entry-category').selectOption('cat-mercado');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(mercadoRow).toContainText('R$ 530,00');
  await expect(mercadoRow).toContainText('R$ 470,00');

  // Erro fica no próprio diálogo, com role=alert, e não fecha o formulário
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await page.locator('#entry-description').fill('Teste Erro');
  await page.locator('#entry-amount').fill('abc');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#dialog-error')).toBeVisible();
  await expect(page.locator('#dialog-error')).toContainText('Valor inválido');
  await expect(page.locator('#app-dialog')).toBeVisible();
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();

  // Recarrega: os dados persistiram no navegador
  await page.reload();
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  await expect(page.locator('.summary-band .summary-cell').nth(0)).toContainText('R$ 5.000,00');
  await expect(page.locator('section[aria-labelledby="entries-title"]')).toContainText('Feira Exemplo');

  // Excluir lançamento devolve o orçamento
  await page.getByRole('button', { name: 'Excluir lançamento Feira Exemplo' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Excluir lançamento');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('section[aria-labelledby="entries-title"]')).not.toContainText('Feira Exemplo');
  await expect(mercadoRow).toContainText('R$ 450,00');
  await expect(mercadoRow).toContainText('R$ 550,00');
});

test('compra parcelada e recorrência são realizadas automaticamente, com projeção, pausa e exclusão', async ({ page }) => {
  await openApp(page);
  await createCard(page);
  await gotoRoute(page, 'compromissos');

  // Nova compra parcelada de R$ 1.000 em 3x (333,34 + 333,33 + 333,33)
  await page.getByRole('button', { name: /Nova compra parcelada/ }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova compra parcelada');
  await page.locator('#purchase-description').fill('Notebook Teste');
  await page.locator('#purchase-total').fill('1.000,00');
  await page.locator('#purchase-count').fill('3');
  await expect(page.locator('#purchase-first-month')).toHaveValue('2026-08');
  await page.locator('#purchase-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#purchase-category').selectOption('cat-casa');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const purchaseCard = page.locator('[data-testid="purchase-card"]', { hasText: 'Notebook Teste' });
  await expect(purchaseCard).toContainText('R$ 1.000,00');
  await expect(purchaseCard).toContainText('3 de 3 lançadas');
  await expect(purchaseCard).toContainText('3 automática(s) · 0 com lançamento real');
  const autoSection = page.locator('section[aria-labelledby="auto-title"]');
  await expect(page.locator('#auto-title')).toHaveText('Automáticos em Agosto de 2026');
  await expect(autoSection).toContainText('Notebook Teste (1/3)');
  await expect(autoSection).toContainText('R$ 333,34');
  await expect(autoSection).toContainText('Automático');
  await expect(page.getByRole('button', { name: 'Lançar', exact: true })).toHaveCount(0);

  // Projeção: setembro e outubro carregam as parcelas restantes já realizadas.
  const projectionRow = (month) => page.locator('section[aria-labelledby="projection-title"] tr', { hasText: month });
  const projection = page.locator('section[aria-labelledby="projection-title"]');
  await expect(projection.locator('thead')).toContainText('Realizado');
  await expect(projectionRow('Setembro de 2026')).toContainText('R$ 333,33');
  await expect(projectionRow('Outubro de 2026')).toContainText('R$ 333,33');
  await expect(projectionRow('Setembro de 2026')).toContainText('R$ 333,33');

  // Recorrência mensal
  await page.getByRole('button', { name: 'Nova recorrência' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Nova recorrência');
  await page.locator('#recurring-description').fill('Aluguel Teste');
  await page.locator('#recurring-amount').fill('1.200,00');
  await page.locator('#recurring-category').selectOption('cat-moradia');
  await page.locator('#recurring-method').selectOption('pix');
  await page.locator('#recurring-day').fill('5');
  await expect(page.locator('#recurring-start')).toHaveValue('2026-08');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(autoSection).toContainText('Aluguel Teste');
  await expect(autoSection.locator('tr', { hasText: 'Aluguel Teste' })).toContainText('Moradia');
  await expect(autoSection).toContainText('R$ 1.200,00');
  const recurringRow = page.locator('section[aria-labelledby="recurring-title"] tr', { hasText: 'Aluguel Teste' });
  await expect(recurringRow).toContainText('Ativa');

  // No mês corrente, ambos aparecem como gasto realizado automático no orçamento.
  await gotoRoute(page, 'mes');
  const entriesSection = page.locator('section[aria-labelledby="entries-title"]');
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  await expect(entriesSection.locator('[data-testid="auto-entry"]')).toHaveCount(2);
  await expect(entriesSection).toContainText('Notebook Teste (1/3)');
  await expect(entriesSection).toContainText('Aluguel Teste');
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 1.533,34');
  await expect(page.locator('[data-testid="summary-budgets-auto"]')).toContainText('R$ 1.533,34');
  await expect(page.locator('.summary-realized')).toContainText('R$ 1.533,34');
  await expect(page.locator('.summary-forecast')).toContainText('Automáticos neste mês');
  await expect(page.locator('.budget-row', { hasText: 'Casa' }).first()).toContainText('R$ 333,34');
  await expect(page.locator('.budget-row', { hasText: 'Moradia' }).first()).toContainText('R$ 1.200,00');

  // Mês futuro também considera parcelas e recorrências no realizado.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const sepEntries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(sepEntries.locator('[data-testid="auto-entry"]')).toHaveCount(2);
  await expect(sepEntries).toContainText('Notebook Teste (2/3)');
  await expect(sepEntries).toContainText('Aluguel Teste');
  await expect(page.locator('[data-testid="summary-budgets-realized"]')).toContainText('R$ 1.533,33');
  await expect(page.locator('[data-testid="summary-budgets-auto"]')).toContainText('R$ 1.533,33');
  await expect(page.locator('.budget-row', { hasText: 'Casa' }).first()).toContainText('R$ 333,33');
  await expect(page.locator('.budget-row', { hasText: 'Moradia' }).first()).toContainText('R$ 1.200,00');

  // Pausar: a recorrência some da ocorrência do mês seguinte.
  await gotoRoute(page, 'compromissos');
  await recurringRow.getByRole('button', { name: 'Pausar' }).click();
  await waitSaved(page);
  await expect(recurringRow).toContainText('Pausada');
  await expect(page.locator('#auto-title')).toHaveText('Automáticos em Setembro de 2026');
  await expect(autoSection).toContainText('Notebook Teste (2/3)');
  await expect(autoSection).not.toContainText('Aluguel Teste');

  // Retomar volta a considerar a recorrência no mês.
  await recurringRow.getByRole('button', { name: 'Retomar' }).click();
  await waitSaved(page);
  await expect(recurringRow).toContainText('Ativa');
  await expect(autoSection).toContainText('Aluguel Teste');
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();

  // Excluir recorrência remove as ocorrências automáticas futuras.
  await recurringRow.getByRole('button', { name: 'Excluir recorrência Aluguel Teste' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Excluir recorrência');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('section[aria-labelledby="recurring-title"]')).toContainText('Nenhuma despesa recorrente');
  await expect(autoSection).not.toContainText('Aluguel Teste');
  await expect(autoSection).toContainText('Notebook Teste (1/3)');

  // Compra sem lançamentos reais pode ser excluída e leva as ocorrências automáticas.
  await expect(purchaseCard.getByRole('button', { name: 'Excluir compra' })).toBeEnabled();
  await purchaseCard.getByRole('button', { name: 'Excluir compra' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Excluir compra parcelada');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('section[aria-labelledby="purchases-title"]')).toContainText('Nenhuma compra parcelada');
  await expect(autoSection).toContainText('Nada automático para este mês');
});
