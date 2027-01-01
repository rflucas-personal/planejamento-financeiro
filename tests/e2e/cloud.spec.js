import { test, expect } from '@playwright/test';
import { openApp, gotoRoute, waitSaved } from './helpers.js';

function makeDriveMock() {
  const state = { files: [], nextId: 1 };
  const now = () => new Date().toISOString();

  function addFile({ name, mimeType = 'application/json', parents = ['root'], appProperties = {}, content = '' }) {
    const id = `file_${state.nextId++}`;
    const file = {
      id, name, mimeType, parents, appProperties, content,
      createdTime: now(), modifiedTime: now(),
    };
    state.files.push(file);
    return file;
  }

  function publicFile(file) {
    return {
      id: file.id, name: file.name, mimeType: file.mimeType,
      parents: file.parents, appProperties: file.appProperties,
      createdTime: file.createdTime, modifiedTime: file.modifiedTime,
      size: String(new TextEncoder().encode(file.content).length),
    };
  }

  function parseQuery(q) {
    const scoped = {};
    const parentMatch = q.match(/'([^']+)' in parents/);
    if (parentMatch) scoped.parentId = parentMatch[1];
    if (q.includes("'root' in parents")) scoped.parentId = 'root';
    const nameMatch = q.match(/name = '([^']+)'/);
    if (nameMatch) scoped.name = nameMatch[1];
    scoped.onlyFolders = q.includes("mimeType = 'application/vnd.google-apps.folder'");
    return scoped;
  }

  function list(body) {
    const q = body.query.q || '';
    const scoped = parseQuery(q);
    let files = state.files.slice();
    if (scoped.onlyFolders) files = files.filter((f) => f.mimeType === 'application/vnd.google-apps.folder');
    if (scoped.name) files = files.filter((f) => f.name === scoped.name);
    if (scoped.parentId) files = files.filter((f) => f.parents.includes(scoped.parentId));
    if (q.includes('appProperties has')) files = files.filter((f) => f.appProperties && f.appProperties.app === 'planejamento-financeiro');
    return { files: files.map(publicFile) };
  }

  function parseMultipart(body, contentType) {
    const boundaryMatch = /boundary=([^;]+)/.exec(contentType || '');
    const boundary = boundaryMatch ? boundaryMatch[1] : '';
    const chunks = body.split(`--${boundary}`);
    const metaChunk = chunks[1] || '';
    const metaStart = metaChunk.indexOf('\r\n\r\n');
    const meta = JSON.parse(metaChunk.slice(metaStart + 4).trim());
    const mediaChunk = chunks[2] || '';
    const mediaStart = mediaChunk.indexOf('\r\n\r\n');
    let content = mediaChunk.slice(mediaStart + 4);
    if (content.endsWith('\r\n')) content = content.slice(0, -2);
    return { meta, content };
  }

  async function handle(route) {
    const request = route.request();
    const url = new URL(request.url());
    const origin = request.headers().origin || '*';
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': request.headers()['access-control-request-headers'] || 'authorization, content-type',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = url.pathname;
    const json = (body, status = 200) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const postData = request.postData() || '';

    if (path === '/drive/v3/files' && request.method() === 'GET') {
      return json(list({ query: Object.fromEntries(url.searchParams.entries()) }));
    }
    if (path === '/drive/v3/files' && request.method() === 'POST') {
      const meta = JSON.parse(postData);
      return json(publicFile(addFile({
        name: meta.name, mimeType: meta.mimeType, parents: meta.parents || ['root'], appProperties: meta.appProperties || {},
      })));
    }
    if (path.startsWith('/drive/v3/files/') && request.method() === 'GET') {
      const id = decodeURIComponent(path.split('/').pop());
      const file = state.files.find((f) => f.id === id);
      if (!file) return route.fulfill({ status: 404, headers: cors, body: '{"error":{"message":"not found"}}' });
      if (url.searchParams.get('alt') === 'media') {
        return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: file.content });
      }
      return json(publicFile(file));
    }
    if (path.startsWith('/drive/v3/files/') && request.method() === 'DELETE') {
      const id = decodeURIComponent(path.split('/').pop());
      state.files = state.files.filter((f) => f.id !== id);
      return route.fulfill({ status: 204, headers: cors });
    }
    if (path === '/upload/drive/v3/files' && request.method() === 'POST') {
      const { meta, content } = parseMultipart(postData, request.headers()['content-type']);
      const file = addFile({
        name: meta.name, mimeType: meta.mimeType || 'application/json',
        parents: meta.parents || ['root'], appProperties: meta.appProperties || {}, content,
      });
      return json(publicFile(file));
    }
    if (path.startsWith('/upload/drive/v3/files/') && request.method() === 'PATCH') {
      const id = decodeURIComponent(path.split('/').pop());
      const file = state.files.find((f) => f.id === id);
      if (!file) return route.fulfill({ status: 404, headers: cors, body: '{"error":{"message":"not found"}}' });
      file.content = postData;
      file.modifiedTime = now();
      return json(publicFile(file));
    }
    return route.fulfill({ status: 404, headers: cors, body: JSON.stringify({ error: { message: `rota mock não implementada: ${request.method()} ${url.pathname}` } }) });
  }

  return { state, handle };
}

