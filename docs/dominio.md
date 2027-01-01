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
| **Orçamento** | Teto de gasto do salário em uma categoria naquele mês. Parcelas e recorrências automáticas entram no realizado e ocupam esse teto; não são somadas por cima. |
| **Compra parcelada** | Compra única no cartão com cronograma de parcelas mensais a partir da primeira fatura. |
| **Parcela automática** | Parcela mensal gerada pelo cronograma de uma compra parcelada; entra automaticamente como gasto realizado no mês da fatura, salvo exclusão pontual ou lançamento real vinculado. |
| **Recorrente** | Modelo mensal de despesa (aluguel, energia) que gera ocorrências automáticas realizadas em cada mês enquanto ativo. |
| **Ocorrência automática** | Lançamento derivado (`auto: true`) de uma parcela ou recorrência no mês. Pode ser excluído pontualmente sem apagar o compromisso. |
| **Lançamento real** | Fato de despesa manual ou importado: linha de fatura, débito, PIX ou dinheiro. Pode ser estorno (valor negativo). |
| **Reembolsável** | Lançamento real cujo valor será cobrado de terceiro. Fica fora do orçamento doméstico e gera um recebível. |
| **Recebível** | Valor a receber de um devedor, com baixa integral. O recebimento não é receita. |
| **Reserva / objetivo** | Dinheiro separado para uma finalidade, com meta opcional. Não é categoria nem orçamento. |
| **Ativo / investimento** | Dinheiro real guardado (CDB, Selic, dinheiro). Tem saldo e data de atualização. |
| **Posição** | Parcela virtual do saldo de um ativo atribuída a um objetivo. A soma das posições de um ativo nunca excede o saldo; a diferença é “não alocado”. |
| **Aporte** | Transferência real de dinheiro para um ativo, alocada a um ou mais objetivos. Não é despesa. |
| **Rendimento** | Variação do saldo de um ativo informada manualmente. É distribuída proporcionalmente às posições existentes. |
| **Realocação virtual** | Mudança de rótulos entre objetivos/ativos sem alterar saldos reais. |
| **Compensação virtual** | Casamento de um resgate pendente com um aporte pendente por realocação virtual dentro do mesmo investimento, sem resgatar nem aportar dinheiro real. |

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
- **Sobra realizada** = receita recebida + resgates disponíveis + resgates pendentes − gastos domésticos pagos pelo salário − aportes não-destino confirmados/pendentes. Não desconta Emergência/transbordo (destino da sobra) nem reembolsáveis. Resgates compensados virtualmente para a sobra ou para o transbordo continuam contando como sobra gerada (`nettedToDestinationCents`): a compensação não movimenta caixa, então aplicar a estratégia não pode encolher a sobra realizada.
- Um aporte planejado é limitado ao espaço até o teto: `efetivo = min(planejado, max(capCents − saldoAtual, 0))`. Sem teto (`capCents = 0`), o valor planejado vale inteiro. `targetCents` é meta de progresso: atingi-la não interrompe aportes nem retira excedente.
- **Consumo do orçamento** de uma categoria no mês = soma da parte financiada pelo salário dos lançamentos reais domésticos (incluindo estornos negativos). A parte paga por reserva não consome orçamento.
- **Gasto total na categoria** = parte do salário + parte da reserva. Serve para leitura, não para o teto mensal.
- **Automático de uma categoria** = soma das ocorrências automáticas de parcelas e recorrências naquele mês. Já está incluído no realizado e no consumo do orçamento; a coluna "Automático" apenas detalha essa parte.

## Parcelas e recorrentes

- Compra parcelada: `installmentAmounts[]`, `primeiraFatura`, `cardId`, `categoryId`, `forecastFromMonth`.
- A parcela `n` vence em `addMonths(primeiraFatura, n − 1)` e é considerada automaticamente a partir de `forecastFromMonth` (`installmentAmounts[n − 1]`, categoria da compra, cartão da compra, data no dia de vencimento do cartão ou último dia do mês).
- `computeMonth` materializa as parcelas e recorrências do mês como **ocorrências automáticas** (`auto: true`, `autoKind: installment|recurring`) dentro de `entries`, já contadas como gasto realizado, no orçamento consumido e nas alocações. Não existe botão “Lançar” para previstos.
- Se existe lançamento real vinculado `{purchaseId, installmentNumber}`, a ocorrência automática daquela parcela não é gerada e o real aparece. Nunca os dois.
- Compra criada a partir de uma fatura importada (`n/total`) retrocede a primeira fatura para `mêsDaFatura − (n − 1)` e só gera ocorrências automáticas de `mêsDaFatura + 1` em diante.
- Recorrente vale de `startMonth` a `endMonth` (inclusive), se ativo, com data no dia configurado ajustado ao último dia do mês. Se existe lançamento real com `recurringId` naquele mês, a ocorrência automática daquele mês não é gerada.
- **Excluir ocorrência pontual:** se o gasto mudou ou não aconteceu, o usuário exclui a ocorrência automática daquela parcela ou daquele mês. Isso grava `purchase.skippedInstallments[]` ou `recurring.skippedMonths[]` via `skipAutoOccurrence`, sem apagar a compra nem a recorrência. Se houver lançamento real vinculado, a exclusão deve ser feita no próprio lançamento real.
- As ocorrências automáticas aparecem em Mês e em Lançamentos com chip “Automático” e ação de excluir; não têm edição inline. Importar um movimento vinculado à parcela/recorrência cria o lançamento real daquele mês, que substitui a ocorrência automática correspondente.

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
- O transbordo também respeita o espaço do objetivo de destino (`capCents − saldo − aporte planejado pendente − transbordo já atribuído`). O que não cabe fica no caixa do mês (`pendingOverflowBlockedCents` na linha e `blockedOverflowCents` no total) em vez de estourar o teto na hora de confirmar.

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

