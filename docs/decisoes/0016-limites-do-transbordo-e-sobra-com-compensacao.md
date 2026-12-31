# 0016 — Limites do transbordo e sobra realizada com compensação

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

A [ADR 0015](0015-compensacao-virtual-de-reservas.md) introduziu a compensação virtual entre reservas. Ao exercitar a estratégia com objetivos de sobra e transbordo, três problemas apareceram:

- o transbordo da Emergência era calculado sem olhar o espaço do objetivo de destino; com destino com teto, `applyMonthStrategy` (e `confirmMonthMovements`) lançava “O teto já foi atingido” e **nada era gravado**;
- aplicar a estratégia com destino na Emergência reduzia a “Sobra realizada” do mês, porque os resgates compensados deixavam de ser pendentes — sem que nenhum dinheiro tivesse se movido;
- a compensação abatia a pendência do destino por objetivo, sem distinguir o tipo: um `netting` de transbordo quitava também o aporte planejado do mesmo objetivo.

## Decisão

- `computeAllocations` limita `pendingOverflowContributionCents` ao espaço do objetivo de destino (`capCents − saldo − aporte planejado pendente − transbordo já atribuído`). O excedente fica no caixa do mês e aparece em `pendingOverflowBlockedCents` (linha) e `blockedOverflowCents` (total).
- `contributionMap` separa a compensação por tipo (`nettedInPlanCents`, `nettedInOverflowCents`); só o `netting` do tipo `plan` abate o aporte planejado do objetivo de destino.
- `realizedLeftoverGeneratedCents` soma de volta os resgates compensados cujo destino é sobra ou transbordo (`nettedToDestinationCents`), mantendo a sobra realizada estável ao aplicar a estratégia.
- Aportes e resgates reais confirmados continuam abatendo a pendência do objetivo como antes; a mudança vale para a compensação virtual e para o teto do transbordo.

## Consequências

- A estratégia e a confirmação do mês deixam de falhar por transbordo acima do teto; o excedente é informado e permanece no caixa.
- A sobra realizada não encolhe quando a compensação vai para a Emergência ou para o transbordo.
- Um objetivo que recebe transbordo compensado continua com o aporte planejado pendente, como se a compensação não tivesse acontecido.
- Documentação e testes cobrem os três casos (`tests/unit/strategy.test.js`, `tests/unit/allocations.test.js`).

## Alternativas consideradas

- **Deixar o erro aparecer na hora de aplicar:** o usuário vê uma pendência que nunca consegue confirmar, e perde a gravação inteira.
- **Descartar o excedente do transbordo:** esconderia dinheiro que continua no caixa do mês.
- **Abater qualquer compensação em qualquer pendência do destino:** mais simples, mas mistura planejado, sobra e transbordo no mesmo objetivo e produz pendências erradas.
