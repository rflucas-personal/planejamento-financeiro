// OAuth 2.0 Authorization Code + PKCE e chamadas ao Worker de autenticação.
// O client_secret fica só no Worker; o app nunca o conhece.
import { CLOUD_CONFIG, cloudRedirectUri } from './config.js';

const PENDING_KEY = 'planejamento-financeiro:cloud-oauth';

export class CloudAuthError extends Error {
  constructor(message, code = 'auth_error') {
    super(message);
    this.name = 'CloudAuthError';
    this.code = code;
  }
}

function base64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomUrlSafe(length = 48) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

export async function createPkcePair() {
  const verifier = randomUrlSafe(48);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function buildAuthorizationUrl({ clientId, redirectUri, state, challenge, scope }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/** Inicia o redirecionamento para o Google. Guarda state/verifier só na sessão. */
export async function startCloudLogin({
  config = CLOUD_CONFIG,
  locationLike = globalThis.location,
  session = globalThis.sessionStorage,
} = {}) {
  const redirectUri = cloudRedirectUri(locationLike);
  const state = randomUrlSafe(24);
  const { verifier, challenge } = await createPkcePair();
  const pending = { state, verifier, redirectUri };
  try {
    session.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    throw new CloudAuthError('Não foi possível guardar a sessão de login neste navegador.');
  }
  const url = buildAuthorizationUrl({
    clientId: config.clientId,
    redirectUri,
    state,
    challenge,
    scope: config.scope,
  });
  return { url, pending };
}

export function readPendingLogin(session = globalThis.sessionStorage) {
  try {
    const raw = session.getItem(PENDING_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value.state !== 'string' || typeof value.verifier !== 'string' || typeof value.redirectUri !== 'string') return null;
    return value;
  } catch {
    return null;
  }
}

export function clearPendingLogin(session = globalThis.sessionStorage) {
  try {
    session.removeItem(PENDING_KEY);
  } catch {
    // ignora
  }
}

async function postWorker(config, path, body, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(`${config.workerUrl.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new CloudAuthError('Não foi possível falar com o serviço de login. Verifique sua conexão.', 'network');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !data || typeof data.access_token !== 'string') {
    const code = data && typeof data.error === 'string' ? data.error : 'auth_error';
    const message = (data && typeof data.message === 'string' && data.message) ||
      'Não foi possível concluir a autorização com o Google.';
    throw new CloudAuthError(message, code);
  }
  return data;
}

/** Troca o code recebido do Google no Worker. */
export async function exchangeCloudCode({ code, codeVerifier, redirectUri, config = CLOUD_CONFIG, fetchImpl = fetch }) {
  const data = await postWorker(config, '/exchange', { code, codeVerifier, redirectUri }, fetchImpl);
  if (typeof data.refresh_token !== 'string' || !data.refresh_token) {
    throw new CloudAuthError('O Google não devolveu um refresh token. Reconecte ao Google Drive.', 'missing_refresh_token');
  }
  return {
    accessToken: data.access_token,
    expiresIn: Number.isFinite(data.expires_in) ? data.expires_in : 3600,
    refreshToken: data.refresh_token,
    scope: typeof data.scope === 'string' ? data.scope : '',
  };
}

/** Renova o access token usando o refresh token guardado no dispositivo. */
export async function refreshCloudAccessToken({ refreshToken, config = CLOUD_CONFIG, fetchImpl = fetch }) {
  const data = await postWorker(config, '/refresh', { refreshToken }, fetchImpl);
  return {
    accessToken: data.access_token,
    expiresIn: Number.isFinite(data.expires_in) ? data.expires_in : 3600,
  };
}

export function hasOAuthCallback(search = globalThis.location?.search || '') {
  const params = new URLSearchParams(search);
  return params.has('code') || params.has('error') || params.has('state');
}

/** Processa o retorno do Google. Devolve tokens ou lança CloudAuthError. */
export async function completeCloudLogin({
  search = globalThis.location?.search || '',
  session = globalThis.sessionStorage,
  config = CLOUD_CONFIG,
  fetchImpl = fetch,
} = {}) {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (error) {
    clearPendingLogin(session);
    if (error === 'access_denied') throw new CloudAuthError('O acesso ao Google Drive não foi autorizado.', 'access_denied');
    throw new CloudAuthError('O Google não concluiu a autorização. Tente novamente.', error);
  }
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) throw new CloudAuthError('Retorno do Google incompleto.');
  const pending = readPendingLogin(session);
  if (!pending || pending.state !== state) {
    clearPendingLogin(session);
    throw new CloudAuthError('A sessão de login expirou ou não corresponde a este navegador. Tente conectar novamente.');
  }
  try {
    const tokens = await exchangeCloudCode({
      code,
      codeVerifier: pending.verifier,
      redirectUri: pending.redirectUri,
      config,
      fetchImpl,
    });
    clearPendingLogin(session);
    return tokens;
  } catch (error) {
    clearPendingLogin(session);
    throw error;
  }
}
