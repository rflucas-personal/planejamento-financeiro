import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute } from './helpers.js';

async function fillDialog(page, fields) {
  for (const [selector, value] of Object.entries(fields)) {
    if (selector.startsWith('select:')) {
      await page.locator(selector.slice(7)).selectOption(value);
    } else {
      await page.locator(selector).fill(String(value));
    }
  }
}

test('reservas e investimentos: meta, aporte, rendimento proporcional, realocação, resgate e uso em despesa', async ({ page }) => {
  await openApp(page);
  await gotoRoute(page, 'reservas');

  // Objetivo com meta
  await page.getByRole('button', { name: 'Novo objetivo' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo objetivo');
  await fillDialog(page, { '#goal-name': 'Reserva de emergência', '#goal-target': '800,00' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Segundo objetivo sem meta
  await page.getByRole('button', { name: 'Novo objetivo' }).first().click();
  await fillDialog(page, { '#goal-name': 'Viagem' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  // Investimento com saldo inicial não alocado
  await page.getByRole('button', { name: 'Novo investimento' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo investimento');
  await fillDialog(page, {
    '#asset-name': 'CDB Exemplo',
    '#asset-institution': 'Banco Exemplo',
    '#asset-balance': '4.000,00',
  });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const assetCard = page.locator('[data-testid="asset-card"]', { hasText: 'CDB Exemplo' });
  await expect(assetCard).toContainText('R$ 4.000,00');
  await expect(page.locator('[aria-label="Resumo de reservas e investimentos"]')).toContainText('R$ 4.000,00');

  // Aporte de R$ 800 ao objetivo com meta de R$ 800
  await page.locator('[data-testid="goal-card"]', { hasText: 'Reserva de emergência' })
    .getByRole('button', { name: 'Aportar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Registrar aporte');
  await page.getByLabel('Para Reserva de emergência', { exact: true }).fill('800,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  let goalCard = page.locator('[data-testid="goal-card"]', { hasText: 'Reserva de emergência' });
  await expect(goalCard).toContainText('R$ 800,00');
  await expect(goalCard).toContainText('Meta atingida');
  await expect(goalCard).toContainText('Meta de R$ 800,00 atingida');
  await expect(assetCard).toContainText('R$ 4.800,00');
  await expect(assetCard).toContainText('Reserva de emergência');
  await expect(assetCard).toContainText('17%');

  // Ao tentar novo aporte, o campo do objetivo com meta fica desabilitado.
  await page.locator('[data-testid="goal-card"]', { hasText: 'Viagem' })
    .getByRole('button', { name: 'Aportar' }).click();
  await expect(page.getByLabel('Para Reserva de emergência', { exact: true })).toBeDisabled();
  await expect(page.locator('#app-dialog')).toContainText('Meta atingida — aportes pausados.');
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();

  // Atualizar saldo: R$ 4.800 → R$ 5.280 (+10%); posição de 800 vira 880; não alocado 4.000 → 4.400.
  await assetCard.getByRole('button', { name: 'Atualizar saldo' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Atualizar saldo do investimento');
  await fillDialog(page, { '#update-balance': '5.280,00' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  goalCard = page.locator('[data-testid="goal-card"]', { hasText: 'Reserva de emergência' });
  await expect(goalCard).toContainText('R$ 880,00');
  await expect(goalCard).toContainText('Meta atingida');
  await expect(assetCard).toContainText('R$ 5.280,00');
  await expect(assetCard).toContainText('R$ 880,00');
  await expect(assetCard).toContainText('R$ 4.400,00');
  const eventsSection = page.locator('section[aria-labelledby="events-title"]');
  await expect(eventsSection).toContainText('Saldo de CDB Exemplo atualizado');
  await expect(eventsSection).toContainText('+R$ 480,00');

  // Realocação virtual de R$ 300 do não alocado para Viagem; saldo real não muda.
  await assetCard.getByRole('button', { name: 'Realocar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Realocar entre posições');
  await fillDialog(page, {
    '#reallocate-amount': '300,00',
    'select:#reallocate-from': { label: 'Não alocado' },
    'select:#reallocate-to': { label: 'Viagem' },
  });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(goalCard).toContainText('R$ 880,00');
  await expect(page.locator('[data-testid="goal-card"]', { hasText: 'Viagem' })).toContainText('R$ 300,00');
  await expect(assetCard).toContainText('R$ 5.280,00');
  await expect(assetCard).toContainText('R$ 1.180,00');
  await expect(assetCard).toContainText('R$ 4.100,00');
  await expect(eventsSection).toContainText('Realocação virtual em CDB Exemplo');
  await expect(eventsSection).toContainText('Não alocado → Viagem');

  // Resgate de R$ 100 da Viagem: saldo real cai para R$ 5.180.
  await page.locator('[data-testid="goal-card"]', { hasText: 'Viagem' })
    .getByRole('button', { name: 'Resgatar' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Resgatar da reserva');
  await fillDialog(page, { '#withdraw-amount': '100,00' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await expect(page.locator('[data-testid="goal-card"]', { hasText: 'Viagem' })).toContainText('R$ 200,00');
  await expect(assetCard).toContainText('R$ 5.180,00');
  await expect(eventsSection).toContainText('Resgate · Viagem');

  // Usar reserva em despesa: R$ 500 no total, R$ 300 da reserva e R$ 200 do salário.
  await gotoRoute(page, 'mes');
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await fillDialog(page, {
    '#entry-description': 'Compra com reserva',
    '#entry-amount': '500,00',
    'select:#entry-method': 'pix',
    'select:#entry-category': 'cat-casa',
    'select:#entry-reserve-goal': { label: 'Reserva de emergência · R$ 880,00 disponível' },
    '#entry-reserve-amount': '300,00',
  });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const casaRow = page.locator('.budget-row', { hasText: 'Casa' }).first();
  await expect(casaRow).toContainText('R$ 200,00');
  await expect(casaRow).toContainText('Reserva usou R$ 300,00');
  const monthEntries = page.locator('section[aria-labelledby="entries-title"]');
  await expect(monthEntries).toContainText('Compra com reserva');
  await expect(monthEntries).toContainText('Reserva');
  await expect(monthEntries).toContainText('Salário R$ 200,00 · Reserva R$ 300,00');
  await expect(page.locator('.summary-realized')).toContainText('R$ 300,00');
  await expect(page.locator('.summary-realized')).toContainText('usados de reservas');

  await gotoRoute(page, 'reservas');
  await expect(goalCard).toContainText('R$ 580,00');
  await expect(assetCard).toContainText('R$ 4.880,00');
  await expect(eventsSection).toContainText('Reserva usada em gasto · Reserva de emergência');

  // Excluir o lançamento devolve o valor à reserva.
  await gotoRoute(page, 'mes');
  await page.getByRole('button', { name: 'Excluir lançamento Compra com reserva' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Excluir lançamento');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await gotoRoute(page, 'reservas');
  await expect(goalCard).toContainText('R$ 880,00');
  await expect(assetCard).toContainText('R$ 5.180,00');

  // Planejamento de aportes: objetivo com meta atingida fica desabilitado; Viagem aceita R$ 500.
  await page.getByRole('button', { name: 'Planejar aportes' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Aportes planejados de Agosto de 2026');
  const reachedInput = page.locator('.budget-field', { hasText: 'Reserva de emergência' }).locator('input');
  await expect(reachedInput).toBeDisabled();
  await page.locator('.budget-field', { hasText: 'Viagem' }).locator('input').fill('500,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  const wealthSummary = page.locator('[aria-label="Resumo de reservas e investimentos"]');
  await expect(wealthSummary).toContainText('Aportes planejados');
  await expect(wealthSummary).toContainText('R$ 500,00');
  await expect(page.locator('[data-testid="goal-card"]', { hasText: 'Viagem' })).toContainText('Aporte planejado no mês: R$ 500,00');

  await gotoRoute(page, 'mes');
  const summaryCells = page.locator('.summary-band .summary-cell');
  await expect(summaryCells.nth(2)).toContainText('R$ 500,00');
  // Sem receita planejada: sobra negativa de -R$ 500,00 por causa do aporte planejado.
  await expect(summaryCells.nth(3)).toContainText('Falta no mês');
  await expect(page.locator('.goal-mini', { hasText: 'Viagem' })).toContainText('R$ 200,00');
});

test('objetivo com meta: aporte acima do que falta é recusado e não altera saldos', async ({ page }) => {
  await openApp(page);
  await gotoRoute(page, 'reservas');

  await page.getByRole('button', { name: 'Novo objetivo' }).first().click();
  await fillDialog(page, { '#goal-name': 'Meta curta', '#goal-target': '200,00' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await page.getByRole('button', { name: 'Novo investimento' }).first().click();
  await fillDialog(page, { '#asset-name': 'Fundo Exemplo' });
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);

  await page.locator('[data-testid="goal-card"]', { hasText: 'Meta curta' })
    .getByRole('button', { name: 'Aportar' }).click();
  await page.getByLabel('Para Meta curta', { exact: true }).fill('250,00');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#dialog-error')).toContainText('excede o que falta para a meta');
  await expect(page.locator('#app-dialog')).toBeVisible();
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await expect(page.locator('[data-testid="goal-card"]', { hasText: 'Meta curta' })).toContainText('R$ 0,00');
  await expect(page.locator('[data-testid="asset-card"]', { hasText: 'Fundo Exemplo' })).toContainText('R$ 0,00');
});
