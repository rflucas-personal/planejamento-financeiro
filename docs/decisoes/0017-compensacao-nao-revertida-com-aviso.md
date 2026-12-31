# 0017 — Compensação aplicada não é revertida; o excesso é sinalizado

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

A compensação virtual ([ADR 0015](0015-compensacao-virtual-de-reservas.md)) grava eventos `netting` e move posições. O mês pode mudar depois: um lançamento é editado, excluído ou reimportado, e o excesso que justificava o resgate compensado deixa de existir. Sem reconciliação, o objetivo de origem fica com menos saldo do que o mês justifica, sem aviso e sem caminho de volta.

## Decisão

- A compensação aplicada não é revertida automaticamente: não há comando de estorno de `netting` nesta versão.
- `computeAllocations` expõe o excesso por linha (`nettedOverOutCents` quando `nettedOutCents > rawWithdrawalCents`; `nettedOverInCents` quando `nettedInCents > rawContributionCents` em objetivos que não são de sobra) e no total (`nettedOverCents`).
- O excesso não cria pendência nova nem altera saldos; ele é sinalizado na tabela de alocações da tela Mês, no diálogo “Melhor estratégia” (antes de reaplicar) e no histórico de Reservas.
- Objetivos de sobra (`leftover`) não recebem `nettedOverInCents`: o valor bruto deles é derivado do caixa do mês e não é comparável com a compensação já aplicada.

## Consequências

- O usuário descobre que a compensação ficou acima do mês e pode corrigir o mês, sem que o app desfaça movimentações sozinho.
- Reverter continua possível apenas por realocação virtual manual entre objetivos, que é uma decisão explícita do usuário.
- Um estorno automático no futuro exige comando próprio, teste e nova ADR.

## Alternativas consideradas

- **Estorno automático do `netting` quando o mês muda:** reverteria posições sem ação do usuário e poderia contradizer decisões já aplicadas; fica para uma decisão futura.
- **Recalcular a compensação silenciosamente:** esconderia a diferença entre o que foi aplicado e o que o mês justifica.
