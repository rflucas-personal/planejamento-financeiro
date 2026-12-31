# Domínio financeiro

Este documento define o vocabulário e as regras que o núcleo puro (`app/js/core/`) implementa. Em caso de dúvida, os testes canônicos em `tests/unit/` são a especificação executável.

## Vocabulário

| Termo | Significado |
|---|---|
| **Mês de competência** | Mês `YYYY-MM` ao qual a despesa pertence no orçamento. Cartão: mês de vencimento da fatura. Débito/PIX/dinheiro: mês da data. |
| **Plano do mês** | Receitas planejadas, orçamentos por categoria (agrupados por reserva) e aportes fixos/manuais planejados por objetivo. |
| **Receita recebida** | Dinheiro que efetivamente entrou no mês (data, descrição, valor). Não é receita planejada; entra na sobra real e nas reservas. |
| **Transferência** | Aporte ou resgate entre a conta e um investimento. Entra no fluxo de caixa do mês, mas não é despesa nem receita. |
| **Reserva vinculada a orçamento** | Objetivo cujo plano mensal é a soma dos orçamentos das categorias vinculadas; o que não for gasto vira aporte e o excesso vira resgate. |
| **Objetivo de sobra** | Objetivo que recebe toda a sobra real do mês até o teto e transborda o excedente para outro objetivo. |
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
- **Sobra realizada** = receita recebida + resgates disponíveis + resgates pendentes − gastos domésticos pagos pelo salário − aportes não-destino confirmados/pendentes. Não desconta Emergência/transbordo (destino da sobra) nem reembolsáveis.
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
- `computeMonth` também expõe `projectedEntries`: as parcelas previstas e recorrências pendentes do mês como linhas de movimento **Previsto** (com data, categoria, forma, valor e vínculo), sem virarem lançamentos reais. Elas aparecem em Mês e em Lançamentos (ao filtrar um mês), têm chip “Previsto” e botão “Lançar”; não entram em realizado, orçamento consumido nem alocações, preservando a separação entre previsto e real.
- Ao lançar ou importar um movimento vinculado à parcela/recorrência, a linha prevista correspondente desaparece e dá lugar ao real.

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

## Reservas vinculadas a orçamentos e sobra real

Cada objetivo tem `mode`:

- `fixed` / `manual`: recebe aporte planejado do mês (`plans[mes].contributions[goalId]`), limitado ao `capCents` quando houver; `targetCents` é meta de progresso e não interrompe aportes quando `capCents = 0`.
- `categories`: o plano mensal é a soma dos orçamentos das categorias com `category.goalId = goal.id`. O gasto real líquido nessas categorias é comparado ao plano: `planejado − gasto` positivo vira aporte (limitado ao espaço até `capCents`); negativo vira resgate até o saldo do objetivo; o que exceder o saldo fica descoberto e é pago pelo salário, sem tocar outras reservas.
- `leftover`: recebe a sobra do mês (`receita recebida + resgates disponíveis − gastos domésticos pagos pelo salário − aportes não-destino confirmados/pendentes`), limitada ao `capCents`; o excedente vai para `overflowGoalId` quando definido. O objetivo `leftover` não usa `plans.contributions`.

Regras específicas do fluxo planejado:

- **Capital de Giro** (`categories`, teto 10 mil): orçamentos do dia a dia; aporte é o orçamento do grupo menos o gasto real; excesso sai do saldo do CG; sem saldo, o restante é descoberto do salário.
- **Viagem** (`categories`, sem teto): orçamento mensal de R$ 4.000; gastos reais da categoria Viagem reduzem o aporte na mesma proporção; excesso vira resgate da reserva Viagem.
- **Aposentadoria Bia** (`fixed`, sem teto): aporte fixo mensal planejado.
- **Futura Casa** (`fixed`, `targetCents` 300 mil): meta é só progresso; continua recebendo além da meta, inclusive transbordo da Emergência.
- **Reserva de Emergência** (`leftover`, teto 50 mil, transbordo para Futura Casa): recebe toda a sobra real do mês; sem receita recebida ou com receita insuficiente, a Emergência recebe zero e o mês mostra a falta, sem cortar automaticamente os outros objetivos.

`computeAllocations` calcula por objetivo: orçamento planejado, gasto real, aporte/resgate devido, confirmado, pendente, coberto/descoberto, saldo, teto e meta. A sobra planejada continua sendo `receitas planejadas − orçamentos − aportes fixos/manuais efetivos`.

### Receitas recebidas e confirmação de movimentos

