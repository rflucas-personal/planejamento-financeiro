---
name: test-driven-development
description: Guia o ciclo de testes do Planejamento Financeiro com node --test para o núcleo puro e Playwright para fluxos reais de interface em desktop e mobile. Use ao implementar qualquer mudança de comportamento, corrigir bug ou adicionar fluxo de UI.
---

# Test-driven development

O projeto não aceita mudança de comportamento sem teste. Siga o ciclo: **teste vermelho → implementação mínima → teste verde → refatoração**, sempre com dados sintéticos.

## Onde cada teste mora

- `tests/unit/*.test.js` — `node --test`, sem navegador. Cobrem regras determinísticas de `app/js/core/` (dinheiro, meses, planejamento, importação, reservas/investimentos, backup, demo), o cofre/sync da nuvem (`cloud.test.js`, `cloud-sync.test.js`) e o handler do Worker (`worker.test.js`, também via `npm run test:worker`). Usam `ctx = { newId, now }` previsíveis (`tests/unit/helpers.js`).
- `tests/e2e/*.spec.js` — Playwright/Chromium com servidor estático em `http://127.0.0.1:4173`. Cobrem fluxos reais e são a prova de aceite da interface.
- `tests/e2e/helpers.js` — `FIXED_TIME`, `openApp`, `waitSaved`, `gotoRoute`, `openDialog`, `submitDialog`, `fillByLabel`, `createCard`, `createDebtor`, `loadDemo`.

## Regras de teste

- **Dados sintéticos apenas**: nomes como “Supermercado Exemplo”, “Ateliê Exemplo”, “CDB Exemplo”. Nunca dados financeiros reais, de conhecidos ou de clientes.
- **Dinheiro em centavos inteiros** nos unitários (`-18450`); na UI, preencha valores como `1.000,00` e verifique o texto formatado `R$ 1.000,00`.
- **Núcleo determinístico**: nada de `Date.now()` nos testes; injete `now()` fixo no `ctx`. Para UI, use `page.clock.setFixedTime(new Date('2026-08-15T15:00:00.000Z'))` (o `openApp` já faz isso; fuso `America/Sao_Paulo` no Playwright).
- **Um comportamento por teste**, nome em português descrevendo o resultado (“importa fatura…”, “aporte acima do que falta é recusado…”).
- **Testes unitários como especificação**: cubra os casos canônicos de `docs/dominio.md` — parcelas e projeção, vínculo real/previsto sem duplicar, reembolsável fora do orçamento e sem virar receita, reserva insuficiente, meta atingida, rendimento proporcional, realocação virtual, resgate, uso de reserva em despesa e estorno ao excluir, compensação virtual (teto do destino, sobra realizada estável, excesso sinalizado, `netting` preservado no backup), deduplicação de importação, backup/senha errada.
- **E2E**: espere `waitSaved(page)` após ações que persistem; prefira seletores acessíveis (`getByRole`, `getByLabel`) e `data-testid`/`data-action` estáveis; nunca dependa de tempos fixos (`waitForTimeout`). Verifique também privacidade: o `smoke.spec.js` garante zero requisições externas com a nuvem desligada e CSP restritiva — mantenha isso verde. `cloud.spec.js` usa rotas mockadas para Google OAuth/Worker/Drive e cobre conectar, cofre, envio automático, segundo dispositivo, conflito, restauração de histórico e apagar dados; nunca use conta Google real nem dados reais nos testes.
- **Layout**: `responsive.spec.js` verifica 1280×800 e 390×844 sem rolagem horizontal, alvos de 44 px, foco visível, tabelas em cartões e diálogo dentro da tela. Novos componentes precisam passar nesses limites.

## Ciclo prático

1. Rode o teste novo e veja falhar pelo motivo certo.
2. Implemente o mínimo em `app/js/core/` (regra) e/ou `app/js/ui/` + `app/js/app.js` (fluxo).
3. Rode o arquivo específico:
   - `node --test tests/unit/wealth.test.js`
   - `npx playwright test tests/e2e/wealth.spec.js`
4. Refatore mantendo verde.
5. Rode `npm run check` (sintaxe + tipos + unitários + E2E) antes de qualquer commit.

## Depuração

- Falha de E2E: leia o trace/screenshot em `test-results/` (habilitados em falha) e reproduza com `npx playwright test <arquivo> --debug` se precisar.
- Falha de tipos: `npm run check:types` usa `tsc --noEmit` com `checkJs`; corrija anotações JSDoc em vez de desligar a checagem.
- Se um teste unitário e a UI discordarem, a regra está no núcleo: corrija o núcleo e ajuste a UI, nunca duplique a regra na tela.
