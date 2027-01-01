# Arquitetura

## Visão geral

```text
app/
  index.html            única página; SPA com navegação por hash
  css/                  tokens, layout, componentes
  js/
    core/               domínio puro — sem DOM, sem IndexedDB, sem relógio
      money.js          centavos, parse/formatação, rateio proporcional
      month.js          YYYY-MM, datas, navegação de meses
      model.js          estado inicial, normalização, IDs, validação de backup
      plan.js           plano efetivo por mês, herança e materialização do plano próprio
      planning.js       planos, categorias, cartões, regras, parcelas, recorrentes, lançamentos, receitas recebidas, recebíveis
      wealth.js         objetivos, ativos, posições, aportes, rendimentos, realocações, uso de reserva
      allocations.js    alocações por reserva, sobra real, Emergência/transbordo e confirmação de transferências
      selectors.js      visões derivadas: mês, categoria, fatura, próximos meses, metas
      import.js         CSV canônico, validação, pré-visualização, classificação e commit
      backup.js         envelope de backup, criptografia AES-GCM/PBKDF2, validação
      cloud.js          cofre e snapshots da nuvem (AES-GCM/PBKDF2)
      sync.js           planejador puro de sincronização (push/pull/conflito)
      demo.js           dados sintéticos de demonstração
    cloud/              integração opcional com Google Drive
      config.js         client ID e URL pública do Worker
      oauth.js          Authorization Code + PKCE e chamadas ao Worker
      drive.js          cliente REST mínimo do Drive v3 (drive.file)
      manager.js        orquestra cofre, sync, conflitos, histórico e conexão
    storage.js          IndexedDB (estado + snapshots + cloud) com fallback local
    ui/                 telas: month, entries, import, commitments, wealth, settings
    ui/components.js    dinheiro, datas, diálogos, toasts, ícones
    app.js              store, roteamento, eventos, bootstrap
  assets/               fontes locais, ícone, manifest
  .nojekyll
cloud/auth-worker/      Worker Cloudflare de autenticação OAuth (deploy separado)
  src/index.js          /exchange, /refresh, /health (sem estado e sem dados financeiros)
  wrangler.toml         nome, compatibilidade e variáveis públicas
```

## Fronteiras

- `core/` é determinístico e testável no Node. Recebe `state` e parâmetros; comandos retornam um novo estado sem mutar a entrada. Nada de `Date.now()` ou `crypto.randomUUID()` dentro de regras: IDs, datas e instantes entram como parâmetros (os comandos aceitam defaults gerados pela borda).
- `selectors.js` só calcula. Não grava.
- `ui/` não contém regra financeira; chama comandos e selectores.
- `import.js` é puro: recebe texto CSV, estado e metadados; devolve erros, linhas e novo estado.
- `backup.js` usa Web Crypto (disponível no navegador e no Node 22). A senha nunca é persistida.
- `cloud.js` e `sync.js` são puros: criptografia do cofre/snapshots e decisão de sincronização; nada de DOM, IndexedDB, rede ou relógio. `app/js/cloud/` é a borda que fala com o Worker e o Drive.
- `storage.js` persiste o documento inteiro versionado (`state`), snapshots automáticos antes de restauração/migração e, no store `cloud` (banco versão 2), metadados da nuvem: deviceId, vault, chave não exportável, refresh token, pasta e última revisão sincronizada. Nada disso entra no documento financeiro nem no backup `.pfbk`.

## Modelo de estado

Documento JSON versionado (`schemaVersion: 2`) com `settings`, `categories`, `cards`, `debtors`, `rules`, `plans`, `recurring`, `purchases`, `entries`, `receivedIncomes`, `receivables`, `goals`, `assets`, `positions`, `events`, `importBatches` e `meta`. O schema está implementado em `app/js/core/model.js`; a validação migra documentos v1 automaticamente (objetivos viram `manual` com teto = meta, categorias ganham `goalId: null` e receitas recebidas começam vazias). Mudanças exigem migração testada e ADR (ver [ADR 0012](decisoes/0012-orcamentos-vinculados-a-reservas-e-receitas-recebidas.md)).

