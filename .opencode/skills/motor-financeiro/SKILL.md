---
name: motor-financeiro
description: Implementa e revisa regras financeiras do núcleo puro em app/js/core/ do Planejamento Financeiro. Use ao alterar cálculos de mês, orçamento, parcelas, recorrências, importação, reembolsáveis, reservas, investimentos ou rendimento proporcional.
---

# Motor financeiro

Leia `docs/dominio.md` (vocabulário, regras e invariantes) e os testes em `tests/unit/` antes de tocar em `app/js/core/`. Em dúvida, os testes canônicos são a especificação executável.

## Contrato do núcleo

- Arquivos em `app/js/core/`: `money.js`, `month.js`, `model.js`, `plan.js`, `planning.js`, `occurrences.js`, `allocations.js`, `wealth.js`, `selectors.js`, `import.js`, `backup.js`, `cloud.js`, `sync.js`, `demo.js`. Sem DOM, sem IndexedDB, sem relógio, sem rede. `cloud.js` e `sync.js` cuidam do cofre cifrado e do planejador de sincronização, não de regras financeiras.
- Comandos recebem `(state, params, ctx)` com `ctx = { newId(prefix), now() }`; clonam o estado, validam entradas e lançam `Error` com mensagem em português exibível ao usuário. Nunca mutam a entrada.
- `selectors.js` só calcula visões derivadas (mês, categorias, faturas, próximos meses, metas, posições); não grava.
- Dinheiro é sempre inteiro em centavos (`amountCents`). Use `allocateProportional` (maior resto) para rateios; a soma das partes é sempre igual ao total.
- Despesas são positivas internamente; estornos são negativos. No CSV canônico o sinal é invertido (`-12345` = gasto; `4500` = estorno). A conversão acontece só em `core/import.js`.

## Regras que sempre valem

- **Competência**: cartão usa o mês de vencimento da fatura; débito/PIX/dinheiro usa o mês da data.
- **Orçamento** é teto da categoria: recorrentes e parcelas previstas ocupam o teto, não somam por cima; previsto não é somado ao realizado.
- **Parcelas**: `n` vence em `addMonths(primeiraFatura, n - 1)`; só é prevista a partir de `forecastFromMonth`; se há lançamento real vinculado `{purchaseId, number}`, a previsão some. Compra importada com `n/total` retrocede `primeiraFatura` para `mêsDaFatura - (n - 1)`.
- **Recorrente**: vale de `startMonth` a `endMonth`, se ativo; se há lançamento real com `recurringId` no mês, a previsão some.
- **Reembolsável**: só em lançamento real positivo, exige devedor, não usa reserva, fica fora do orçamento/sobra/receita e gera exatamente um recebível com baixa integral. Recebível quitado não é receita; baixa de recebível não altera receita nem orçamento.
- **Reserva/aporte**: aporte exige soma das alocações igual ao valor e não é despesa; o teto (`capCents`) limita o aporte planejado (`efetivo = min(planejado, max(capCents - saldo, 0))`); `targetCents` é só progresso e meta atingida não retira excedente.
- **Sobra e transbordo**: o objetivo `leftover` recebe a sobra realizada até o teto; o transbordo também respeita o espaço do objetivo de destino e o excedente fica no caixa (`pendingOverflowBlockedCents` / `blockedOverflowCents`).
- **Compensação virtual**: `planMonthStrategy` casa resgates pendentes com aportes pendentes por realocação dentro do mesmo investimento e grava evento `netting`; abate só a pendência do mesmo tipo no destino (`nettedInPlanCents`, `nettedInOverflowCents`); é neutro em caixa, não altera o saldo do investimento e não entra em transferências; `onlyNetting` aplica só as realocações; compensação aplicada não é revertida — o excesso aparece em `nettedOverCents`.
- **Atualizar saldo**: distribui o novo saldo entre fatias existentes na proporção do saldo anterior; delta é rendimento (`valuation`), inclusive negativo. Saldo anterior zero → tudo não alocado.
- **Realocação**: só muda rótulos entre fatias; não altera saldo real nem ultrapassa o saldo do ativo.
- **Resgate**: retira de uma fatia específica e reduz o saldo do ativo; não é despesa.
- **Usar reserva em despesa**: só em lançamento real doméstico positivo; soma das retiradas ≤ valor do lançamento e ≤ saldo dos objetivos; cada retirada reduz posições (ordem estável) e saldo do ativo e registra `withdrawal` com motivo `reserve_spend`; o restante é financiado pelo salário. Excluir o lançamento devolve a reserva (posição/saldo/evento estornados).
- **Importação**: `fingerprint` determinístico inclui tipo, cartão/mês quando cartão, data, descrição normalizada, valor e parcela; ocorrências idênticas no mesmo arquivo recebem ordinal `#1`, `#2`; reimportar não duplica. Qualquer linha com erro bloqueia a importação inteira (`ok: false`).

## Invariantes para testar

1. Soma das posições de um ativo ≤ saldo do ativo; saldo ≥ 0; posições > 0.
2. Soma das retiradas de reserva de um lançamento ≤ valor do lançamento.
3. Lançamento reembolsável não tem retirada de reserva e tem exatamente um recebível.
4. Parcela prevista e lançamento real vinculado nunca aparecem juntos.
5. Aporte não altera orçamento nem sobra; recebível quitado não altera receita.
6. Soma das partes de um rateio proporcional = total.
7. Compensação virtual não altera o saldo do investimento; a soma das posições do investimento é preservada.
8. Transbordo e compensação nunca ultrapassam o teto do objetivo de destino; o excedente fica no caixa do mês.
9. Compensação abate só a pendência do mesmo tipo (planejado, sobra ou transbordo) no objetivo de destino.

## Fluxo

1. Leia `docs/dominio.md` e os testes existentes.
2. Escreva primeiro o teste unitário determinístico em `tests/unit/` (dados sintéticos, `ctx` fixo com IDs e instantes previsíveis).
3. Implemente a regra no núcleo puro.
4. Rode `npm run test:unit` e `npm run check:types`.
5. Se a regra mudar o comportamento visível, atualize a UI e o teste E2E correspondente.
6. Atualize `docs/dominio.md` quando a regra ou o vocabulário mudar.
