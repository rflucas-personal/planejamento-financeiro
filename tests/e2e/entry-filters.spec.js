import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard, createDebtor } from './helpers.js';

async function addEntry(page, {
  description, amount, date, method = 'pix', categoryId,
  cardLabel = '', invoiceMonth = '', reimbursable = false, debtorLabel = '',
}) {
  await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo lançamento');
  await page.locator('#entry-description').fill(description);
  await page.locator('#entry-amount').fill(amount);
  await page.locator('#entry-date').fill(date);
  await page.locator('#entry-method').selectOption(method);
  if (method === 'card') {
    await page.locator('#entry-card').selectOption({ label: cardLabel });
    await page.locator('#entry-invoice-month').fill(invoiceMonth);
  }
  await page.locator('#entry-category').selectOption(categoryId);
  if (reimbursable) {
    await page.locator('#entry-reimbursable').check();
    await page.locator('#entry-debtor').selectOption({ label: debtorLabel });
  }
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
}

async function applyFilter(page) {
  await page.locator('#entries-filter').getByRole('button', { name: 'Filtrar', exact: true }).click();
}

async function clearFilters(page) {
  const buttons = page.locator('[data-action="clear-entry-filter"]');
  if (await buttons.count()) await buttons.first().click();
  await expect(page.locator('#entries-query')).toHaveValue('');
}

test('movimentos: filtra por competência, categoria, cartão, forma, reembolsável, tipo e devedor', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão A');
  await createCard(page, 'Cartão B');
  await createDebtor(page, 'Ateliê Exemplo');
  await gotoRoute(page, 'mes');

  await addEntry(page, {
    description: 'Mercado Exemplo', amount: '100,00', date: '2026-08-05',
    method: 'pix', categoryId: 'cat-mercado',
  });
  await addEntry(page, {
    description: 'Compra cartão A', amount: '200,00', date: '2026-08-10',
    method: 'card', cardLabel: 'Cartão A', invoiceMonth: '2026-08', categoryId: 'cat-casa',
  });
  await addEntry(page, {
    description: 'Lazer cartão B', amount: '50,00', date: '2026-08-12',
    method: 'card', cardLabel: 'Cartão B', invoiceMonth: '2026-09', categoryId: 'cat-lazer',
  });
  await addEntry(page, {
    description: 'Compra Ateliê Exemplo', amount: '30,00', date: '2026-08-15',
    method: 'pix', categoryId: 'cat-casa', reimbursable: true, debtorLabel: 'Ateliê Exemplo',
  });
  await addEntry(page, {
    description: 'Estorno Exemplo', amount: '-10,00', date: '2026-08-16',
    method: 'pix', categoryId: 'cat-mercado',
  });

  await gotoRoute(page, 'lancamentos');
  const section = page.locator('section[aria-labelledby="all-entries-title"]');
  const rows = section.locator('tbody tr');
  const summary = section.locator('.table-summary');

  await expect(summary).toHaveText('Mostrando 5 de 5 lançamento(s).');
  await expect(rows).toHaveCount(5);

  // Competência.
  await page.locator('#entries-month').selectOption('2026-09');
  await applyFilter(page);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Lazer cartão B');
  await clearFilters(page);

  // Categoria.
  await page.locator('#entries-category').selectOption('cat-mercado');
  await applyFilter(page);
  await expect(rows).toHaveCount(2);
  await expect(section).toContainText('Mercado Exemplo');
  await expect(section).toContainText('Estorno Exemplo');
  await expect(section).not.toContainText('Compra cartão A');
  await expect(summary).toHaveText('Mostrando 2 de 5 lançamento(s).');
  await clearFilters(page);

  // Cartão: sem cartão e por cartão específico.
  await page.locator('#entries-card').selectOption('none');
  await applyFilter(page);
  await expect(rows).toHaveCount(3);
  await expect(section).not.toContainText('Compra cartão A');
  await expect(section).not.toContainText('Lazer cartão B');
  await clearFilters(page);

  await page.locator('#entries-card').selectOption({ label: 'Cartão A' });
  await applyFilter(page);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Compra cartão A');
  await clearFilters(page);

  // Forma de pagamento.
  await page.locator('#entries-method').selectOption('card');
  await applyFilter(page);
  await expect(rows).toHaveCount(2);
  await expect(section).toContainText('Compra cartão A');
  await expect(section).toContainText('Lazer cartão B');
  await clearFilters(page);

  // Reembolsável.
  await page.locator('#entries-reimbursable').selectOption('yes');
  await applyFilter(page);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Compra Ateliê Exemplo');
  await clearFilters(page);

  await page.locator('#entries-reimbursable').selectOption('no');
  await applyFilter(page);
  await expect(rows).toHaveCount(4);
  await expect(section).not.toContainText('Compra Ateliê Exemplo');
  await clearFilters(page);

  // Tipo: créditos/estornos e despesas.
  await page.locator('#entries-direction').selectOption('credit');
  await applyFilter(page);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Estorno Exemplo');
  await clearFilters(page);

  await page.locator('#entries-direction').selectOption('expense');
  await applyFilter(page);
  await expect(rows).toHaveCount(4);
  await expect(section).not.toContainText('Estorno Exemplo');
  await clearFilters(page);

  // Devedor.
  await page.locator('#entries-debtor').selectOption({ label: 'Ateliê Exemplo' });
  await applyFilter(page);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Compra Ateliê Exemplo');
  await clearFilters(page);

  // Filtros combinados (E): Casa + Cartão A + doméstico + despesa + busca "cartão".
  await page.locator('#entries-category').selectOption('cat-casa');
  await page.locator('#entries-card').selectOption({ label: 'Cartão A' });
  await page.locator('#entries-reimbursable').selectOption('no');
  await page.locator('#entries-direction').selectOption('expense');
  await page.locator('#entries-query').fill('cartão');
  await applyFilter(page);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Compra cartão A');
  await expect(summary).toHaveText('Mostrando 1 de 5 lançamento(s).');

  // Sem resultado: estado vazio e limpar filtros restaura tudo.
  await page.locator('#entries-query').fill('não existe');
  await applyFilter(page);
  await expect(section).toContainText('Nenhum lançamento encontrado');
  await clearFilters(page);
  await expect(rows).toHaveCount(5);
  await expect(summary).toHaveText('Mostrando 5 de 5 lançamento(s).');
});
