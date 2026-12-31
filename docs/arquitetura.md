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
      demo.js           dados sintéticos de demonstração
    storage.js          IndexedDB (estado + snapshots) com fallback local
    ui/                 telas: month, entries, import, commitments, wealth, settings
    ui/components.js    dinheiro, datas, diálogos, toasts, ícones
    app.js              store, roteamento, eventos, bootstrap
  assets/               fontes locais, ícone, manifest
  .nojekyll
```

## Fronteiras

- `core/` é determinístico e testável no Node. Recebe `state` e parâmetros; comandos retornam um novo estado sem mutar a entrada. Nada de `Date.now()` ou `crypto.randomUUID()` dentro de regras: IDs, datas e instantes entram como parâmetros (os comandos aceitam defaults gerados pela borda).
- `selectors.js` só calcula. Não grava.
- `ui/` não contém regra financeira; chama comandos e selectores.
- `import.js` é puro: recebe texto CSV, estado e metadados; devolve erros, linhas e novo estado.
- `backup.js` usa Web Crypto (disponível no navegador e no Node 22). A senha nunca é persistida.
- `storage.js` persiste o documento inteiro versionado (`state`) e snapshots automáticos antes de restauração/migração.

## Modelo de estado

Documento JSON versionado (`schemaVersion: 2`) com `settings`, `categories`, `cards`, `debtors`, `rules`, `plans`, `recurring`, `purchases`, `entries`, `receivedIncomes`, `receivables`, `goals`, `assets`, `positions`, `events`, `importBatches` e `meta`. O schema está implementado em `app/js/core/model.js`; a validação migra documentos v1 automaticamente (objetivos viram `manual` com teto = meta, categorias ganham `goalId: null` e receitas recebidas começam vazias). Mudanças exigem migração testada e ADR (ver [ADR 0012](decisoes/0012-orcamentos-vinculados-a-reservas-e-receitas-recebidas.md)).

`plans` guarda apenas planos próprios (meses editados). A ausência de um mês significa herdar o último plano próprio anterior; a regra fica em `app/js/core/plan.js` (ver [ADR 0010](decisoes/0010-plano-mensal-herdado-ate-edicao.md)).

Cada categoria pode ter `color` hexadecimal; a validação preenche categorias antigas sem cor usando a paleta fixa, sem mudar `schemaVersion`. A cor é aplicada via CSSOM depois do render porque a CSP não permite `style` inline no HTML (ver [ADR 0011](decisoes/0011-cor-por-categoria-com-paleta-e-csp.md)).

## Persistência

- **IndexedDB** `planejamento-financeiro`: store `state` (chave `current`) e store `snapshots` (autoIncrement). Fallback para `localStorage` apenas se IndexedDB não existir.
- Preferências efêmeras de interface (mês selecionado, filtros) ficam em `sessionStorage`/memória.
- `navigator.storage.persist()` é solicitado ao abrir, para reduzir risco de despejo pelo navegador.
- **Multi-aba:** cada gravação incrementa `meta.revision`; um `BroadcastChannel` avisa as outras abas, que mostram aviso de recarga. A última gravação vence; formulários abertos devem ser concluídos sem trocar de aba.
- Sem criptografia em repouso no navegador: o perfil do navegador é a fronteira de segurança. Backup exportado é criptografado.

## Backup

- Envelope: `{format, version, encrypted, exportedAt, kdf, cipher, ciphertext}` (ou `data` para backup interno de teste).
- Criptografia: AES-256-GCM, chave derivada por PBKDF2-HMAC-SHA-256 com sal aleatório de 16 bytes e 310.000 iterações; IV de 12 bytes.
- Exportar atualiza `lastBackupAt` e baixa um arquivo `.pfbk`.
- Restaurar: decifra, valida estrutura, mostra contagem de dados e só substitui após confirmação; antes, grava snapshot local.
- Esquecer a senha torna o backup inutilizável. Não existe recuperação.

## Privacidade e segurança

- `Content-Security-Policy` restritiva em `index.html`: `default-src 'self'`; sem `connect-src` externo; sem scripts inline.
- Nenhuma fonte, script, imagem ou estilo externo. Fontes locais.
- Nenhuma chamada `fetch`/XHR/WebSocket no app. O service worker, se existir, só cacheia recursos do próprio escopo.
- Nenhum dado financeiro em URL, hash, logs ou telemetria.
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

Sem PR, sem branch de integração. O deploy nunca roda se a verificação falhar.

## Fora de escopo

Backend, sincronização, service worker obrigatório, PDF nativo, criptografia em repouso, bibliotecas de UI e qualquer dependência de runtime.