### Compensação virtual de movimentos do mês

- `planMonthStrategy(state, mês)` deriva a melhor estratégia sem alterar o estado. Ela casa resgates pendentes (excesso em reserva vinculada a orçamento) com aportes pendentes (planejados, sobra e transbordo) enquanto o objetivo de origem tiver posição no investimento.
- A compensação prioriza os maiores valores pendentes e respeita: valor do resgate pendente, valor do aporte pendente, posição do objetivo de origem no investimento e espaço até o teto do objetivo de destino. Um objetivo nunca compensa consigo mesmo.
- Cada compensação move a posição virtual dentro do mesmo investimento (`origem → destino`) e registra um evento `netting` com investimento, origem, destino, valor e tipo do aporte (`plan`, `emergency` ou `overflow`). O saldo real do investimento não muda.
- Para `computeAllocations`, o `netting` conta como confirmado para origem e destino e abate as pendências correspondentes, mas é neutro em caixa: não entra em `contributionsMadeCents`, `withdrawalsMadeCents`, `withdrawalsAvailableCents` nem nos totais de destino; não é despesa, receita nem transferência real.
- A compensação abate apenas a pendência do mesmo tipo no destino: `netting` de `overflow` não quita o aporte planejado (`plan`) do mesmo objetivo (`nettedInPlanCents` e `nettedInOverflowCents` são separados).
- O que sobrar de aportes continua sendo aporte real no investimento de destino escolhido; o que sobrar de resgates continua sendo resgate real das posições de origem. `applyMonthStrategy` aplica compensações e movimentos reais restantes em uma única gravação de estado, validando teto, posição e investimento de destino.
- `applyMonthStrategy` aceita `note` (registrada nos eventos do mês) e `onlyNetting: true`, que aplica só as realocações virtuais e mantém os aportes e resgates reais pendentes para uma confirmação posterior. Sem compensação possível, `onlyNetting` é recusado.
- A compensação não calcula IOF nem impostos; apenas evita resgatar e aportar dinheiro real quando a origem e o destino podem ser compensados no mesmo investimento.
- A compensação não aparece em “Transferências de reservas” (tela Movimentos): ela não é transferência. Fica registrada no histórico de Reservas e sinalizada na tabela de alocações do mês.
- A compensação aplicada **não é revertida automaticamente**. Se o mês muda depois (lançamento editado, excluído ou reimportado), `computeAllocations` expõe quanto da compensação ficou acima do que o mês justifica: `nettedOverOutCents` (origem) e `nettedOverInCents` (destino) por linha e `nettedOverCents` no total. Isso não vira pendência nova; a tela Mês, o diálogo da estratégia e o histórico de Reservas mostram o aviso para o usuário revisar o mês.

## Edição de lançamentos

