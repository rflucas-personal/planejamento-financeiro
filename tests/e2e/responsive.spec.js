import { test, expect } from '@playwright/test';
import { openApp, waitSaved, gotoRoute, createCard, loadDemo } from './helpers.js';

async function openAppAt(page, hash = '') {
  await page.clock.setFixedTime(new Date('2026-08-15T15:00:00.000Z'));
  await page.goto(`/${hash}`);
  await expect(page.locator('#view .page-head h1')).toBeVisible();
}

async function expectNoHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(metrics.scrollWidth, JSON.stringify(metrics)).toBeLessThanOrEqual(metrics.innerWidth);
}

test.describe('desktop 1280×800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('sidebar fixa, conteúdo denso, sem rolagem horizontal e foco visível por teclado', async ({ page }, testInfo) => {
    await openApp(page);
    await createCard(page, 'Cartão Desktop');
    await gotoRoute(page, 'ajustes');
    await page.getByRole('button', { name: 'Carregar exemplo' }).click();
    await page.locator('#dialog-submit').click();
    await expect(page.locator('#dialog-submit')).toBeHidden();
    await waitSaved(page);

    const sidebar = page.locator('.sidebar');
    await expect(sidebar).toBeVisible();
    const box = await sidebar.boundingBox();
    expect(Math.round(box.width)).toBe(232);
    await expect(page.locator('.bottom-nav')).toBeHidden();
    await expect(page.locator('.mobile-header')).toBeHidden();

    // Resumo do mês já na primeira dobra.
    const summary = page.locator('.summary-band');
    await expect(summary).toBeVisible();
    const summaryBox = await summary.boundingBox();
    expect(summaryBox.y + summaryBox.height).toBeLessThan(800);

    for (const route of ['mes', 'lancamentos', 'importar', 'compromissos', 'reservas', 'ajustes']) {
      await gotoRoute(page, route);
      await expectNoHorizontalOverflow(page);
      await expect(page.locator('#view')).not.toContainText('[object Object]');
      await expect(page.locator('#view')).not.toContainText('undefined');
      await page.screenshot({ path: testInfo.outputPath(`desktop-${route}.png`), fullPage: false });
    }

    // Exemplo de tabela densa: cabeçalho visível no desktop.
    await gotoRoute(page, 'lancamentos');
    await expect(page.locator('.data-table thead').first()).toBeVisible();

    // Foco visível ao navegar por teclado.
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Tab');
    const focusedOutline = await page.evaluate(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement)) return null;
      const style = getComputedStyle(el);
      return { tag: el.tagName, outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle };
    });
    expect(focusedOutline).not.toBeNull();
    expect(focusedOutline.outlineStyle).not.toBe('none');
    expect(parseFloat(focusedOutline.outlineWidth)).toBeGreaterThanOrEqual(3);

    // Diálogo com título associado, erro no próprio diálogo e fechamento com Esc.
    await gotoRoute(page, 'mes');
    await page.getByRole('button', { name: 'Lançar despesa' }).first().click();
    const dialog = page.locator('#app-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.locator('#dialog-title')).toHaveAttribute('id', 'dialog-title');
    await page.locator('#dialog-submit').click();
    await expect(page.locator('#dialog-error')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});

