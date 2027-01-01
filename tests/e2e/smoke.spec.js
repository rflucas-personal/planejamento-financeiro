import { test, expect } from '@playwright/test';
import { openApp } from './helpers.js';

test('abre sem dados, navega pelas seis rotas e não faz requisições externas', async ({ page, baseURL }) => {
  const requests = [];
  const pageErrors = [];
  const consoleErrors = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await openApp(page);
  await expect(page.locator('#view .page-head h1')).toHaveText('Agosto de 2026');
  await expect(page.locator('.side-nav .nav-link')).toHaveCount(6);
  await expect(page.locator('.bottom-nav .bottom-link')).toHaveCount(6);
  await expect(page.locator('.side-nav [data-route="mes"]')).toHaveAttribute('aria-current', 'page');

  const routes = [
    ['lancamentos', 'Lançamentos e reembolsáveis'],
    ['importar', 'Importar faturas e gastos'],
    ['compromissos', 'Compromissos e próximos meses'],
    ['reservas', 'Reservas e investimentos'],
    ['ajustes', 'Ajustes e dados'],
    ['mes', 'Agosto de 2026'],
  ];
  for (const [route, title] of routes) {
    await page.locator(`.side-nav [data-route="${route}"]`).click();
    await expect(page.locator('#view')).toHaveAttribute('data-route', route);
    await expect(page.locator('#view .page-head h1')).toHaveText(title);
    await expect(page.locator(`.side-nav [data-route="${route}"]`)).toHaveAttribute('aria-current', 'page');
  }

  // O estado vazio explica o próximo passo sem erro.
  await expect(page.locator('.summary-band')).toContainText('Receita planejada');
  await expect(page.locator('.summary-band')).toContainText('Nenhuma receita planejada');

  // Nenhuma requisição fora da própria origem (fontes, CSS e JS são locais).
  const origin = new URL(baseURL).origin;
  for (const url of requests) {
    if (url.startsWith('blob:') || url.startsWith('data:')) continue;
    expect(url.startsWith(origin), `Requisição externa inesperada: ${url}`).toBe(true);
  }
  expect(requests.some((url) => url.endsWith('/js/app.js'))).toBe(true);
  expect(requests.some((url) => url.endsWith('/css/main.css'))).toBe(true);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);

  // CSP restritiva presente e sem permissões externas.
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("connect-src 'self' https://www.googleapis.com https://planejamento-auth.rflucas-personal.workers.dev");
  expect(csp).not.toContain('*');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.webmanifest');
});

test('manifesto, ícone e fontes locais respondem 200', async ({ page, request }) => {
  await openApp(page);
  for (const path of [
    '/manifest.webmanifest',
    '/assets/icon.svg',
    '/assets/fonts/fraunces-latin.woff2',
    '/assets/fonts/public-sans-latin.woff2',
    '/.nojekyll',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
  }
  await page.evaluate(() => document.fonts.ready);
  const headingFamily = await page.locator('#view .page-head h1').evaluate((el) => getComputedStyle(el).fontFamily);
  expect(headingFamily).toContain('Fraunces');
});

test('reduz movimento quando o sistema pede prefers-reduced-motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const duration = await page.locator('.btn').first().evaluate((el) => getComputedStyle(el).transitionDuration);
  const seconds = duration.endsWith('ms') ? parseFloat(duration) / 1000 : parseFloat(duration);
  expect(seconds).toBeLessThan(0.01);
});

test('recarrega a página e mantém o mês selecionado na sessão', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
  await page.reload();
  await expect(page.locator('#view .page-head h1')).toHaveText('Setembro de 2026');
});
