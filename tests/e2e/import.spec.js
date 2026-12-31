import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard, createDebtor } from './helpers.js';

const CARD_CSV = `data,descricao,valor_centavos,parcela,parcelas
2026-08-03,Supermercado Exemplo,-18450,,
2026-07-12,Loja Exemplo 02/06,-9990,2,6
2026-08-08,Compra Ateliê Exemplo,-5000,,`;

test('importa fatura de cartão pelo arquivo, ajusta reembolsável, cria parcelamento e reimportação não duplica', async ({ page }) => {
  await openApp(page);
  await createCard(page);
  await createDebtor(page, 'Ateliê Exemplo');

  await gotoRoute(page, 'importar');
  await expect(page.locator('#import-card')).toHaveValue(/.+/);

  // Lê o arquivo CSV localmente (sem rede) e preenche o conteúdo.
  await page.locator('#import-file').setInputFiles({
    name: 'fatura-exemplo.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CARD_CSV, 'utf8'),
  });
  await expect(page.locator('[data-testid="import-file-name"]')).toContainText('fatura-exemplo.csv');
  await expect(page.locator('#import-text')).toHaveValue(/Supermercado Exemplo/);

  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  const preview = page.locator('[data-testid="import-preview"]');
  await expect(preview).toBeVisible();
  const summary = page.locator('[data-testid="import-summary"]');
  await expect(summary).toContainText('3');
  await expect(preview).toContainText('Supermercado Exemplo');
  await expect(preview).toContainText('Loja Exemplo 02/06');
  await expect(preview).toContainText('Cria compra parcelada "Loja Exemplo" (2/6)');

  // Marcar a linha 4 como reembolsável sem devedor gera erro de pré-visualização.
  const line4Checkbox = page.locator('[data-import-line="4"][data-import-field="reimbursable"]');
  await line4Checkbox.check();
  await expect(page.locator('[data-import-line="4"][data-import-field="debtorId"]')).toBeVisible();
  await expect(page.locator('[data-testid="import-confirm"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="import-preview"]')).toContainText('Escolha um devedor');

  await page.locator('[data-import-line="4"][data-import-field="debtorId"]').selectOption({ label: 'Ateliê Exemplo' });
  await expect(page.locator('[data-testid="import-confirm"]')).toBeVisible();
  await page.locator('[data-testid="import-confirm"]').click();
  await expect(page.locator('[data-testid="import-preview"]')).toHaveCount(0);
  await waitSaved(page);

  // Movimentos importados aparecem em Lançamentos com competência de agosto.
  await gotoRoute(page, 'lancamentos');
  const movimentos = page.locator('section[aria-labelledby="all-entries-title"]');
  await expect(movimentos).toContainText('Supermercado Exemplo');
  await expect(movimentos).toContainText('Loja Exemplo 02/06');
  await expect(movimentos).toContainText('Parcela 2/6');
  await expect(movimentos).toContainText('Reembolsável');
  await expect(movimentos).toContainText('R$ 184,50');
  await expect(movimentos).toContainText('R$ 99,90');
  await expect(movimentos).toContainText('R$ 50,00');

  // Parcelamento criado: 5 de 6 lançadas (1 real + 4 automáticas); 3/6 entra em setembro.
  await gotoRoute(page, 'compromissos');
  const purchaseCard = page.locator('[data-testid="purchase-card"]', { hasText: 'Loja Exemplo' });
  await expect(purchaseCard).toContainText('R$ 599,40');
  await expect(purchaseCard).toContainText('5 de 6 lançadas');
  await expect(purchaseCard).toContainText('4 automática(s) · 1 com lançamento real');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#auto-title')).toHaveText('Automáticos em Setembro de 2026');
  await expect(page.locator('section[aria-labelledby="auto-title"]')).toContainText('Loja Exemplo (3/6)');
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();

  // Reimportar exatamente o mesmo CSV: tudo duplicado, nada novo.
  await gotoRoute(page, 'importar');
  await page.locator('#import-text').fill(CARD_CSV);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  await expect(page.locator('[data-testid="import-summary"]')).toContainText('Duplicadas');
  await expect(page.locator('[data-testid="import-nothing-new"]')).toContainText('Nada novo para importar');
  await expect(page.locator('[data-testid="import-confirm"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="import-preview"]')).toContainText('Duplicado');

  // Recebível em aberto e baixa integral sem virar receita.
  await gotoRoute(page, 'lancamentos');
  const receivables = page.locator('[data-testid="receivables-section"]');
  await expect(receivables).toContainText('Ateliê Exemplo');
  await expect(page.locator('[data-testid="receivables-open-total"]')).toHaveText('R$ 50,00');
  await receivables.getByRole('button', { name: 'Marcar recebido' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Marcar como recebido');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('[data-testid="receivables-open-total"]')).toHaveText('R$ 0,00');
  await expect(receivables).toContainText('Recebido');

  await gotoRoute(page, 'mes');
  const summaryBand = page.locator('.summary-band');
  await expect(summaryBand.locator('.summary-cell').nth(0)).toContainText('R$ 0,00');
  await expect(summaryBand).toContainText('Receita planejada');
  await expect(page.locator('.summary-realized')).toContainText('R$ 50,00');
  await expect(page.locator('.summary-realized')).toContainText('reembolsáveis (fora do orçamento)');
});

test('importa débitos, PIX e dinheiro com categoria padrão, estorno e valida erros de CSV', async ({ page }) => {
  await openApp(page);
  await gotoRoute(page, 'importar');
  await expect(page.locator('.side-nav [data-route="importar"]')).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Débito, PIX ou dinheiro' }).click();
  await expect(page.locator('#import-default-category')).toBeVisible();
  await page.locator('#import-default-category').selectOption('cat-mercado');

  // CSV com erro de cabeçalho não mostra confirmação e explica o problema.
  await page.locator('#import-text').fill('data,descricao\n2026-08-05,Padaria Exemplo');
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  await expect(page.locator('[data-testid="import-preview"] .alert-error')).toContainText('Cabeçalho sem as colunas obrigatórias');
  await expect(page.locator('[data-testid="import-confirm"]')).toHaveCount(0);
  await expect(page.locator('#view .form-error')).toBeVisible();

  // CSV válido com débito, PIX, dinheiro e estorno.
  const cashCsv = `data,descricao,valor_centavos,forma
2026-08-05,Padaria Exemplo,-2450,pix
2026-08-06,Táxi Exemplo,-3800,dinheiro
2026-08-07,Devolução Exemplo,500,debito`;
  await page.locator('#import-text').fill(cashCsv);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  await expect(page.locator('[data-testid="import-summary"]')).toContainText('3');
  const preview = page.locator('[data-testid="import-preview"]');
  await expect(preview).toContainText('Padaria Exemplo');
  await expect(preview).toContainText('Táxi Exemplo');
  await expect(preview).toContainText('Devolução Exemplo');
  await page.locator('[data-testid="import-confirm"]').click();
  await waitSaved(page);

  await gotoRoute(page, 'mes');
  const entriesSection = page.locator('section[aria-labelledby="entries-title"]');
  await expect(entriesSection).toContainText('Padaria Exemplo');
  await expect(entriesSection).toContainText('Táxi Exemplo');
  await expect(entriesSection).toContainText('Devolução Exemplo');
  const mercadoRow = page.locator('.budget-row', { hasText: 'Mercado' }).first();
  // 24,50 + 38,00 - 5,00 (estorno) = 57,50 de gasto líquido em Mercado.
  await expect(mercadoRow).toContainText('R$ 57,50');

  // Categoria padrão pode ser ajustada por linha; trocar para Casa muda o orçamento.
  await gotoRoute(page, 'importar');
  const secondCsv = `data,descricao,valor_centavos,forma
2026-08-09,Cadeira Exemplo,-20000,pix`;
  await page.locator('#import-text').fill(secondCsv);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  await page.locator('[data-import-line="2"][data-import-field="categoryId"]').selectOption('cat-casa');
  await page.locator('[data-testid="import-confirm"]').click();
  await waitSaved(page);
  await gotoRoute(page, 'mes');
  await expect(page.locator('.budget-row', { hasText: 'Casa' }).first()).toContainText('R$ 200,00');
  await expect(page.locator('.budget-row', { hasText: 'Mercado' }).first()).toContainText('R$ 57,50');

  // Reimportação do CSV de débitos não duplica.
  await gotoRoute(page, 'importar');
  await page.locator('#import-text').fill(cashCsv);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  await expect(page.locator('[data-testid="import-nothing-new"]')).toBeVisible();
});

test('duas importações no mesmo mês não repetem a mesma movimentação', async ({ page }) => {
  await openApp(page);
  await createCard(page, 'Cartão Teste');
  const csv1 = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-05,Mercado Exemplo,-5000,,\n';
  await gotoRoute(page, 'importar');
  await page.locator('#import-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#import-month').fill('2026-08');
  await page.locator('#import-text').fill(csv1);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  await expect(page.locator('[data-testid="import-summary"]')).toContainText('1');
  await page.locator('[data-testid="import-confirm"]').click();
  await expect(page.locator('[data-testid="import-preview"]')).toHaveCount(0);
  await waitSaved(page);

  const csv2 = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-05,Mercado Exemplo Ltda,-5000,,\n';
  await gotoRoute(page, 'importar');
  await page.locator('#import-card').selectOption({ label: 'Cartão Teste' });
  await page.locator('#import-month').fill('2026-08');
  await page.locator('#import-text').fill(csv2);
  await page.getByRole('button', { name: 'Pré-visualizar' }).click();
  const preview = page.locator('[data-testid="import-preview"]');
  await expect(page.locator('[data-testid="import-nothing-new"]')).toBeVisible();
  await expect(preview).toContainText('mesma movimentação');
  await expect(preview).toContainText('Duplicado');
});
