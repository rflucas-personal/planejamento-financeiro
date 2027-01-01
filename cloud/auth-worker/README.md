# Worker de autenticação OAuth

Worker Cloudflare sem estado que troca o código OAuth do Google por tokens e renova o access token usando o `client_secret` guardado como secret do Worker. Não guarda banco/KV, não recebe dados financeiros e não registra tokens.

## Endpoints

- `GET /health` — `{ ok: true, service: "planejamento-auth" }`.
- `POST /exchange` — `{ code, codeVerifier, redirectUri }` → `{ access_token, expires_in, refresh_token, scope, token_type }`.
- `POST /refresh` — `{ refreshToken }` → `{ access_token, expires_in, scope, token_type }`.

Aceita apenas as origens em `ALLOWED_ORIGINS` e os redirect URIs em `ALLOWED_REDIRECT_URIS` (CORS restrito, `Cache-Control: no-store`). O `client_secret` nunca fica no repositório: é secret do Worker, sincronizado pelo workflow `.github/workflows/worker.yml` a partir do GitHub Actions Secret `GOOGLE_CLIENT_SECRET`.

## Configuração pública (`wrangler.toml`)

- `GOOGLE_CLIENT_ID` — client ID OAuth Web público.
- `ALLOWED_ORIGINS` — origens do app (produção e desenvolvimento local).
- `ALLOWED_REDIRECT_URIS` — redirect URIs exatos do OAuth.

## Desenvolvimento e deploy

```bash
npm run test:worker        # testes unitários do handler (fetch mockado)
npx wrangler dev --config cloud/auth-worker/wrangler.toml
npx wrangler secret put GOOGLE_CLIENT_SECRET --config cloud/auth-worker/wrangler.toml
npx wrangler deploy --config cloud/auth-worker/wrangler.toml
```

O deploy automático é feito pelo workflow quando `cloud/auth-worker/**` muda na `main`, usando os secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `GOOGLE_CLIENT_SECRET`. Sem os secrets da Cloudflare, o workflow apenas registra um aviso e não falha.

Worker publicado em produção: `https://planejamento-auth.rflucas-personal.workers.dev`.

Ver ADRs 0019 e 0020 em `docs/decisoes/`.
