---
name: decisao-tecnica
description: Registra e avalia decisões de arquitetura, dependências e esquema de dados do Planejamento Financeiro. Use ao mudar o schema, adicionar dependência de desenvolvimento, alterar persistência, backup, CSP ou estrutura de módulos; toda decisão relevante vira ADR em docs/decisoes/.
---

# Decisão técnica

Leia `docs/arquitetura.md` e os ADRs em `docs/decisoes/` antes de mudar algo estrutural.

## Quando criar um ADR

Crie um arquivo `docs/decisoes/NNNN-titulo-curto.md` (numeração sequencial, título em kebab-case) quando a mudança afetar:

- schema do documento (`schemaVersion`), migração ou validação de backup;
- formato do CSV canônico ou regras de deduplicação;
- persistência (IndexedDB, snapshots, fallback, multi-aba);
- criptografia/backup ou política de privacidade/CSP;
- escolha de tecnologia ou qualquer dependência (mesmo que só de desenvolvimento);
- fronteira entre `core/`, `ui/`, `storage.js` e `app.js`.

Estrutura mínima:

```markdown
# NNNN — Título

- **Status:** aceito | substituído por NNNN
- **Data:** AAAA-MM-DD

## Contexto
## Decisão
## Consequências
## Alternativas consideradas
```

Atualize o índice em `docs/decisoes/README.md`.

## Regras de arquitetura

- **`core/` é puro**: sem DOM, IndexedDB, `Date.now()`, `crypto.randomUUID()`, `fetch` ou relógio. IDs, datas e instantes entram pela borda via `ctx = { newId(prefix), now() }`. Comandos retornam novo estado clonado, sem mutar a entrada.
- **Dinheiro**: inteiro em centavos; nunca float para somar. Entradas são convertidas uma vez na borda (`parseAmountToCents`).
- **Sem framework, sem build, sem dependência de runtime**: apenas HTML, CSS e ES Modules servidos como estão. Ferramentas de desenvolvimento ficam em `devDependencies`.
- **Sem rede por padrão**: CSP em `app/index.html` com `default-src 'self'`; `connect-src` permite apenas o próprio app, `https://www.googleapis.com` e o Worker de autenticação. A nuvem é opt-in: sem conectar, nenhuma chamada `fetch`/XHR/WebSocket/telemetria pode ocorrer. Fontes e ícones são locais.
- **Privacidade**: nenhum dado financeiro real em código, testes, issues, commits, prints ou fixtures; backups `.pfbk`, `.csv`, `.pdf`, `.xlsx` são ignorados pelo `.gitignore`.
- **Dados do documento**: `schemaVersion: 2`, validado por `validateStateDoc` ao carregar e ao restaurar backup (documentos v1 são migrados). Mudança de schema exige migração testada e ADR.
- **Backup**: AES-256-GCM + PBKDF2-HMAC-SHA-256 (310.000 iterações, salt 16 bytes, IV 12 bytes). A senha nunca é armazenada; alterar parâmetros criptográficos exige ADR e teste.
- **Nuvem opcional**: regras em `docs/decisoes/0018..0020`. `app/js/core/cloud.js` e `sync.js` são puros; `app/js/cloud/` é a única borda com `fetch` (Worker + Google Drive). O Worker fica em `cloud/auth-worker/`, é sem estado, sem dados financeiros, com `client_secret` apenas em secret do Worker/CI; `GOOGLE_CLIENT_ID`, `ALLOWED_ORIGINS` e `ALLOWED_REDIRECT_URIS` são públicos no `wrangler.toml`. Tokens, chave do cofre e metadados de sync ficam no store `cloud` do IndexedDB (banco versão 2), fora do documento e do `.pfbk`.
- **Multi-aba**: `meta.revision` incrementa a cada gravação; `BroadcastChannel('planejamento-financeiro')` avisa outras abas, que avisam o usuário e recarregam sob demanda. Última gravação vence; não tente merge automático.

## Dependências

Antes de adicionar qualquer pacote, pergunte: resolve um problema de desenvolvimento real e não pode ser substituído por algo da plataforma ou por ~30 linhas? Registre a motivação no ADR. Dependências de runtime são proibidas.
