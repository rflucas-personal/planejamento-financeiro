# 0007 — Reservas como posições virtuais com rendimento proporcional

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

A família guarda dinheiro em investimentos reais (CDB, Tesouro Selic etc.) para objetivos (gatas, viagem). Um mesmo investimento pode conter dinheiro de vários objetivos, e o dinheiro real não se move quando o rótulo muda. O valor rende e o saldo é atualizado manualmente. Um gasto pode ser pago pela reserva em vez do salário do mês, e uma meta atingida interrompe aportes.

## Decisão

- **Ativo** tem saldo real atualizado manualmente. **Objetivo** tem meta opcional. **Posição** é a fatia virtual do saldo de um ativo atribuída a um objetivo; o restante é “não alocado”. Invariantes: soma das posições ≤ saldo do ativo, saldo ≥ 0, posição > 0.
- **Aporte** deposita valor real em um ativo, exige que a soma das alocações aos objetivos seja igual ao aporte e registra evento `contribution` (usado como aporte realizado do mês). Não é despesa.
- **Meta** limita o aporte planejado: `efetivo = min(planejado, max(meta − saldoAtual, 0))`; objetivo sem meta usa o valor inteiro. Ao atingir a meta, aportes são pausados e não há retirada automática de excedente.
- **Atualizar saldo** distribui o novo saldo entre as fatias existentes (posições + não alocado) na proporção do saldo anterior; o delta é rendimento (`valuation`), positivo ou negativo. Saldo anterior zero deixa tudo não alocado.
- **Realocação** move valor entre fatias (objetivo ou não alocado) sem alterar saldos dos ativos e sem fazer posições ultrapassarem o saldo.
- **Resgate** retira de uma fatia específica e reduz o saldo real do ativo; não é despesa.
- **Usar reserva em despesa**: lançamento real doméstico positivo pode indicar objetivos e valores; a soma das retiradas é limitada ao valor do lançamento e ao saldo dos objetivos. Cada retirada reduz posições (ordem estável de criação/id) e saldo do ativo, registra `withdrawal` com motivo `reserve_spend`; o restante é financiado pelo salário e consome o orçamento. Excluir o lançamento estorna a retirada.

## Consequências

- A tela Reservas mostra objetivos, ativos, posições por objetivo, percentuais e o histórico de eventos.
- O rendimento é proporcional ao saldo anterior, não há cálculo automático de CDI nem IR (fora do escopo).
- O saldo disponível para uso em reserva é o saldo atual das posições; o aporte planejado do próprio mês não é antecipado.

## Alternativas consideradas

- **Reserva como categoria/orçamento:** misturaria teto de gasto com dinheiro guardado; rejeitado.
- **Uma conta separada por objetivo:** não reflete a realidade de um único investimento dividido entre objetivos.
- **Movimentar dinheiro real na realocação:** não corresponde a nenhuma transação bancária; realocação é apenas rótulo virtual.