`plans` guarda apenas planos próprios (meses editados). A ausência de um mês significa herdar o último plano próprio anterior; a regra fica em `app/js/core/plan.js` (ver [ADR 0010](decisoes/0010-plano-mensal-herdado-ate-edicao.md)).

Cada categoria pode ter `color` hexadecimal; a validação preenche categorias antigas sem cor usando a paleta fixa, sem mudar `schemaVersion`. A cor é aplicada via CSSOM depois do render porque a CSP não permite `style` inline no HTML (ver [ADR 0011](decisoes/0011-cor-por-categoria-com-paleta-e-csp.md)).

## Persistência

- **IndexedDB** `planejamento-financeiro` (versão 2): stores `state` (chave `current`), `snapshots` (autoIncrement) e `cloud` (chave `current`, metadados opcionais da nuvem). Fallback para `localStorage` apenas se IndexedDB não existir (no fallback a `CryptoKey` não é persistida e o cofre é reaberto com senha).
- Preferências efêmeras de interface (mês selecionado, filtros) ficam em `sessionStorage`/memória.
- `navigator.storage.persist()` é solicitado ao abrir, para reduzir risco de despejo pelo navegador.
- **Multi-aba:** cada gravação incrementa `meta.revision`; um `BroadcastChannel` avisa as outras abas, que mostram aviso de recarga. A última gravação vence; formulários abertos devem ser concluídos sem trocar de aba.
- Sem criptografia em repouso no navegador: o perfil do navegador é a fronteira de segurança. Backup exportado é criptografado. Na nuvem opcional, os arquivos no Drive são sempre cifrados; a chave do cofre e o refresh token ficam no IndexedDB do dispositivo.

## Backup

- Envelope: `{format, version, encrypted, exportedAt, kdf, cipher, ciphertext}` (ou `data` para backup interno de teste).
- Criptografia: AES-256-GCM, chave derivada por PBKDF2-HMAC-SHA-256 com sal aleatório de 16 bytes e 310.000 iterações; IV de 12 bytes.
- Exportar atualiza `lastBackupAt` e baixa um arquivo `.pfbk`.
- Restaurar: decifra, valida estrutura, mostra contagem de dados e só substitui após confirmação; antes, grava snapshot local.
- Esquecer a senha torna o backup inutilizável. Não existe recuperação.

## Nuvem opcional (Google Drive)

Ver ADRs [0018](decisoes/0018-nuvem-opcional-google-drive-cofre.md), [0019](decisoes/0019-worker-autenticacao-cloudflare.md) e [0020](decisoes/0020-sincronizacao-por-dispositivo-sem-cas.md).