test.describe('celular 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('cabeçalho compacto, navegação inferior, cartões no lugar de tabelas e alvos de 44 px', async ({ page }, testInfo) => {
    await openApp(page);
    await expect(page.locator('.sidebar')).toBeHidden();
    await expect(page.locator('.mobile-header')).toBeVisible();
    await expect(page.locator('.bottom-nav')).toBeVisible();
    await expect(page.locator('.bottom-nav .bottom-link')).toHaveCount(6);

    // Carrega exemplo usando a navegação inferior (toque).
    await page.locator('.bottom-nav [data-route="ajustes"]').click();
    await expect(page.locator('#view')).toHaveAttribute('data-route', 'ajustes');
    await page.getByRole('button', { name: 'Carregar exemplo' }).click();
    await page.locator('#dialog-submit').tap();
    await expect(page.locator('#app-dialog')).toBeHidden();
    await waitSaved(page);
    await expect(page.locator('#view')).toHaveAttribute('data-route', 'mes');

    for (const route of ['mes', 'lancamentos', 'importar', 'compromissos', 'reservas', 'ajustes']) {
      await page.locator(`.bottom-nav [data-route="${route}"]`).tap();
      await expect(page.locator('#view')).toHaveAttribute('data-route', route);
      await expect(page.locator('#save-status')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expect(page.locator('#view')).not.toContainText('[object Object]');
      await expect(page.locator('#view')).not.toContainText('undefined');
      await page.screenshot({ path: testInfo.outputPath(`mobile-${route}.png`), fullPage: false });
    }

    // Tabelas viram cartões: cabeçalho oculto e células com data-label.
    await page.locator('.bottom-nav [data-route="lancamentos"]').tap();
    const tableHead = page.locator('section[aria-labelledby="all-entries-title"] .data-table thead');
    await expect(tableHead).toBeHidden();
    const firstCell = page.locator('section[aria-labelledby="all-entries-title"] .responsive-table tbody td').first();
    await expect(firstCell).toBeVisible();
    const pseudoContent = await firstCell.evaluate((el) => getComputedStyle(el, '::before').content);
    expect(pseudoContent).toContain('Data');

    // Alvos de toque de 44 px em botões, links de navegação e campos.
    const targets = await page.evaluate(() => {
      const selectors = ['.bottom-link', '.btn', '#view input', '#view select', '#view textarea'];
      const results = [];
      for (const selector of selectors) {
        document.querySelectorAll(selector).forEach((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) return;
          results.push({ selector, tag: el.tagName, width: rect.width, height: rect.height, text: (el.textContent || '').trim().slice(0, 30) });
        });
      }
      return results;
    });
    for (const target of targets) {
      expect(target.height, JSON.stringify(target)).toBeGreaterThanOrEqual(44);
    }

    // Diálogo no celular cabe na tela e não gera rolagem horizontal.
    await page.locator('.bottom-nav [data-route="mes"]').tap();
    await page.getByRole('button', { name: 'Lançar despesa' }).first().tap();
    await expect(page.locator('#app-dialog')).toBeVisible();
    const dialogMetrics = await page.evaluate(() => {
      const dialog = document.getElementById('app-dialog');
      const rect = dialog.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth };
    });
    expect(dialogMetrics.left).toBeGreaterThanOrEqual(0);
    expect(dialogMetrics.right).toBeLessThanOrEqual(dialogMetrics.innerWidth);
    expect(dialogMetrics.scrollWidth).toBeLessThanOrEqual(dialogMetrics.innerWidth);
    await page.locator('#dialog-cancel').tap();
    await expect(page.locator('#app-dialog')).toBeHidden();

    // Diálogo da melhor estratégia também cabe na tela do celular.
    await page.getByRole('button', { name: 'Melhor estratégia' }).first().tap();
    await expect(page.locator('#app-dialog')).toBeVisible();
    await expect(page.locator('#dialog-title')).toContainText('Melhor estratégia');
    await expect(page.locator('[data-testid="strategy-summary"]')).toBeVisible();
    await expect(page.locator('[data-testid="strategy-residuals"]')).toBeVisible();
    await expect(page.locator('#strategy-asset')).toBeVisible();
    await expect(page.locator('#strategy-note')).toBeVisible();
    const strategyMetrics = await page.evaluate(() => {
      const dialog = document.getElementById('app-dialog');
      const body = document.querySelector('.dialog-body');
      const rect = dialog.getBoundingClientRect();
      const controls = ['#strategy-asset', '#strategy-note', '.dialog-body .check-label']
        .map((selector) => ({ selector, el: document.querySelector(selector) }))
        .filter((item) => item.el)
        .map((item) => ({ selector: item.selector, height: item.el.getBoundingClientRect().height }));
      return {
        left: rect.left,
        right: rect.right,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: body ? body.scrollWidth : 0,
        bodyClientWidth: body ? body.clientWidth : 0,
        controls,
      };
    });
    expect(strategyMetrics.left).toBeGreaterThanOrEqual(0);
    expect(strategyMetrics.right).toBeLessThanOrEqual(strategyMetrics.innerWidth);
    expect(strategyMetrics.scrollWidth).toBeLessThanOrEqual(strategyMetrics.innerWidth);
    expect(strategyMetrics.bodyScrollWidth).toBeLessThanOrEqual(strategyMetrics.bodyClientWidth);
    for (const control of strategyMetrics.controls) {
      expect(control.height, JSON.stringify(control)).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: testInfo.outputPath('mobile-estrategia.png') });
    await page.locator('#dialog-cancel').tap();
    await expect(page.locator('#app-dialog')).toBeHidden();
  });
});

test('mês selecionado é efêmero e a rota fica na URL', async ({ page }) => {
  await openAppAt(page, '#/compromissos');
  await expect(page.locator('#view')).toHaveAttribute('data-route', 'compromissos');
  await expect(page.locator('#auto-title')).toHaveText('Automáticos em Agosto de 2026');
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#auto-title')).toHaveText('Automáticos em Setembro de 2026');
  expect(page.url()).toContain('#/compromissos');
  const sessionMonth = await page.evaluate(() => sessionStorage.getItem('planejamento-financeiro:month'));
  expect(sessionMonth).toBe('2026-09');
});

test('sync entre abas: outra aba avisa e recarrega os dados salvos', async ({ page, context }) => {
  await openApp(page);
  const second = await context.newPage();
  await openAppAt(second, '#/ajustes');
  await expect(second.locator('.manage-card', { hasText: 'Cartões' })).not.toContainText('Cartão Sincronizado');

  await createCard(page, 'Cartão Sincronizado');

  await expect(second.locator('#sync-banner')).toBeVisible();
  await second.locator('#sync-banner [data-action="reload-sync"]').click();
  await expect(second.locator('#sync-banner')).toBeHidden();
  await expect(second.locator('.manage-card', { hasText: 'Cartões' })).toContainText('Cartão Sincronizado');
  await second.close();
});

test('estado vazio não quebra e explica o próximo passo em todas as telas', async ({ page }) => {
  await openApp(page);
  for (const route of ['mes', 'lancamentos', 'importar', 'compromissos', 'reservas', 'ajustes']) {
    await gotoRoute(page, route);
    await expectNoHorizontalOverflow(page);
    await expect(page.locator('#view .page-head h1')).toBeVisible();
  }
  await gotoRoute(page, 'lancamentos');
  await expect(page.locator('#view')).toContainText('Nenhum lançamento ainda');
  await gotoRoute(page, 'reservas');
  await expect(page.locator('#view')).toContainText('Nenhum objetivo criado');
  await expect(page.locator('#view')).toContainText('Nenhum investimento cadastrado');
});