async function installCloudMocks(context, drive) {
  await context.route('https://accounts.google.com/**', async (route) => {
    const url = new URL(route.request().url());
    const redirectUri = url.searchParams.get('redirect_uri');
    const state = url.searchParams.get('state');
    await route.fulfill({
      status: 302,
      headers: { location: `${redirectUri}?code=codigo-teste&state=${encodeURIComponent(state || '')}&scope=${encodeURIComponent('https://www.googleapis.com/auth/drive.file')}` },
    });
  });
  await context.route('https://planejamento-auth.rflucas-personal.workers.dev/**', async (route) => {
    const request = route.request();
    const origin = request.headers().origin || 'http://127.0.0.1:4173';
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'content-type': 'application/json',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const url = new URL(request.url());
    if (url.pathname === '/exchange') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify({
        access_token: 'access-teste', expires_in: 3600, refresh_token: 'refresh-teste',
        scope: 'https://www.googleapis.com/auth/drive.file', token_type: 'Bearer',
      }) });
    }
    if (url.pathname === '/refresh') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify({
        access_token: 'access-teste', expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive.file', token_type: 'Bearer',
      }) });
    }
    return route.fulfill({ status: 404, headers, body: '{}' });
  });
  await context.route('https://www.googleapis.com/**', (route) => drive.handle(route));
}

async function createCloudCategory(page, name) {
  await gotoRoute(page, 'ajustes');
  const card = page.locator('.manage-card', { hasText: 'Categorias' });
  await card.getByRole('button', { name: /Nova/ }).click();
  await page.locator('#category-name').fill(name);
  await page.locator('#category-group').fill('Teste nuvem');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await waitSaved(page);
}

