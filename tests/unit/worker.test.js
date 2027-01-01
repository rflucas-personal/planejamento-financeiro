import test from 'node:test';
import assert from 'node:assert/strict';
import { handleWorkerRequest } from '../../cloud/auth-worker/src/index.js';

const env = {
  GOOGLE_CLIENT_ID: 'client-id-teste.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'segredo-de-teste',
  ALLOWED_ORIGINS: 'https://app.example,http://localhost:4173',
  ALLOWED_REDIRECT_URIS: 'https://app.example/,http://localhost:4173/',
};
const origin = 'https://app.example';

function jsonRequest(path, body, { method = 'POST', originHeader = origin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (originHeader) headers.Origin = originHeader;
  return new Request(`https://auth.example${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function fakeFetch(responseBody, status = 200) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({
      url,
      method: init.method,
      headers: init.headers,
      body: Object.fromEntries(new URLSearchParams(init.body).entries()),
    });
    return new Response(JSON.stringify(responseBody), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return { fetchImpl, calls };
}

test('worker: /exchange troca código com o segredo do Google e devolve tokens', async () => {
  const { fetchImpl, calls } = fakeFetch({
    access_token: 'access-1', expires_in: 3599, refresh_token: 'refresh-1',
    scope: 'https://www.googleapis.com/auth/drive.file', token_type: 'Bearer',
  });
  const request = jsonRequest('/exchange', {
    code: 'code-1',
    codeVerifier: 'verifier-1234567890123456789012345678901234567890',
    redirectUri: 'https://app.example/',
  });
  const response = await handleWorkerRequest(request, env, fetchImpl);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  const data = await response.json();
  assert.equal(data.access_token, 'access-1');
  assert.equal(data.refresh_token, 'refresh-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
  assert.equal(calls[0].body.grant_type, 'authorization_code');
  assert.equal(calls[0].body.code, 'code-1');
  assert.equal(calls[0].body.code_verifier, 'verifier-1234567890123456789012345678901234567890');
  assert.equal(calls[0].body.client_id, env.GOOGLE_CLIENT_ID);
  assert.equal(calls[0].body.client_secret, env.GOOGLE_CLIENT_SECRET);
  assert.equal(calls[0].body.redirect_uri, 'https://app.example/');
});

test('worker: /refresh renova o access token e mapeia invalid_grant para 401', async () => {
  const ok = fakeFetch({ access_token: 'access-2', expires_in: 3600, token_type: 'Bearer' });
  const response = await handleWorkerRequest(jsonRequest('/refresh', { refreshToken: 'refresh-1' }), env, ok.fetchImpl);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    access_token: 'access-2', expires_in: 3600, scope: '', token_type: 'Bearer',
  });
  assert.equal(ok.calls[0].body.grant_type, 'refresh_token');
  assert.equal(ok.calls[0].body.refresh_token, 'refresh-1');

  const denied = fakeFetch({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, 400);
  const bad = await handleWorkerRequest(jsonRequest('/refresh', { refreshToken: 'velho' }), env, denied.fetchImpl);
  assert.equal(bad.status, 401);
  const body = await bad.json();
  assert.equal(body.error, 'invalid_grant');
  assert.ok(!JSON.stringify(body).includes('segredo-de-teste'));
});

test('worker: origem, redirect, método e corpo inválidos são recusados sem vazar segredo', async () => {
  const { fetchImpl, calls } = fakeFetch({ access_token: 'x' });
  const badOrigin = await handleWorkerRequest(jsonRequest('/refresh', { refreshToken: 'r' }, { originHeader: 'https://evil.example' }), env, fetchImpl);
  assert.equal(badOrigin.status, 403);
  assert.equal(calls.length, 0);

  const preflight = await new Request('https://auth.example/refresh', { method: 'OPTIONS', headers: { Origin: origin } });
  const optionsResponse = await handleWorkerRequest(preflight, env, fetchImpl);
  assert.equal(optionsResponse.status, 204);
  assert.equal(optionsResponse.headers.get('Access-Control-Allow-Origin'), origin);

  const badRedirect = await handleWorkerRequest(jsonRequest('/exchange', {
    code: 'c', codeVerifier: 'v'.repeat(50), redirectUri: 'https://evil.example/',
  }), env, fetchImpl);
  assert.equal(badRedirect.status, 400);
  assert.equal((await badRedirect.json()).error, 'invalid_redirect');

  const badVerifier = await handleWorkerRequest(jsonRequest('/exchange', {
    code: 'c', codeVerifier: 'curto', redirectUri: 'https://app.example/',
  }), env, fetchImpl);
  assert.equal(badVerifier.status, 400);

  const noBody = await handleWorkerRequest(jsonRequest('/refresh', {}), env, fetchImpl);
  assert.equal(noBody.status, 400);

  const getOnPost = await handleWorkerRequest(jsonRequest('/refresh', undefined, { method: 'GET' }), env, fetchImpl);
  assert.equal(getOnPost.status, 405);
  assert.equal(calls.length, 0);
});

test('worker: sem configuração devolve erro sanitizado; health não exige origem', async () => {
  const { fetchImpl, calls } = fakeFetch({ access_token: 'x' });
  const missing = await handleWorkerRequest(jsonRequest('/refresh', { refreshToken: 'r' }), { ...env, GOOGLE_CLIENT_SECRET: '' }, fetchImpl);
  assert.equal(missing.status, 500);
  const body = await missing.json();
  assert.equal(body.error, 'not_configured');
  assert.ok(!JSON.stringify(body).includes('segredo-de-teste'));
  assert.equal(calls.length, 0);

  const health = await handleWorkerRequest(new Request('https://auth.example/health'), env, fetchImpl);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
});

test('worker: exchange sem refresh token é explicitado e erro do Google não expõe detalhes', async () => {
  const semRefresh = fakeFetch({ access_token: 'x', expires_in: 3600 });
  const missing = await handleWorkerRequest(jsonRequest('/exchange', {
    code: 'c', codeVerifier: 'v'.repeat(50), redirectUri: 'https://app.example/',
  }), env, semRefresh.fetchImpl);
  assert.equal(missing.status, 502);
  assert.equal((await missing.json()).error, 'missing_refresh_token');

  const google500 = fakeFetch({ error: 'internal_failure', error_description: 'detalhe interno do google' }, 500);
  const failed = await handleWorkerRequest(jsonRequest('/refresh', { refreshToken: 'r' }), env, google500.fetchImpl);
  assert.equal(failed.status, 502);
  const body = await failed.json();
  assert.equal(body.error, 'google_unavailable');
  assert.ok(!JSON.stringify(body).includes('detalhe interno'));
});
