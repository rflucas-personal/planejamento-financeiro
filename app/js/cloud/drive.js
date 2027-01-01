// Cliente REST mínimo do Google Drive v3 para arquivos criados pelo app
// (escopo drive.file). Não guarda tokens: recebe um tokenProvider do manager.
export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
export const APP_PROPERTY = { key: 'app', value: 'planejamento-financeiro' };

export class DriveError extends Error {
  constructor(message, status = 0, code = 'drive_error') {
    super(message);
    this.name = 'DriveError';
    this.status = status;
    this.code = code;
  }
}

function quoteQuery(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function multipartBody(metadata, text, boundary) {
  const metaPart = JSON.stringify(metadata);
  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metaPart,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    text,
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

function randomBoundary() {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return `planejamento-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function parseError(response) {
  let message = `Google Drive respondeu ${response.status}.`;
  let code = 'drive_error';
  try {
    const data = await response.json();
    if (data && data.error) {
      code = typeof data.error.status === 'string' ? data.error.status : code;
      if (typeof data.error.message === 'string') message = data.error.message;
    }
  } catch {
    // mantém mensagem genérica
  }
  if (response.status === 401) {
    return new DriveError('A sessão do Google Drive expirou. Reconecte para continuar.', 401, 'unauthorized');
  }
  if (response.status === 403 && /insufficient|scope|permission/i.test(message)) {
    return new DriveError('O Google Drive não autorizou esta operação. Reconecte e permita o acesso aos arquivos do app.', 403, 'forbidden');
  }
  if (response.status === 404) return new DriveError('Arquivo não encontrado no Google Drive.', 404, 'not_found');
  return new DriveError(message, response.status, code);
}

export class GoogleDriveClient {
  constructor({ tokenProvider, fetchImpl = fetch }) {
    this.tokenProvider = tokenProvider;
    this.fetchImpl = fetchImpl;
  }

  /**
   * @param {string} url
   * @param {{ method?: string, headers?: Record<string, string>, body?: any, retry?: boolean, forceRefresh?: boolean }} [options]
   */
  async request(url, { method = 'GET', headers = {}, body, retry = true, forceRefresh = false } = {}) {
    const token = await this.tokenProvider(forceRefresh);
    let response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...headers,
        },
        body,
      });
    } catch {
      throw new DriveError('Não foi possível alcançar o Google Drive. Verifique sua conexão.', 0, 'network');
    }
    if (response.status === 401 && retry) {
      return this.request(url, { method, headers, body, retry: false, forceRefresh: true });
    }
    return response;
  }

  async requestJson(url, options = {}) {
    const response = await this.request(url, {
      ...options,
      headers: { 'Content-Type': 'application/json; charset=UTF-8', ...(options.headers || {}) },
    });
    if (!response.ok) throw await parseError(response);
    if (response.status === 204) return null;
    return response.json();
  }

  async listFiles(query, fields = 'nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime,appProperties)') {
    const files = [];
    let pageToken = '';
    for (let guard = 0; guard < 100; guard++) {
      const params = new URLSearchParams({
        q: query,
        fields,
        pageSize: '1000',
        spaces: 'drive',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const data = await this.requestJson(`${DRIVE_API}/files?${params.toString()}`);
      if (Array.isArray(data.files)) files.push(...data.files);
      pageToken = data.nextPageToken || '';
      if (!pageToken) break;
    }
    return files;
  }

  async listChildren(folderId) {
    return this.listFiles(`'${quoteQuery(folderId)}' in parents and trashed = false`);
  }

  async ensureFolder(name, parentId = null, kind = 'folder') {
    const parts = [
      `name = '${quoteQuery(name)}'`,
      "mimeType = 'application/vnd.google-apps.folder'",
      'trashed = false',
      `appProperties has { key='${APP_PROPERTY.key}' and value='${APP_PROPERTY.value}' }`,
    ];
    if (parentId) parts.push(`'${quoteQuery(parentId)}' in parents`);
    else parts.push("'root' in parents");
    const found = await this.listFiles(parts.join(' and '), 'files(id,name,mimeType,appProperties)');
    if (found.length) return { id: found[0].id, created: false };
    const metadata = {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId || 'root'],
      appProperties: { app: APP_PROPERTY.value, kind },
    };
    const created = await this.requestJson(`${DRIVE_API}/files?fields=id,name,mimeType,appProperties`, {
      method: 'POST',
      body: JSON.stringify(metadata),
    });
    return { id: created.id, created: true };
  }

  async getText(fileId) {
    const response = await this.request(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: {},
    });
    if (!response.ok) throw await parseError(response);
    return response.text();
  }

  async createTextFile({ name, parentId, text, appProperties = {}, mimeType = 'application/json' }) {
    const bytes = new TextEncoder().encode(text).length;
    if (bytes > 4500000) {
      throw new DriveError('O documento passou do limite de envio simples do Google Drive (4,5 MB). Exporte um backup manual.', 0, 'too_large');
    }
    const boundary = randomBoundary();
    const metadata = {
      name,
      parents: [parentId],
      mimeType,
      appProperties: { app: APP_PROPERTY.value, ...appProperties },
    };
    const body = multipartBody(metadata, text, boundary);
    const response = await this.request(
      `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,createdTime,appProperties`,
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      },
    );
    if (!response.ok) throw await parseError(response);
    return response.json();
  }

  async updateTextFile(fileId, text) {
    const bytes = new TextEncoder().encode(text).length;
    if (bytes > 4500000) {
      throw new DriveError('O documento passou do limite de envio simples do Google Drive (4,5 MB). Exporte um backup manual.', 0, 'too_large');
    }
    const response = await this.request(
      `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime,createdTime,appProperties`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: text,
      },
    );
    if (!response.ok) throw await parseError(response);
    return response.json();
  }

  async deleteFile(fileId) {
    const response = await this.request(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
    if (response.status === 404) return false;
    if (!response.ok) throw await parseError(response);
    return true;
  }
}
