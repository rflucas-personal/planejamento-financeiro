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

test('compra parcelada, recorrência, previsão, projeção e pausa', async ({ page }) => {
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
  await expect(purchaseCard).toContainText('0 de 3 lançadas');
  await expect(page.locator('section[aria-labelledby="forecast-title"]')).toContainText('Notebook Teste (1/3)');
  await expect(page.locator('section[aria-labelledby="forecast-title"]')).toContainText('R$ 333,34');

  // Lança a primeira parcela pela previsão
  await page.locator('section[aria-labelledby="forecast-title"] tr', { hasText: 'Notebook Teste (1/3)' })
    .getByRole('button', { name: 'Lançar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Lançar parcela');
  await expect(page.locator('#entry-description')).toHaveValue('Notebook Teste (1/3)');
  await expect(page.locator('#entry-amount')).toHaveValue('333,34');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(purchaseCard).toContainText('1 de 3 lançadas');
  const forecastSection = page.locator('section[aria-labelledby="forecast-title"]');
  // A parcela 2/3 vence em setembro; agosto não deve prever nada desta compra.
  await expect(forecastSection).not.toContainText('Notebook Teste');
  await expect(forecastSection).toContainText('Nenhuma parcela ou recorrência pendente');

  // Projeção: setembro e outubro carregam as parcelas restantes
  const projectionRow = (month) => page.locator('section[aria-labelledby="projection-title"] tr', { hasText: month });
  await expect(projectionRow('Setembro de 2026')).toContainText('R$ 333,33');
  await expect(projectionRow('Outubro de 2026')).toContainText('R$ 333,33');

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

  await expect(forecastSection).toContainText('Aluguel Teste');
  await expect(forecastSection.locator('tr', { hasText: 'Aluguel Teste' })).toContainText('Moradia');
  await expect(forecastSection).toContainText('R$ 1.200,00');
  const recurringRow = page.locator('section[aria-labelledby="recurring-title"] tr', { hasText: 'Aluguel Teste' });
  await expect(recurringRow).toContainText('Ativa');

  await recurringRow.getByRole('button', { name: 'Lançar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Lançar recorrência');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(forecastSection).not.toContainText('Aluguel Teste');
  await expect(forecastSection).not.toContainText('Notebook Teste');

  // Pausar: some da previsão do mês seguinte
  await recurringRow.getByRole('button', { name: 'Pausar' }).click();
  await waitSaved(page);
  await expect(recurringRow).toContainText('Pausada');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#forecast-title')).toHaveText('Previstos em Setembro de 2026');
  const nextForecast = page.locator('section[aria-labelledby="forecast-title"]');
  await expect(nextForecast).toContainText('Notebook Teste (2/3)');
  await expect(nextForecast).not.toContainText('Aluguel Teste');
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();

  // Retomar volta a prever no mês corrente? Já existe lançamento em agosto, então não duplica.
  await recurringRow.getByRole('button', { name: 'Retomar' }).click();
  await waitSaved(page);
  await expect(recurringRow).toContainText('Ativa');
  await expect(forecastSection).not.toContainText('Aluguel Teste');

  // Excluir recorrência mantém histórico e libera a previsão futura
  await recurringRow.getByRole('button', { name: 'Excluir recorrência Aluguel Teste' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Excluir recorrência');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('section[aria-labelledby="recurring-title"]')).toContainText('Nenhuma despesa recorrente');

  // Compra com parcela lançada não pode ser excluída
  await expect(purchaseCard.getByRole('button', { name: 'Excluir compra' })).toBeDisabled();

  // Lançar próxima parcela direto do cartão da compra
  await purchaseCard.getByRole('button', { name: 'Lançar próxima parcela' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Lançar próxima parcela');
  await expect(page.locator('#entry-description')).toHaveValue('Notebook Teste (2/3)');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(purchaseCard).toContainText('2 de 3 lançadas');
  await expect(forecastSection).not.toContainText('Notebook Teste');

  // Mês corrente mostra a parcela lançada em agosto; 2/3 foi para setembro.
  await gotoRoute(page, 'mes');
  await expect(page.locator('.summary-forecast')).toContainText('Nenhuma parcela ou recorrência pendente');
  const entriesSection = page.locator('section[aria-labelledby="entries-title"]');
  await expect(entriesSection).toContainText('Notebook Teste (1/3)');
  await expect(entriesSection).not.toContainText('Notebook Teste (2/3)');
  await expect(entriesSection).toContainText('Aluguel Teste');
  await expect(entriesSection).not.toContainText('R$ 333,33');

  // Setembro mostra a parcela 2/3 lançada e a 3/3 ainda prevista.
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  const sepEntries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(sepEntries).toContainText('Notebook Teste (2/3)');
  await expect(sepEntries).toContainText('R$ 333,33');
  const sepBudgets = page.locator('section[aria-labelledby="budgets-title"]');
  await expect(sepBudgets).toContainText('R$ 333,33');
  await gotoRoute(page, 'compromissos');
  await expect(page.locator('#forecast-title')).toHaveText('Previstos em Setembro de 2026');
  await expect(page.locator('section[aria-labelledby="forecast-title"]')).not.toContainText('Notebook Teste');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#forecast-title')).toHaveText('Previstos em Outubro de 2026');
  await expect(page.locator('section[aria-labelledby="forecast-title"]')).toContainText('Notebook Teste (3/3)');
});