- `receivedIncomes[]` guarda `{id, date, description, amountCents}`; a competência é o mês da data. Receita recebida não é receita planejada e não altera o plano.
- `confirmMonthMovements` registra transferências reais do mês: contribuições (`events` tipo `contribution`, com `allocationKind`: `plan`, `emergency` ou `overflow`) e resgates (`events` tipo `withdrawal`, motivo `goal_overage`). Os valores sugeridos podem ser alterados antes de confirmar.
- Aportes/resgates confirmados atualizam saldo e posições dos investimentos; não criam despesa nem categoria de orçamento.
- Rodar a confirmação novamente calcula apenas o que está pendente; diferenças entre devido e confirmado ficam visíveis.
- `realizedLeftoverCents` usa a receita recebida e os gastos reais, descontando aportes não-destino confirmados/pendentes e somando resgates disponíveis; não usa receita planejada.

## Edição de lançamentos

- Um lançamento real pode ser editado preservando `id`, `createdAt`, `source` e `batchId`; `updatedAt` muda. São editáveis data, descrição, valor, forma de pagamento, cartão/fatura (competência), categoria, vínculos com compra parcelada ou recorrência, marcação de reembolsável/devedor e uso de reserva.
- A edição rápida na própria linha das tabelas (Mês e Movimentos) altera data, descrição, valor, categoria, reembolsável e devedor usando o mesmo comando `updateEntry`; forma de pagamento, cartão/fatura, vínculos e reserva ficam no diálogo completo (“Mais opções”).
- A competência é recalculada pela forma de pagamento: cartão usa o mês da fatura; débito, PIX e dinheiro usam o mês da data. Trocar para forma sem cartão limpa `cardId` e o vínculo com parcela.
- Vínculos com parcela ou recorrência são revalidados ignorando o próprio lançamento; não é permitido duplicar a mesma parcela ou a mesma recorrência no mesmo mês.
- **Categoria de compra parcelada é única:** alterar a categoria de uma parcela (inline ou no diálogo) atualiza `purchase.categoryId` e a categoria de todas as outras parcelas já lançadas da mesma compra; as parcelas futuras previstas passam a herdar a nova categoria. Alterar a categoria de um lançamento avulso não afeta compras parceladas.
- **Reembolsável em aberto:** o recebível existente é atualizado no lugar (valor e devedor). Desmarcar reembolsável remove o recebível em aberto; marcar cria um novo. Recebível quitado permite editar apenas campos não financeiros; alterar valor, devedor ou desmarcar reembolsável é bloqueado (é preciso desfazer a baixa antes).
- **Reserva:** a edição desfaz as retiradas anteriores do lançamento (devolvendo saldo e posição ao ativo e removendo os eventos `withdrawal` de `reserve_spend`) e reaplica as novas retiradas com o mesmo limite do valor do lançamento e do saldo do objetivo. Reembolsável não pode usar reserva.
- Um lançamento importado continua ocupando o mesmo `fingerprint` do lote; editar seus campos não torna o CSV original reimportável como novo.

## Importação

- Formatos e regras em [`importacao.md`](importacao.md).
- Impressão digital determinística (`fingerprint`) inclui tipo, cartão/fatura quando cartão, data, descrição normalizada, valor e parcela. Ocorrências idênticas no mesmo arquivo recebem ordinal (`#1`, `#2`). Reimportar o mesmo arquivo não duplica.
- Linha de parcela importada vincula-se a uma compra existente quando cartão, total de parcelas, número e mês previsto coincidem; a descrição normalizada sem o marcador `n/total` deve bater, ou o valor da parcela deve coincidir com um único candidato. Nesse caso herda a categoria da compra (salvo override manual na pré-visualização). Caso contrário, cria a compra e o cronograma.
- Linha importada (cartão ou débito/PIX/dinheiro) também é identificada como recorrência existente quando método/cartão e mês são compatíveis e há descrição equivalente (ou valor igual a uma única recorrência candidata; categoria ajuda a desempatar); herda a categoria da recorrência e recebe `recurringId`, fazendo a previsão do mês sumir.
- Se a parcela ou a recorrência já tiver lançamento real no mês, a linha é marcada como **Duplicado — mesma movimentação**, mostra a categoria existente e é ignorada, mesmo que data ou descrição do arquivo variem. Duas linhas do mesmo arquivo apontando para a mesma parcela/recorrência também são deduplicadas.
- Entre lotes/importações diferentes no mesmo mês, um lançamento comum com mesma data, valor, forma/cartão, parcelamento e descrição equivalente (igual ou contida) também é marcado como **mesma movimentação**, herda a categoria existente e não cria outro lançamento.
- Classificação por regras: padrão normalizado contido na descrição normalizada; vence o padrão mais longo; empate pela ordem de criação. Valor negativo nunca é reembolsável.

## Invariantes

1. Soma das posições de um ativo ≤ saldo do ativo; saldo do ativo ≥ 0; posições > 0.
2. Soma das retiradas de reserva de um lançamento ≤ valor do lançamento (lançamentos positivos).
3. Lançamento reembolsável não tem retirada de reserva e tem exatamente um recebível.
4. Parcela prevista e lançamento real vinculado nunca aparecem juntos para a mesma parcela.
5. Aporte não altera orçamento nem sobra; recebível quitado não altera receita.
6. Soma das partes de um rateio proporcional = total rateado.