- **Desligada por padrão.** Sem conectar, nenhuma requisição sai do navegador. O login é um redirecionamento de página inteira para o Google (`Authorization Code + PKCE`); `state` e `code_verifier` ficam só em `sessionStorage` durante o login.
- **Worker de autenticação** (`cloud/auth-worker/`): Worker Cloudflare sem estado, com `/exchange` e `/refresh`, `ALLOWED_ORIGINS` e `ALLOWED_REDIRECT_URIS` em allowlist. O `client_secret` do Google fica como secret do Worker; o Worker não recebe nem guarda dados financeiros e não loga tokens. Deploy automático em `.github/workflows/worker.yml` com secrets do GitHub (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GOOGLE_CLIENT_SECRET`); sem credenciais o workflow apenas avisa.
- **Cofre e snapshots:** pasta visível `Planejamento Financeiro` no Drive com escopo `drive.file`. `cofre.json` guarda só metadados públicos de KDF/salt; a chave AES-256-GCM é derivada por PBKDF2-HMAC-SHA-256 (310.000 iterações) e nunca é enviada. Cada snapshot cifra `{ state, sync }` com IV novo e é validado com `validateStateDoc` ao decifrar. O backup manual `.pfbk` permanece independente.
- **Sincronização:** cada dispositivo escreve só o próprio `estado-<deviceId>.pfc`; o planejador puro decide `push`, `pull`, `noop` ou `conflict`. Conflitos nunca são mesclados nem sobrescritos automaticamente: a interface oferece escolher a versão do Drive ou a local, preservando a preterida em snapshot local e no `historico/` da nuvem. O histórico é gravado no máximo a cada 30 minutos por dispositivo e sempre em resolução de conflito/restauração. Um `pull` aguarda o fechamento de diálogos/edição inline; Web Locks evita sincronizações concorrentes entre abas. Snapshot restaurado do histórico vira uma alteração local a enviar.
- **Ciclo de vida:** “Desconectar deste dispositivo” apaga tokens/chave do IndexedDB e não toca no Drive; “Apagar dados da nuvem” remove os arquivos/pastas criados pelo app mediante confirmação. A pasta pode ser apagada/recriada pelo app; múltiplos dispositivos com dados na primeira conexão exigem escolha explícita.
- **APIs:** Drive REST v3 (`files.list`, `files.get?alt=media`, `files.create` multipart, `files.update` mídia, `files.delete`). Sem biblioteca de runtime; Web Crypto nativo. Limite de upload simples de 4,5 MB com erro amigável.

## Privacidade e segurança

- `Content-Security-Policy` em `index.html`: `default-src 'self'`; `connect-src` permite apenas o próprio app, `https://www.googleapis.com` (Drive) e `https://planejamento-auth.rflucas-personal.workers.dev`; sem scripts inline e sem scripts externos.
- Nenhuma fonte, script, imagem ou estilo externo. Fontes locais.
- Por padrão, nenhuma chamada `fetch`/XHR/WebSocket: a nuvem é opt-in e só o `DriveClient`/OAuth fazem requisições quando o usuário conecta e o app está habilitado. Sem conexão, o app funciona localmente. O service worker, se existir, só cacheia recursos do próprio escopo.
- Nenhum dado financeiro em URL, hash, logs ou telemetria. No OAuth, a URL de retorno contém apenas `code`/`state` de uso único, limpos logo após a troca; o payload financeiro só trafega cifrado para o Drive. O Worker vê apenas códigos/tokens OAuth, nunca o documento.
- Dados reais nunca entram no repositório; fixtures e demo são sintéticos.
- Importações são lidas localmente com `File.text()`. O CSV não é enviado a lugar algum.

## Importação e skills de agente

- O navegador aceita CSV canônico. Extração de PDF/print é responsabilidade de um agente externo usando as skills `importar-fatura` e `importar-debitos` (`.opencode/skills/`) ou os prompts equivalentes em `prompts/`.
- O arquivo gerado contém apenas dados visíveis; o agente não inventa valores nem classifica silenciosamente. A classificação final acontece na pré-visualização do app, com regras do usuário.
- `scripts/validar-csv-importacao.mjs` valida um CSV com o mesmo núcleo (`previewImport`) antes de importar.
- Ver [`importacao.md`](importacao.md) e o ADR [0006](decisoes/0006-importacao-canonica-e-deduplicacao.md).

## Pipeline

Um único workflow em `.github/workflows/pipeline.yml`, disparado por push na `main`:

1. `verify`: `npm ci`, Chromium do Playwright, `npm run check` (sintaxe, tipos, unidade, e2e).
2. `deploy`: depende de `verify`; publica `app/` no GitHub Pages.

O workflow separado `.github/workflows/worker.yml` testa e publica `cloud/auth-worker/` na Cloudflare quando há mudanças no Worker; sem os secrets da Cloudflare ele apenas registra um aviso e não falha.

Sem PR, sem branch de integração. O deploy do Pages nunca roda se a verificação falhar.

## Fora de escopo

Backend de dados próprio, login próprio, outros provedores de nuvem (WebDAV/S3/Dropbox), merge automático/CRDT, service worker obrigatório, PDF nativo, criptografia em repouso dos dados locais, bibliotecas de UI e qualquer dependência de runtime. O Worker de autenticação sem dados financeiros é a exceção deliberada para o OAuth do Google Drive.
