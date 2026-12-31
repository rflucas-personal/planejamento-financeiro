import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openApp, waitSaved, gotoRoute } from './helpers.js';

async function getStateSummary(page) {
  return page.evaluate(() => {
    const state = window.__planejamento.getState();
    return {
      categories: state.categories.length,
      cards: state.cards.length,
      entries: state.entries.length,
      purchases: state.purchases.length,
      recurring: state.recurring.length,
      receivables: state.receivables.length,
      goals: state.goals.length,
      assets: state.assets.length,
      lastBackupAt: state.settings.lastBackupAt,
    };
  });
}

async function snapshotCount(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('planejamento-financeiro');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const count = await new Promise((resolve, reject) => {
      const tx = db.transaction('snapshots', 'readonly');
      const request = tx.objectStore('snapshots').count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return count;
  });
}

test('backup criptografado por senha, reinício com snapshot e restauração com pré-visualização', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openApp(page);

  // Dados de exemplo sintéticos
  await gotoRoute(page, 'ajustes');
  await page.getByRole('button', { name: 'Carregar exemplo' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Carregar dados de exemplo');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await expect(page.locator('#view')).toHaveAttribute('data-route', 'mes');
  await waitSaved(page);

  const demoSummary = await getStateSummary(page);
  expect(demoSummary.entries).toBeGreaterThan(0);
  expect(demoSummary.purchases).toBeGreaterThan(0);
  expect(demoSummary.recurring).toBeGreaterThan(0);
  expect(demoSummary.receivables).toBeGreaterThan(0);
  expect(demoSummary.goals).toBeGreaterThan(0);
  expect(demoSummary.assets).toBeGreaterThan(0);
  await expect(page.locator('.summary-band')).toBeVisible();
  const demoMonthText = await page.locator('#view .page-head h1').textContent();

  // Exportar backup criptografado
  await gotoRoute(page, 'ajustes');
  await expect(page.locator('[data-testid="backup-status"]')).toContainText('Você ainda não exportou um backup.');
  await page.getByRole('button', { name: 'Exportar backup' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Exportar backup criptografado');

  // Validações no próprio diálogo
  await page.locator('#backup-password').fill('curta');
  await page.locator('#backup-password-confirm').fill('curta');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#dialog-error')).toContainText('pelo menos 8 caracteres');
  await expect(page.locator('#app-dialog')).toBeVisible();

  await page.locator('#backup-password').fill('senha-exemploSintetica-123');
  await page.locator('#backup-password-confirm').fill('senha-diferente-123');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#dialog-error')).toContainText('As senhas não conferem.');

  await page.locator('#backup-password').fill('senha-exemploSintetica-123');
  await page.locator('#backup-password-confirm').fill('senha-exemploSintetica-123');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#dialog-submit').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^planejamento-financeiro-backup-\d{4}-\d{2}-\d{2}\.pfbk$/);
  const filePath = await download.path();
  const backupText = readFileSync(filePath, 'utf8');
  const envelope = JSON.parse(backupText);
  expect(envelope.format).toBe('planejamento-financeiro-backup');
  expect(envelope.encrypted).toBe(true);
  expect(envelope.kdf.name).toBe('PBKDF2');
  expect(envelope.kdf.iterations).toBe(310000);
  expect(envelope.cipher.name).toBe('AES-GCM');
  // Nenhum dado financeiro em claro no arquivo.
  expect(backupText).not.toContain('Supermercado');
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  await expect(page.locator('[data-testid="backup-status"]')).toContainText('Último backup exportado em');

  // Reiniciar dados deixa documento vazio e guarda snapshot antes.
  const snapshotsBeforeReset = await snapshotCount(page);
  await page.getByRole('button', { name: 'Reiniciar dados' }).click();
  await expect(page.locator('#dialog-title')).toHaveText('Reiniciar dados');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
  const emptySummary = await getStateSummary(page);
  expect(emptySummary.cards).toBe(0);
  expect(emptySummary.entries).toBe(0);
  expect(emptySummary.purchases).toBe(0);
  expect(emptySummary.goals).toBe(0);
  expect(emptySummary.assets).toBe(0);
  expect(emptySummary.categories).toBe(10);
  expect(await snapshotCount(page)).toBeGreaterThan(snapshotsBeforeReset);

  // Restauração: senha errada mostra erro e não altera nada.
  await gotoRoute(page, 'ajustes');
  await page.locator('#restore-file').setInputFiles({
    name: 'backup-exemplo.pfbk',
    mimeType: 'application/json',
    buffer: Buffer.from(backupText, 'utf8'),
  });
  await page.locator('#restore-password').fill('senha-errada-000');
  await page.getByRole('button', { name: 'Conferir backup' }).click();
  await expect(page.locator('[data-testid="restore-error"]')).toContainText('Senha incorreta ou backup corrompido.');
  await expect(page.locator('[data-testid="restore-preview"]')).toHaveCount(0);

  // Arquivo inválido também é recusado com mensagem clara.
  await page.locator('#restore-file').setInputFiles({
    name: 'nao-e-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello":"world"}', 'utf8'),
  });
  await page.locator('#restore-password').fill('senha-exemploSintetica-123');
  await page.getByRole('button', { name: 'Conferir backup' }).click();
  await expect(page.locator('[data-testid="restore-error"]')).toContainText('não é um backup do Planejamento Financeiro');

  // Senha correta: pré-visualização mostra contagens sem alterar o documento.
  await page.locator('#restore-file').setInputFiles({
    name: 'backup-exemplo.pfbk',
    mimeType: 'application/json',
    buffer: Buffer.from(backupText, 'utf8'),
  });
  await page.locator('#restore-password').fill('senha-exemploSintetica-123');
  await page.getByRole('button', { name: 'Conferir backup' }).click();
  const preview = page.locator('[data-testid="restore-preview"]');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Nada foi alterado ainda');
  await expect(preview).toContainText(`${demoSummary.entries}`);
  // Antes de aplicar, o documento continua vazio.
  expect((await getStateSummary(page)).entries).toBe(0);

  const snapshotsBeforeRestore = await snapshotCount(page);
  await preview.getByRole('button', { name: 'Restaurar dados' }).click();
  await expect(preview).toHaveCount(0);
  await waitSaved(page);
  const restored = await getStateSummary(page);
  expect(restored.entries).toBe(demoSummary.entries);
  expect(restored.purchases).toBe(demoSummary.purchases);
  expect(restored.goals).toBe(demoSummary.goals);
  expect(restored.assets).toBe(demoSummary.assets);
  expect(restored.cards).toBe(demoSummary.cards);
  expect(await snapshotCount(page)).toBeGreaterThan(snapshotsBeforeRestore);

  // O estado restaurado continua visível ao recarregar.
  await page.reload();
  await expect(page.locator('#view')).toHaveAttribute('data-route', 'ajustes');
  expect((await getStateSummary(page)).entries).toBe(demoSummary.entries);
  await gotoRoute(page, 'mes');
  await expect(page.locator('#view .page-head h1')).toHaveText(demoMonthText || /./);

  // Cancelar a restauração não altera o documento.
  await gotoRoute(page, 'ajustes');
  await page.locator('#restore-file').setInputFiles({
    name: 'backup-exemplo.pfbk',
    mimeType: 'application/json',
    buffer: Buffer.from(backupText, 'utf8'),
  });
  await page.locator('#restore-password').fill('senha-exemploSintetica-123');
  await page.getByRole('button', { name: 'Conferir backup' }).click();
  await expect(page.locator('[data-testid="restore-preview"]')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.locator('[data-testid="restore-preview"]')).toHaveCount(0);
  expect((await getStateSummary(page)).entries).toBe(demoSummary.entries);

  expect(errors).toEqual([]);
});
