# 0012 — Orçamentos vinculados a reservas e receitas recebidas

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

O planejamento precisa proteger reservas de imprevistos: categorias do dia a dia pertencem ao Capital de Giro; Viagem tem orçamento próprio que reduz o aporte; Emergência recebe a sobra real até um teto e transborda para Futura Casa. Também é necessário registrar receitas realmente recebidas e confirmar aportes/resgates como transferências, sem transformá-los em despesa.

## Decisão

- `schemaVersion` passa a 2, com migração automática e testada de documentos v1:
  - `receivedIncomes[]` é adicionado;
  - objetivos antigos recebem `mode: 'manual'`, `capCents = targetCents` e `overflowGoalId: null`, preservando o comportamento anterior;
  - categorias recebem `goalId: null`.
- Objetivos têm `mode` (`manual`, `fixed`, `categories`, `leftover`), `capCents` (teto rígido opcional), `targetCents` (meta de progresso) e `overflowGoalId`.
- Categorias têm `goalId` opcional; orçamentos são agrupados por objetivo.
- `receivedIncomes` guarda receitas recebidas (data, descrição, valor); a competência é o mês da data. A sobra realizada usa a receita recebida, não a planejada.
- Cálculo mensal em `app/js/core/allocations.js`:
  - objetivos `categories`: `aporte = orçamento vinculado − gasto real`, limitado ao espaço até o teto; excesso vira resgate até o saldo e depois descoberto do salário;
  - objetivos `fixed/manual`: aporte planejado limitado ao teto;
  - objetivo `leftover`: recebe a sobra até o teto e transborda o excedente para `overflowGoalId`;
  - falta de receita mostra falta e zera a Emergência, sem cortar aportes automaticamente.
- Aporte e resgate são **transferências**: alteram saldos/posições e o fluxo de caixa do mês, mas não entram em orçamento, despesa ou receita. Não existe categoria de despesa "Aporte".
- `confirmMonthMovements` registra transferências confirmadas com valores editáveis, podendo ser executado de novo para calcular apenas o delta pendente. Eventos de contribuição carregam `allocationKind` (`plan`, `emergency`, `overflow`); resgates por excesso usam `withdrawal` com motivo `goal_overage`.

## Consequências

- O Capital de Giro absorve excessos de gastos do dia a dia sem mexer em Aposentadoria, Viagem, Emergência ou Futura Casa, até o limite do saldo.
- Futura Casa continua recebendo mesmo após a meta de R$ 300.000,00; Emergência e Capital de Giro param nos respectivos tetos.
- O mês mostra orçamentos agrupados por reserva, totais planejados e realizados, e pendências de confirmação.
- Backups antigos v1 continuam restauráveis e são migrados ao validar.

## Alternativas consideradas

- **Categoria de despesa "Aporte":** poluiria orçamento e realizado, contrariando a regra de que aporte não é despesa.
- **Alterar saldos automaticamente:** poderia divergir do saldo real dos investimentos; a confirmação explícita mantém controle.
- **Bump de schema sem migração:** quebraria backups e documentos existentes.