- Um lançamento real pode ser editado preservando `id`, `createdAt`, `source` e `batchId`; `updatedAt` muda. São editáveis data, descrição, valor, forma de pagamento, cartão/fatura (competência), categoria, vínculos com compra parcelada ou recorrência, marcação de reembolsável/devedor e uso de reserva.
- A edição rápida na própria linha das tabelas (Mês e Movimentos) altera data, descrição, valor, categoria, reembolsável e devedor usando o mesmo comando `updateEntry`; forma de pagamento, cartão/fatura, vínculos e reserva ficam no diálogo completo (“Mais opções”).
- A competência é recalculada pela forma de pagamento: cartão usa o mês da fatura; débito, PIX e dinheiro usam o mês da data. Trocar para forma sem cartão limpa `cardId` e o vínculo com parcela.
- Vínculos com parcela ou recorrência são revalidados ignorando o próprio lançamento; não é permitido duplicar a mesma parcela ou a mesma recorrência no mesmo mês.
- **Categoria de compra parcelada é única:** alterar a categoria de uma parcela real (inline ou no diálogo) atualiza `purchase.categoryId` e a categoria das outras parcelas reais da mesma compra; as ocorrências automáticas passam a herdar a nova categoria. Reclassificar um lançamento real de recorrência também atualiza `recurring.categoryId`. Alterar a categoria de um lançamento avulso não afeta compras parceladas nem recorrências.
- **Reembolsável em aberto:** o recebível existente é atualizado no lugar (valor e devedor). Desmarcar reembolsável remove o recebível em aberto; marcar cria um novo. Recebível quitado permite editar apenas campos não financeiros; alterar valor, devedor ou desmarcar reembolsável é bloqueado (é preciso desfazer a baixa antes).
- **Reserva:** a edição desfaz as retiradas anteriores do lançamento (devolvendo saldo e posição ao ativo e removendo os eventos `withdrawal` de `reserve_spend`) e reaplica as novas retiradas com o mesmo limite do valor do lançamento e do saldo do objetivo. Reembolsável não pode usar reserva.
- Um lançamento importado continua ocupando o mesmo `fingerprint` do lote; editar seus campos não torna o CSV original reimportável como novo.

## Importação

- Formatos e regras em [`importacao.md`](importacao.md).
- Impressão digital determinística (`fingerprint`) inclui tipo, cartão/fatura quando cartão, data, descrição normalizada, valor e parcela. Ocorrências idênticas no mesmo arquivo recebem ordinal (`#1`, `#2`). Reimportar o mesmo arquivo não duplica.
- Linha de parcela importada vincula-se a uma compra existente quando cartão, total de parcelas, número e mês da fatura coincidem; a descrição normalizada sem o marcador `n/total` deve bater, ou o valor da parcela deve coincidir com um único candidato. Nesse caso herda a categoria da compra (salvo override manual na pré-visualização). Caso contrário, cria a compra e o cronograma. O lançamento real substitui a ocorrência automática daquele mês.
- Linha importada (cartão ou débito/PIX/dinheiro) também é identificada como recorrência existente quando método/cartão e mês são compatíveis e há descrição equivalente (inclusive descrições de lançamentos reais já vinculados ao modelo), valor igual a uma única candidata ou categoria como desempate; herda a categoria da recorrência e recebe `recurringId`. O lançamento real assume aquele mês no lugar da ocorrência automática com o valor importado, mesmo que o valor varie em relação ao modelo; os meses seguintes continuam usando o valor base da recorrência até nova importação.
- Se a parcela ou a recorrência já tiver lançamento real no mês, a linha é marcada como **Duplicado — mesma movimentação**, mostra a categoria existente e é ignorada, mesmo que data ou descrição do arquivo variem. Duas linhas do mesmo arquivo apontando para a mesma parcela/recorrência também são deduplicadas.
- Entre lotes/importações diferentes no mesmo mês, um lançamento comum com mesma data, valor, forma/cartão, parcelamento e descrição equivalente (igual ou contida) também é marcado como **mesma movimentação**, herda a categoria existente e não cria outro lançamento.
- Classificação por regras: padrão normalizado contido na descrição normalizada; vence o padrão mais longo; empate pela ordem de criação. Valor negativo nunca é reembolsável.

## Invariantes

1. Soma das posições de um ativo ≤ saldo do ativo; saldo do ativo ≥ 0; posições > 0.
2. Soma das retiradas de reserva de um lançamento ≤ valor do lançamento (lançamentos positivos).
3. Lançamento reembolsável não tem retirada de reserva e tem exatamente um recebível.
4. Ocorrência automática e lançamento real vinculado nunca aparecem juntos para a mesma parcela ou para a mesma recorrência no mesmo mês.
5. Aporte não altera orçamento nem sobra; recebível quitado não altera receita.
6. Soma das partes de um rateio proporcional = total rateado.
7. Compensação virtual não altera o saldo do investimento; soma das posições do investimento é preservada.
8. Transbordo e compensação nunca ultrapassam o teto do objetivo de destino; o excedente fica no caixa do mês.
9. Compensação abate só a pendência do mesmo tipo (planejado, sobra ou transbordo) no objetivo de destino.

## Nuvem (fora do ledger)

A sincronização opcional com o Google Drive não altera nenhuma regra financeira: ela copia o documento inteiro cifrado. Em conflito entre dispositivos, o usuário escolhe uma versão inteira (a outra fica preservada em snapshot local e histórico da nuvem); não existe merge automático de lançamentos. O Worker de autenticação troca apenas tokens OAuth e nunca recebe o documento. Ver ADRs 0018, 0019 e 0020.
