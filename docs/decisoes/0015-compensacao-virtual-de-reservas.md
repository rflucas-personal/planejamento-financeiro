# 0015 — Compensação virtual entre reservas no mês

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

No fechamento de um mês pode haver ao mesmo tempo resgate pendente de uma reserva vinculada a orçamento (excesso de gasto) e aporte pendente de outro objetivo. Executar os dois como movimentações reais tira dinheiro de um investimento e coloca de volta, sujeitando o patrimônio a custos e fricções desnecessárias (IOF em resgate curto, taxas, come-cotas, tempo de liquidação) mesmo quando o dinheiro poderia permanecer investido.

## Decisão

- O núcleo puro expõe `planMonthStrategy(state, mês)` para calcular, sem alterar o estado, a melhor compensação entre resgates e aportes pendentes do mês.
- A compensação casa resgates e aportes de maior valor primeiro, limitada por: valor pendente de cada lado, posição do objetivo de origem em cada investimento, teto do objetivo de destino e proibição de compensar um objetivo consigo mesmo.
- Cada compensação move só a posição virtual dentro do mesmo investimento e registra um evento aditivo `netting` (`assetId`, `fromGoalId`, `toGoalId`, `amountCents`, `allocationKind`, `month`, `date`, `note`, `source`). O saldo real do investimento não muda.
- `computeAllocations` reconhece `netting` como confirmado para origem e destino, abatendo as pendências, mas mantém o evento fora dos totais de caixa e dos totais de aportes/resgates reais. `withdrawalsMadeCents`, `contributionsMadeCents`, `withdrawalsAvailableCents` e os destinos de sobra continuam contando apenas movimentações reais.
- `applyMonthStrategy(state, { month, assetId }, ctx)` aplica as compensações e o que restar de aportes/resgates reais em uma única gravação. Aportes restantes exigem investimento de destino; resgates restantes saem das posições de origem.
- O schema permanece `schemaVersion: 2`; o novo tipo de evento é aditivo e não altera campos existentes.

## Consequências

- O usuário vê na tela Mês uma proposta clara de realocações virtuais e o que ainda precisa ser movimentado de verdade, e pode aplicar tudo de uma vez.
- O saldo dos investimentos só muda pelo que restar de aportes e resgates reais.
- O histórico de Reservas mostra “Compensação virtual em [investimento]: origem → destino”.
- O app não calcula IOF, taxas ou impostos; a economia é consequência de evitar a movimentação real quando possível.

## Alternativas consideradas

- **Resgatar e aportar de verdade e só mostrar o líquido:** ainda executa as duas transferências reais e não resolve o custo.
- **Compensar entre investimentos diferentes sem mover dinheiro:** mudaria a instituição/custódia do patrimônio; exigiria transferência real, fora do escopo de realocação virtual.
- **Guardar o valor compensado como um aporte e um resgate normais:** poluiria os totais de movimentações reais e o fluxo de caixa com dinheiro que nunca saiu do investimento.