test('nuvem: conectar Google Drive, criar cofre, enviar automaticamente e baixar em outro dispositivo', async ({ browser, page, baseURL }) => {
  const drive = makeDriveMock();
  await installCloudMocks(page.context(), drive);
  await openApp(page);
  await gotoRoute(page, 'ajustes');

  const cloudCard = page.locator('[data-testid="cloud-card"]');
  await expect(cloudCard).toContainText('Conectar Google Drive');
  await page.getByRole('button', { name: 'Conectar Google Drive' }).click();
  await expect(page).toHaveURL(/#\/ajustes$/);
  await expect(page.locator('[data-testid="cloud-card"]')).toContainText('Criar cofre na nuvem');
  await expect(page.locator('[data-testid="cloud-status"]')).toContainText('Crie a senha do cofre');

  await page.getByRole('button', { name: 'Criar cofre na nuvem' }).click();
  await page.locator('#cloud-password').fill('senha-forte-teste');
  await page.locator('#cloud-password-confirm').fill('senha-forte-teste');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await expect(page.locator('[data-testid="cloud-status"]')).toContainText(/Salvo no Google Drive|Tudo sincronizado/);

  const headFiles = drive.state.files.filter((f) => /^estado-.*\.pfc$/.test(f.name));
  expect(headFiles.length).toBe(1);
  const firstContent = headFiles[0].content;

  // Cria um dado local e espera o envio automático.
  await createCloudCategory(page, 'Pet Nuvem');
  await expect.poll(() => drive.state.files.find((f) => /^estado-.*\.pfc$/.test(f.name))?.content).not.toBe(firstContent);
  await expect(page.locator('[data-testid="cloud-status"]')).toContainText(/Salvo no Google Drive|Tudo sincronizado/, { timeout: 10000 });
  await expect(page.locator('[data-testid="cloud-dirty"]')).toBeHidden();
  const updatedHead = drive.state.files.find((f) => /^estado-.*\.pfc$/.test(f.name));
  headFiles[0] = updatedHead;
  expect(headFiles[0].content).toContain('ciphertext');
  expect(headFiles[0].content).not.toContain('Pet Nuvem');
  expect(headFiles[0].content).not.toContain('senha-forte-teste');
  expect(drive.state.files.some((f) => f.name === 'cofre.json')).toBe(true);
  expect(drive.state.files.some((f) => f.name.startsWith('snapshot-'))).toBe(true);

  // Segundo dispositivo (outro contexto/IndexedDB) baixa os dados da nuvem.
  const context2 = await browser.newContext({ baseURL, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page2 = await context2.newPage();
  await installCloudMocks(context2, drive);
  await openApp(page2);
  await gotoRoute(page2, 'ajustes');
  await page2.getByRole('button', { name: 'Conectar Google Drive' }).click();
  await expect(page2).toHaveURL(/#\/ajustes$/);
  await expect(page2.locator('[data-testid="cloud-card"]')).toContainText('Abrir cofre na nuvem');
  await page2.getByRole('button', { name: 'Abrir cofre na nuvem' }).click();
  await page2.locator('#cloud-password').fill('senha-errada-teste');
  await page2.locator('#dialog-submit').click();
  await expect(page2.locator('#dialog-error')).toContainText('Senha do cofre incorreta');
  await page2.locator('#cloud-password').fill('senha-forte-teste');
  await page2.locator('#dialog-submit').click();
  await expect(page2.locator('#app-dialog')).toBeHidden();
  await expect(page2.locator('[data-testid="cloud-conflict"]')).toBeVisible();
  await page2.getByRole('button', { name: 'Usar versão do Google Drive' }).click();
  await expect(page2.locator('#dialog-title')).toContainText('Usar a versão do Google Drive');
  await page2.locator('#dialog-submit').click();
  await expect(page2.locator('#app-dialog')).toBeHidden();
  await expect(page2.locator('.manage-card', { hasText: 'Categorias' })).toContainText('Pet Nuvem');
  await expect(page2.locator('[data-testid="cloud-status"]')).toContainText(/Google Drive|Tudo sincronizado/);

  // O segundo dispositivo envia uma mudança e o primeiro baixa ao sincronizar.
  const beforeSecond = drive.state.files.find((f) => /^estado-.*\.pfc$/.test(f.name) && f.content.length > 0)?.content;
  await createCloudCategory(page2, 'Pet Dois');
  await expect.poll(() => drive.state.files.filter((f) => /^estado-.*\.pfc$/.test(f.name)).map((f) => f.content).join('|')).not.toBe(beforeSecond);
  await page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await expect(page.locator('.manage-card', { hasText: 'Categorias' })).toContainText('Pet Dois');

  // Desconectar localmente não apaga os dados do Drive.
  await page.getByRole('button', { name: 'Desconectar deste dispositivo' }).click();
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await expect(page.locator('[data-testid="cloud-card"]')).toContainText('Conectar Google Drive');
  expect(drive.state.files.filter((f) => /^estado-.*\.pfc$/.test(f.name)).length).toBeGreaterThan(0);
  await context2.close();
});

test('nuvem: histórico restaura snapshot e apagar dados remove a pasta do Drive', async ({ page }) => {
  const drive = makeDriveMock();
  await installCloudMocks(page.context(), drive);
  await openApp(page);
  await gotoRoute(page, 'ajustes');
  await page.getByRole('button', { name: 'Conectar Google Drive' }).click();
  await expect(page.locator('[data-testid="cloud-card"]')).toContainText('Criar cofre na nuvem');
  await page.getByRole('button', { name: 'Criar cofre na nuvem' }).click();
  await page.locator('#cloud-password').fill('senha-forte-teste');
  await page.locator('#cloud-password-confirm').fill('senha-forte-teste');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await createCloudCategory(page, 'Categoria Para Sumir');
  await expect(page.locator('.manage-card', { hasText: 'Categorias' })).toContainText('Categoria Para Sumir');
  await expect.poll(() => drive.state.files.some((f) => f.name.startsWith('snapshot-'))).toBe(true);

  await page.getByRole('button', { name: 'Histórico na nuvem' }).click();
  const historyList = page.locator('[data-testid="cloud-history-list"]');
  await expect(historyList).toBeVisible();
  await historyList.getByRole('button', { name: 'Restaurar' }).first().click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await expect(page.locator('.manage-card', { hasText: 'Categorias' })).not.toContainText('Categoria Para Sumir');
  await expect(page.locator('[data-testid="cloud-status"]')).toContainText(/Google Drive|Tudo sincronizado/);

  await page.getByRole('button', { name: 'Apagar dados da nuvem' }).click();
  await expect(page.locator('#dialog-title')).toContainText('Apagar os dados da nuvem');
  await page.locator('#dialog-submit').click();
  await expect(page.locator('#app-dialog')).toBeHidden();
  await expect(page.locator('[data-testid="cloud-card"]')).toContainText('Conectar Google Drive');
  expect(drive.state.files.filter((f) => f.mimeType === 'application/vnd.google-apps.folder').length).toBe(0);
  expect(drive.state.files.filter((f) => f.name.endsWith('.pfc') || f.name === 'cofre.json').length).toBe(0);
});
