# 0002 — Dinheiro em centavos inteiros e competência por forma de pagamento

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

A planilha original misturava valores em reais com decimais e datas de compra como referência de mês. A maior parte dos gastos está em cartão de crédito, cuja fatura vence no mês seguinte ao das compras; débito, PIX e dinheiro saem na hora. Erros de ponto flutuante e mês errado tornariam a sobra planejada não confiável.

## Decisão

- Todo valor é inteiro em centavos (`amountCents`). A conversão de texto para centavos acontece uma vez na borda (`parseAmountToCents`); somas e rateios usam apenas inteiros (`allocateProportional` pelo método do maior resto).
- Internamente despesas são positivas e estornos negativos.
- **Competência**: lançamento de cartão pertence ao mês de vencimento da fatura; débito, PIX e dinheiro pertencem ao mês da data.
- No CSV canônico o sinal é invertido em relação ao modelo interno: `-12345` é gasto e `4500` é estorno. A inversão ocorre só em `core/import.js`.

## Consequências

- Somas são exatas e determinísticas em qualquer plataforma.
- Importações de cartão exigem que o usuário informe cartão e mês de vencimento antes de pré-visualizar.
- A UI precisa traduzir o sinal interno (despesa positiva) para a leitura “menos R$” e o CSV para o sinal de despesa.

## Alternativas consideradas

- **Float em reais:** rejeitado por erros de arredondamento em somas e rateios.
- **Usar a data da compra como competência do cartão:** rejeitado; faria gastos de fim de mês caírem no orçamento errado.
