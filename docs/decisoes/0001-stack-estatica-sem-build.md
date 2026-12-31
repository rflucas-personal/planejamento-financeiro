# 0001 — Stack estática sem build e sem dependências de runtime

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

O app precisa ser público, barato de manter, auditável e privado: dados financeiros ficam só no navegador. O projeto é implementado de ponta a ponta por agentes de IA, então leitura e escrita direta dos arquivos importam mais do que abstrações de framework. Precisa rodar como site comum no GitHub Pages.

## Decisão

- Somente HTML, CSS e ES Modules nativos, servidos como estão de `app/`. Sem etapa de build, bundler ou transpilador.
- Sem dependências de runtime. Ferramentas de desenvolvimento (`@playwright/test`, `typescript`, `@types/node`) ficam em `devDependencies`.
- Publicação no GitHub Pages via Actions, enviando a pasta `app/` como artefato estático.
- Interface em português do Brasil, sem framework de UI: renderização por templates de string com `esc()` e delegação de eventos por `data-action`.

## Consequências

- Zero superfície de supply chain em produção e deploy simples (um `upload-pages-artifact`).
- Sem HMR/JSX; a verificação depende de `node --check`, `tsc --noEmit` com `checkJs` e Playwright.
- Qualquer biblioteca de terceiros exige justificativa forte e ADR próprio.

## Alternativas consideradas

- **React/Vue/Svelte com Vite:** trariam build, dependências de runtime e mais superfície para um app de uma página.
- **TypeScript compilado:** adicionaria etapa de build; o projeto usa JSDoc + `tsc --noEmit` para checagem sem emitir.
