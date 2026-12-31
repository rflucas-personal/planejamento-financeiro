import { expect } from '@playwright/test';

// Instante fixo para testes: 15/08/2026 12:00 em America/Sao_Paulo.
export const FIXED_TIME = new Date('2026-08-15T15:00:00.000Z');

export async function openApp(page, hash = '') {
  await page.clock.setFixedTime(FIXED_TIME);
  await page.goto(`/${hash}`);
  await expect(page.locator('#view .page-head h1')).toBeVisible();
}

export async function waitSaved(page) {
  await expect(page.locator('#save-status')).toHaveText('Salvo');
}

export async function gotoRoute(page, route) {
  await page.locator(`.side-nav [data-route="${route}"]`).click();
  await expect(page.locator('#view')).toHaveAttribute('data-route', route);
}

export async function openDialog(page, buttonName, { scope } = {}) {
  const root = scope ? page.locator(scope) : page;
  await root.getByRole('button', { name: buttonName }).first().click();
  const dialog = page.locator('#app-dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function submitDialog(page) {
  await page.locator('#dialog-submit').click();
}

export async function fillByLabel(page, label, value) {
  await page.getByLabel(label, { exact: true }).fill(String(value));
}

export async function createCard(page, name = 'Cartão Teste') {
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

export async function loadDemo(page) {
  await gotoRoute(page, 'ajustes');
  await page.getByRole('button', { name: 'Carregar exemplo' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Carregar dados de exemplo');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await expect(page.locator('#view')).toHaveAttribute('data-route', 'mes');
  await waitSaved(page);
}

export async function createDebtor(page, name = 'Ateliê Exemplo', note = '') {
  await gotoRoute(page, 'ajustes');
  const debtorsCard = page.locator('.manage-card', { hasText: 'Devedores' });
  await debtorsCard.getByRole('button', { name: /Novo/ }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Novo devedor');
  await page.locator('#debtor-name').fill(name);
  if (note) await page.locator('#debtor-note').fill(note);
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(debtorsCard).toContainText(name);
}
