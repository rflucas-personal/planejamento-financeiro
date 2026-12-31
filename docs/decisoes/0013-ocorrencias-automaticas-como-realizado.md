# 0013 — Parcelas e recorrências como ocorrências automáticas realizadas

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

Compras parceladas e despesas recorrentes eram projetadas como “Previsto” e só entravam no realizado depois de um lançamento manual ou importado. Isso obrigava o usuário a lançar cada parcela/recorrência mês a mês e deixava os meses futuros sem o gasto já comprometido no realizado e no orçamento.

## Decisão

- `computeMonth` deriva ocorrências automáticas (`auto: true`, `autoKind: installment|recurring`) de compras parceladas e recorrências ativas dentro de `entries`, e elas contam como gasto realizado, consumo de orçamento e alocações como qualquer lançamento.
- Não existe mais botão “Lançar” para parcelas ou recorrências nem linhas “Previsto” separadas.
- Se já houver lançamento real vinculado à parcela/recorrência no mês, a ocorrência automática correspondente não é gerada; o lançamento real (inclusive importado) assume o lugar dela.
- Exclusão pontual de uma ocorrência grava `purchase.skippedInstallments[]` ou `recurring.skippedMonths[]` via `skipAutoOccurrence`, sem apagar o compromisso. Se houver lançamento real vinculado, a exclusão deve ser feita no lançamento real.
- Os campos novos são aditivos no documento e normalizados em `validateStateDoc` para documentos existentes (schema 2 permanece compatível).

## Consequências

- A tela Mês, Lançamentos, Compromissos, orçamentos, alocações e projeção mostram parcelas e recorrências como realizado automático.
- Importações futuras que reconhecem uma parcela/recorrência criam o lançamento real e substituem a ocorrência automática daquele mês, mantendo a deduplicação por impressão digital e por vínculo.
- O usuário não edita a ocorrência automática inline; para mudar ou cancelar um mês, exclui a ocorrência. Para alterar o modelo recorrente, edita a recorrência; para reclassificar a compra parcelada, edita a categoria de um lançamento real vinculado ou usa a importação com override.
- Excluir uma compra parcelada sem lançamentos reais remove todas as ocorrências automáticas do cronograma; recorrências pausadas ou sem lançamentos deixam de gerar ocorrências futuras.

## Alternativas consideradas

- Materializar automaticamente lançamentos reais a cada abertura de mês: criaria histórico artificial e dificultaria mudanças no cronograma.
- Manter o botão “Lançar” para confirmar caso a caso: contraria o fluxo pedido e mantém meses futuros fora do realizado.
- Guardar cada ocorrência como lançamento real no estado: duplicaria dados e exigiria sincronizar exclusões/edições com o modelo de origem.
