# 0019 — Worker de autenticação OAuth na Cloudflare

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

O Google exige `client_secret` para trocar o código OAuth de um cliente Web e emitir refresh token; o segredo não pode ser embutido numa aplicação estática pública. Mesmo com PKCE, o cliente Web do Google exige o segredo no endpoint de token. Sem backend legítimo não há login persistente no Drive; o modelo de token do GIS expira em ~1h e exige gesto do usuário.

## Decisão

- Adicionar um Worker Cloudflare sem estado em `cloud/auth-worker/`, com:
  - `POST /exchange`: valida `Origin`, `redirectUri` da allowlist e PKCE; troca `code` no endpoint de token do Google usando `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (secret do Worker); devolve access token, refresh token, expiração e escopo.
  - `POST /refresh`: renova o access token com o refresh token usando o secret do Worker.
  - `GET /health`: verificação sem dados sensíveis.
- O Worker não guarda banco/KV, não recebe o documento financeiro e não registra tokens em log. Respostas usam `Cache-Control: no-store`, CORS restrito às origens permitidas e mensagens de erro sanitizadas.
- O navegador faz OAuth 2.0 Authorization Code + PKCE com redirecionamento de página inteira para o Google; o `state` e o `code_verifier` ficam apenas em `sessionStorage` durante o login. O `redirect_uri` é a origem + caminho do app (`/planejamento-financeiro/` em produção e `localhost`/`127.0.0.1:4173` em desenvolvimento).
- O refresh token fica no IndexedDB (`cloud` store) e o access token apenas em memória. O `client_secret` existe só como secret do Worker.
- Deploy: `.github/workflows/worker.yml` roda os testes do Worker e publica via `cloudflare/wrangler-action` com `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` em GitHub Actions Secrets; `GOOGLE_CLIENT_SECRET` é sincronizado como secret do Worker quando presente. Sem credenciais, o workflow apenas avisa e não falha. O código e `wrangler.toml` ficam versionados; variáveis públicas (`GOOGLE_CLIENT_ID`, `ALLOWED_ORIGINS`, `ALLOWED_REDIRECT_URIS`) ficam no `wrangler.toml`.
- Produção: Worker `planejamento-auth`, subdomínio `rflucas-personal.workers.dev` (URL `https://planejamento-auth.rflucas-personal.workers.dev`). A gestão da conta Cloudflare pode ser feita pelo MCP oficial da API Cloudflare; a criação do token da API para o GitHub Actions é manual por exigir permissão de API Tokens.

## Consequências

- O login persiste no dispositivo até revogação, mudança de senha ou 6 meses sem uso do refresh token (limite do Google). Em "Testing" do Google Cloud o refresh token expira em 7 dias; o app deve ficar em produção.
- O Worker passa a ser um componente de confiança do login (vê códigos e tokens durante a troca), embora nunca veja dados financeiros. O código é pequeno, sem dependências de runtime e testado com mocks.
- Guardar o refresh token no navegador tem o mesmo limite de segurança do perfil do navegador usado para os dados locais; "Desconectar deste dispositivo" apaga token e chave do IndexedDB.
- Se o Worker ficar indisponível, a sincronização pausa; o app local continua funcionando.

## Alternativas consideradas

- **GIS token model (sem backend):** sem refresh token e com gesto/popup a cada ~1h; não atende o requisito de backup automático.
- **Embutir `client_secret` no app:** viola a política OAuth do Google e expõe o segredo; rejeitado.
- **Trocar para Dropbox (PKCE público com refresh):** tecnicamente viável, mas muda o provedor pedido; pode virar adaptador futuro.
- **Backend de dados próprio:** desnecessário e contrário ao local-first; o Worker é apenas troca de tokens.
