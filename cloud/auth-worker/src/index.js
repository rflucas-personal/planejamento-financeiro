// Worker de autenticação do Planejamento Financeiro.
// Só troca código OAuth por tokens e renova access tokens usando o
// client_secret do Google (variável secreta do Worker). Não guarda estado,
// não recebe dados financeiros e não registra tokens em log.

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MAX_BODY_CHARS = 12000;

function listEnv(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function corsHeaders(origin, env) {
  const allowed = listEnv(env.ALLOWED_ORIGINS);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function baseHeaders(origin, env, extra = {}) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders(origin, env),
    ...extra,
  };
}

function jsonResponse(body, status, origin, env, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: baseHeaders(origin, env, extraHeaders),
  });
}

function errorResponse(status, error, message, origin, env) {
  return jsonResponse({ error, message }, status, origin, env);
}

function originAllowed(request, env) {
  const origin = request.headers.get('Origin') || '';
  return origin && listEnv(env.ALLOWED_ORIGINS).includes(origin) ? origin : null;
}

async function readJsonBody(request) {
  let text;
  try {
    text = await request.text();
  } catch {
    throw new Error('Não foi possível ler a requisição.');
  }
  if (!text || text.length > MAX_BODY_CHARS) throw new Error('Requisição vazia ou grande demais.');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('JSON inválido.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Corpo da requisição inválido.');
  return data;
}

function nonEmptyString(value, max = 4096) {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

function requireGoogleConfig(env) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!nonEmptyString(clientId, 512) || !nonEmptyString(clientSecret, 512)) {
    return null;
  }
  return { clientId, clientSecret };
}

async function callGoogleToken(form, fetchImpl) {
  const response = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

function googleFailure(response, data, origin, env, { unauthorizedStatus = 400 } = {}) {
  const code = data && typeof data.error === 'string' ? data.error : 'google_error';
  if (code === 'invalid_grant') {
    return errorResponse(
      unauthorizedStatus,
      'invalid_grant',
      'A autorização do Google expirou ou foi revogada. Reconecte ao Google Drive.',
      origin,
      env,
    );
  }
  if (response.status >= 500) {
    return errorResponse(502, 'google_unavailable', 'O Google não respondeu agora. Tente novamente em instantes.', origin, env);
  }
  return errorResponse(400, 'google_error', 'Não foi possível concluir a autorização com o Google.', origin, env);
}

async function handleExchange(request, env, fetchImpl, origin) {
  const config = requireGoogleConfig(env);
  if (!config) return errorResponse(500, 'not_configured', 'Worker sem credenciais do Google configuradas.', origin, env);
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return errorResponse(400, 'invalid_request', error instanceof Error ? error.message : 'Requisição inválida.', origin, env);
  }
  const { code, codeVerifier, redirectUri } = body;
  if (!nonEmptyString(code, 4096) || !nonEmptyString(codeVerifier, 256) || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
    return errorResponse(400, 'invalid_request', 'Código de autorização ou verificador PKCE inválido.', origin, env);
  }
  if (!nonEmptyString(redirectUri, 2048) || !listEnv(env.ALLOWED_REDIRECT_URIS).includes(redirectUri)) {
    return errorResponse(400, 'invalid_redirect', 'Endereço de retorno não autorizado.', origin, env);
  }
  const { response, data } = await callGoogleToken({
    code,
    code_verifier: codeVerifier,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  }, fetchImpl);
  if (!response.ok || !data || typeof data.access_token !== 'string') {
    return googleFailure(response, data, origin, env, { unauthorizedStatus: 400 });
  }
  if (typeof data.refresh_token !== 'string' || !data.refresh_token) {
    return errorResponse(
      502,
      'missing_refresh_token',
      'O Google não devolveu um refresh token. Publique o app em produção e tente reconectar.',
      origin,
      env,
    );
  }
  return jsonResponse({
    access_token: data.access_token,
    expires_in: Number.isFinite(data.expires_in) ? data.expires_in : 3600,
    refresh_token: data.refresh_token,
    scope: typeof data.scope === 'string' ? data.scope : '',
    token_type: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
  }, 200, origin, env);
}

async function handleRefresh(request, env, fetchImpl, origin) {
  const config = requireGoogleConfig(env);
  if (!config) return errorResponse(500, 'not_configured', 'Worker sem credenciais do Google configuradas.', origin, env);
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return errorResponse(400, 'invalid_request', error instanceof Error ? error.message : 'Requisição inválida.', origin, env);
  }
  if (!nonEmptyString(body.refreshToken, 4096)) {
    return errorResponse(400, 'invalid_request', 'Refresh token ausente.', origin, env);
  }
  const { response, data } = await callGoogleToken({
    refresh_token: body.refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'refresh_token',
  }, fetchImpl);
  if (!response.ok || !data || typeof data.access_token !== 'string') {
    return googleFailure(response, data, origin, env, { unauthorizedStatus: 401 });
  }
  return jsonResponse({
    access_token: data.access_token,
    expires_in: Number.isFinite(data.expires_in) ? data.expires_in : 3600,
    scope: typeof data.scope === 'string' ? data.scope : '',
    token_type: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
  }, 200, origin, env);
}

export async function handleWorkerRequest(request, env, fetchImpl = fetch) {
  try {
    const url = new URL(request.url);
    const origin = originAllowed(request, env);

    if (request.method === 'OPTIONS') {
      if (!origin) return new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } });
      return new Response(null, { status: 204, headers: corsHeaders(origin, env) });
    }

    if (url.pathname === '/' || url.pathname === '/health') {
      if (request.method !== 'GET') return errorResponse(405, 'method_not_allowed', 'Método não permitido.', origin, env);
      return jsonResponse({ ok: true, service: 'planejamento-auth' }, 200, origin, env);
    }

    const routes = {
      '/exchange': { method: 'POST', handler: handleExchange },
      '/refresh': { method: 'POST', handler: handleRefresh },
    };
    const route = routes[url.pathname];
    if (!route) return errorResponse(404, 'not_found', 'Rota não encontrada.', origin, env);
    if (request.method !== route.method) return errorResponse(405, 'method_not_allowed', 'Método não permitido.', origin, env);
    if (!origin) return errorResponse(403, 'origin_not_allowed', 'Origem não autorizada.', null, env);
    return await route.handler(request, env, fetchImpl, origin);
  } catch {
    return errorResponse(500, 'internal_error', 'Não foi possível concluir a operação.', null, env);
  }
}

export default {
  async fetch(request, env) {
    return handleWorkerRequest(request, env);
  },
};
