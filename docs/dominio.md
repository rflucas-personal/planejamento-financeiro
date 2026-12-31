# Domínio financeiro

Este documento define o vocabulário e as regras que o núcleo puro (`app/js/core/`) implementa. Em caso de dúvida, os testes canônicos em `tests/unit/` são a especificação executável.

## Vocabulário

| Termo | Significado |
|---|---|
| **Mês de competência** | Mês `YYYY-MM` ao qual a despesa pertence no orçamento. Cartão: mês de vencimento da fatura. Débito/PIX/dinheiro: mês da data. |
| **Plano do mês** | Receitas planejadas, orçamentos por categoria e aportes planejados por objetivo. |
| **Categoria** | Classificação da despesa, com um grupo de exibição (ex.: Moradia, Alimentação) e uma cor hexadecimal opcional para o marcador visual nas tabelas. Documentos antigos sem cor recebem cores da paleta ao serem validados. |
| **Orçamento** | Teto de gasto do salário em uma categoria naquele mês. Recorrentes e parcelas previstas ocupam esse teto; não são somados por cima. |
| **Compra parcelada** | Compra única no cartão com cronograma de parcelas mensais a partir da primeira fatura. |
| **Parcela prevista** | Valor futuro gerado pelo cronograma de uma compra que ainda não foi baixado por um lançamento real. |
| **Recorrente** | Modelo mensal de despesa prevista (aluguel, energia). Não é um lançamento real. |
| **Lançamento real** | Fato de despesa já ocorrido: linha de fatura, débito, PIX ou dinheiro. Pode ser estorno (valor negativo). |
| **Reembolsável** | Lançamento real cujo valor será cobrado de terceiro. Fica fora do orçamento doméstico e gera um recebível. |
| **Recebível** | Valor a receber de um devedor, com baixa integral. O recebimento não é receita. |
| **Reserva / objetivo** | Dinheiro separado para uma finalidade, com meta opcional. Não é categoria nem orçamento. |
| **Ativo / investimento** | Dinheiro real guardado (CDB, Selic, dinheiro). Tem saldo e data de atualização. |
| **Posição** | Parcela virtual do saldo de um ativo atribuída a um objetivo. A soma das posições de um ativo nunca excede o saldo; a diferença é “não alocado”. |
| **Aporte** | Transferência real de dinheiro para um ativo, alocada a um ou mais objetivos. Não é despesa. |
| **Rendimento** | Variação do saldo de um ativo informada manualmente. É distribuída proporcionalmente às posições existentes. |
| **Realocação virtual** | Mudança de rótulos entre objetivos/ativos sem alterar saldos reais. |

## Dinheiro e arredondamento

- Todo valor é inteiro em centavos (`amountCents`). Entradas do usuário são convertidas uma vez na borda.
- Despesas são positivas; estornos e créditos são negativos.
- Aportes, resgates, saldos e posições nunca são negativos.
- Rateios proporcionais usam o método do maior resto, com desempate estável pela ordem da lista. A soma das partes é sempre igual ao total.

## Plano do mês e orçamento

- `plans[YYYY-MM]` guarda `incomes[]`, `budgets{categoryId: cents}` e `contributions{goalId: cents}`.
- **Plano herdado:** o plano efetivo de um mês é o último plano explícito com chave `<= mês`; se não houver nenhum anterior, é vazio. Assim, o planejamento e os orçamentos de um mês valem para os meses seguintes até que outro mês seja editado.
- **Editou, virou base:** a primeira edição de receitas, orçamentos ou aportes em um mês materializa uma cópia completa do plano herdado em `plans[mês]` e aplica a alteração; os meses anteriores não mudam e os seguintes passam a herdar esse novo plano. Zerar um valor herdado também conta como edição e é propagado para os seguintes. Definir zero em um mês sem plano anterior e sem valor herdado não cria plano próprio.
- O seletor do mês informa a origem (`planSourceMonth`) e se o plano é herdado (`planInherited`).
- **Sobra planejada** = receitas planejadas − soma dos orçamentos − aportes planejados efetivos.
- **Sobra realizada** (leitura) = receitas planejadas − gastos domésticos financiados pelo salário − aportes realizados. Não desconta gastos pagos por reserva nem reembolsáveis; é uma comparação com a renda planejada, não uma receita realizada.
- Um aporte planejado é limitado ao que falta para a meta: `efetivo = min(planejado, max(meta − saldoAtual, 0))`. Se o objetivo não tem meta (`targetCents = 0`), o valor planejado vale inteiro. Ao atingir a meta, o aporte deixa de consumir a sobra e não há retirada automática de excedente.
- **Consumo do orçamento** de uma categoria no mês = soma da parte financiada pelo salário dos lançamentos reais domésticos (incluindo estornos negativos). A parte paga por reserva não consome orçamento.
- **Gasto total na categoria** = parte do salário + parte da reserva. Serve para leitura, não para o teto mensal.
- Previsto de uma categoria = parcelas previstas + recorrentes ainda não materializados naquele mês. É informação de comprometimento; não é somado ao realizado nem subtraído novamente do orçamento.

## Parcelas e recorrentes

