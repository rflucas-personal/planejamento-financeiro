# 0008 — Reembolsáveis fora do orçamento e baixa integral

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

Compras para o Ateliê Bonjour e para outras pessoas são lançadas nos mesmos cartões da casa. Elas não são gasto doméstico nem devem distorcer o orçamento; viram valores a receber. O MVP precisa de controle simples de quem deve, sem fluxo de caixa completo nem conciliação bancária.

## Decisão

- Um lançamento real positivo pode ser marcado como **reembolsável** com um devedor. Não pode ter retirada de reserva e não é permitido em estorno.
- Lançamento reembolsável fica **fora** do consumo de orçamento, do gasto doméstico, da sobra realizada e da receita. A fatura do mês mostra total, parte doméstica e parte reembolsável.
- Cada reembolsável gera exatamente um recebível em aberto pelo valor integral. A baixa é **integral** (`settled = true`), sem baixa parcial, rateio ou juros.
- **Recebimento não é receita**: quitar um recebível não altera receita planejada, orçamento nem sobra.
- Um recebível quitado não pode ser excluído junto com o lançamento nem ter valor/devedor alterado sem desfazer a baixa antes; o núcleo bloqueia a exclusão e a edição recalcula o recebível.
- A importação pode marcar linhas como reembolsáveis na pré-visualização, exigindo um devedor cadastrado.

## Consequências

- O resumo de recebíveis em aberto mostra por devedor o total pendente e o histórico de quitados.
- Não há controle de data de pagamento além da baixa integral.
- O total da fatura inclui as duas partes, mas o orçamento só enxerga a parte doméstica.

## Alternativas consideradas

- **Baixa parcial/rateio:** adicionaria conciliação de pagamentos e juros; adiado para depois da 1.0.
- **Tratar reembolso como receita:** distorceria a renda planejada e a sobra do mês.
- **Categoria “Reembolsável”:** ainda competiria com o teto do orçamento e não geraria o valor a receber.
