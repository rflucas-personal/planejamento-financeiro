# 0014 — Importação atualiza o valor da recorrência no mês

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

As recorrências automáticas usam um valor base mensal, mas o valor real pode variar de um mês para outro (ex.: conta de luz, personal trainer, faxina). Ao importar a fatura ou extrato do mês, a linha correspondente precisa reconhecer a recorrência mesmo com descrição diferente do cadastro ou valor alterado, sem duplicar a ocorrência automática.

## Decisão

- `findMatchingRecurring` continua filtrando candidatas por modelo ativo, competência e forma/cartão, e passa a considerar também as descrições dos lançamentos reais já vinculados à recorrência como aliases de descrição.
- O casamento por descrição/alias vale mesmo quando o valor importado difere do valor base; valor e categoria servem de desempate quando há mais de uma candidata.
- O lançamento real importado herda a categoria da recorrência, recebe `recurringId` e substitui a ocorrência automática daquele mês, passando a ser o gasto realizado da categoria naquele mês com o valor importado.
- Os meses seguintes continuam usando o valor base da recorrência até que sejam importados.

## Consequências

- Importar uma fatura com valor diferente atualiza apenas o mês importado; o modelo e os outros meses permanecem inalterados.
- Reimportar a mesma movimentação no mês continua marcando duplicado e não cria outro lançamento.
- Casos como `Personal trainer` cadastrado com esse nome e importado como `INFPAY* AMANDA LAURA` passam a ser reconhecidos depois que o primeiro lançamento real é vinculado.

## Alternativas consideradas

- Editar o valor base da recorrência na importação: alteraria também meses passados/futuros e distorceria o histórico.
- Exigir valor igual para vincular: impediria reconhecer contas variáveis e geraria duplicidade com a ocorrência automática.
- Criar outro lançamento sem vínculo: duplicaria o gasto no orçamento da categoria.