- Compra parcelada: `installmentAmounts[]`, `primeiraFatura`, `cardId`, `categoryId`, `forecastFromMonth`.
- A parcela `n` vence em `addMonths(primeiraFatura, n − 1)` e só é prevista se o mês for maior ou igual a `forecastFromMonth`.
- Se existe lançamento real vinculado `{purchaseId, number}`, a previsão daquela parcela some e o real aparece. Nunca os dois.
- Compra criada a partir de uma fatura importada (`n/total`) retrocede a primeira fatura para `mêsDaFatura − (n − 1)` e só prevê de `mêsDaFatura + 1` em diante.
- Recorrente vale de `startMonth` a `endMonth` (inclusive), se ativo. Se existe lançamento real com `recurringId` naquele mês, a previsão daquele recorrente some.

## Reservas, ativos e rendimento

- Saldo de um objetivo = soma das posições dele em todos os ativos.
- Saldo não alocado de um ativo = saldo do ativo − soma das posições do ativo.
- **Aporte** exige que a soma das alocações seja igual ao valor aportado e que os objetivos existam. Soma ao saldo do ativo e às posições; registra evento `contribution` no mês da data (usado como aporte realizado).
- **Atualizar saldo**: o novo saldo é distribuído entre as fatias existentes (posições + não alocado) na mesma proporção do saldo anterior. O delta é o rendimento (pode ser negativo). Se o saldo anterior é zero, todo o novo saldo fica não alocado. Registra `valuation`.
- **Resgatar**: retira de uma fatia específica (objetivo ou não alocado) e reduz o saldo do ativo. Não é despesa.
- **Realocar**: move valor de uma fatia origem para uma fatia destino, sem mudar saldos dos ativos. No destino, não pode fazer as posições ultrapassarem o saldo do ativo. Registra `reallocation`.
- **Usar reserva em despesa**: somente lançamento real doméstico positivo. A soma das retiradas é limitada ao valor do lançamento e ao saldo dos objetivos indicados. Cada retirada reduz posições (escolhendo ativos em ordem estável de criação/id) e saldos dos ativos, e registra `withdrawal` com motivo `reserve_spend`. O restante do lançamento é financiado pelo salário.
- O saldo disponível para uso de reserva é o saldo atual das posições; o aporte planejado do próprio mês não é antecipado.

## Reembolsáveis

- Um lançamento real positivo pode ser marcado como reembolsável com um devedor. Não pode ter retirada de reserva.
- Lançamento reembolsável não entra no consumo de orçamento, no gasto doméstico, na sobra realizada nem na receita.
- Cria um recebível em aberto pelo valor integral. A baixa é integral (`settled = true`); não há recebimento parcial.
- Um recebível quitado não é receita. Excluir o lançamento ou alterar valor, devedor ou a marcação de reembolsável de um recebível quitado é bloqueado; é preciso desfazer a baixa antes. Editar campos não financeiros (descrição, categoria, data) continua permitido e mantém o recebível quitado.
- A fatura do mês mostra total, parte doméstica e parte reembolsável. O total da fatura inclui as duas partes.

## Edição de lançamentos

- Um lançamento real pode ser editado preservando `id`, `createdAt`, `source` e `batchId`; `updatedAt` muda. São editáveis data, descrição, valor, forma de pagamento, cartão/fatura (competência), categoria, vínculos com compra parcelada ou recorrência, marcação de reembolsável/devedor e uso de reserva.
- A competência é recalculada pela forma de pagamento: cartão usa o mês da fatura; débito, PIX e dinheiro usam o mês da data. Trocar para forma sem cartão limpa `cardId` e o vínculo com parcela.
- Vínculos com parcela ou recorrência são revalidados ignorando o próprio lançamento; não é permitido duplicar a mesma parcela ou a mesma recorrência no mesmo mês.
- **Reembolsável em aberto:** o recebível existente é atualizado no lugar (valor e devedor). Desmarcar reembolsável remove o recebível em aberto; marcar cria um novo. Recebível quitado permite editar apenas campos não financeiros; alterar valor, devedor ou desmarcar reembolsável é bloqueado (é preciso desfazer a baixa antes).
- **Reserva:** a edição desfaz as retiradas anteriores do lançamento (devolvendo saldo e posição ao ativo e removendo os eventos `withdrawal` de `reserve_spend`) e reaplica as novas retiradas com o mesmo limite do valor do lançamento e do saldo do objetivo. Reembolsável não pode usar reserva.
- Um lançamento importado continua ocupando o mesmo `fingerprint` do lote; editar seus campos não torna o CSV original reimportável como novo.

## Importação

- Formatos e regras em [`importacao.md`](importacao.md).
- Impressão digital determinística (`fingerprint`) inclui tipo, cartão/fatura quando cartão, data, descrição normalizada, valor e parcela. Ocorrências idênticas no mesmo arquivo recebem ordinal (`#1`, `#2`). Reimportar o mesmo arquivo não duplica.
- Linha de parcela importada vincula-se a uma compra existente quando cartão, total de parcelas, descrição normalizada sem o marcador `n/total`, número e mês previsto coincidem. Caso contrário, cria a compra e o cronograma.
- Classificação por regras: padrão normalizado contido na descrição normalizada; vence o padrão mais longo; empate pela ordem de criação. Valor negativo nunca é reembolsável.

## Invariantes

1. Soma das posições de um ativo ≤ saldo do ativo; saldo do ativo ≥ 0; posições > 0.
2. Soma das retiradas de reserva de um lançamento ≤ valor do lançamento (lançamentos positivos).
3. Lançamento reembolsável não tem retirada de reserva e tem exatamente um recebível.
4. Parcela prevista e lançamento real vinculado nunca aparecem juntos para a mesma parcela.
5. Aporte não altera orçamento nem sobra; recebível quitado não altera receita.
6. Soma das partes de um rateio proporcional = total rateado.
