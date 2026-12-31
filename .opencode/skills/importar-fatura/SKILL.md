---
name: importar-fatura
description: Converte prints, fotos, PDFs ou CSV de fatura de cartão de crédito no CSV canônico que o Planejamento Financeiro importa. Use sempre que o usuário pedir para transformar uma fatura de cartão em arquivo importável, conferir uma fatura ou transcrever lançamentos de cartão.
---

# Importar fatura de cartão

Transforme a fatura de cartão em um **CSV canônico** para a tela `Importar → Fatura de cartão` do app. Você só transcreve o que está visível; classificação por categoria, parcelamentos existentes e reembolsáveis são resolvidos na pré-visualização do app.

## Formato de saída

Cabeçalho obrigatório, nesta ordem:

```csv
data,descricao,valor_centavos,parcela,parcelas
2026-07-03,Supermercado Exemplo,-18450,,
2026-06-12,Loja Exemplo 02/06,-9990,2,6
2026-07-08,Estorno Loja Exemplo,4500,,
```

- `data`: `AAAA-MM-DD` (aceito também `DD/MM/AAAA`). Data da compra como impressa.
- `descricao`: texto do lançamento como aparece na fatura, em uma linha. Use aspas duplas se contiver vírgula, aspas ou quebra de linha.
- `valor_centavos`: inteiro em centavos, **com sinal de despesa**: compra/encargo negativo (`-18450` = R$ 184,50), estorno/crédito positivo (`4500` = R$ 45,00). Sem `R$`, sem vírgula decimal, sem ponto de milhar, sem `,00`.
- `parcela` e `parcelas`: só para compras parceladas, ambas juntas (`2,6`). Para compra à vista, deixe as duas vazias.
- Mantenha a descrição como impressa (inclusive `02/06` ou `2/6`); as colunas de parcela são preenchidas em separado.
- Uma linha por lançamento da fatura atual.

## O que incluir e o que excluir

Inclua todos os lançamentos que compõem a fatura: compras à vista, parcelas do mês, anuidade, seguro, IOF, juros, encargos, tarifas e estornos.

**Não inclua** linhas que não são lançamentos da fatura atual:

- pagamento da fatura anterior / “pagamento recebido” / “obrigado”;
- saldo anterior, saldo devedor, saldo em aberto;
- limite total, limite disponível, limite utilizado;
- total da fatura, resumo, “próximas faturas”, simulações de parcelamento;
- lançamentos de meses futuros que apareçam apenas como projeção.

Se a fatura mostrar compras como positivas e o pagamento como negativo, inverta o sinal: toda compra/encargo vira negativo e todo estorno vira positivo.

## Parcelas

- Extraia `parcela`/`parcelas` apenas quando o marcador estiver explícito na descrição ou na fatura: `02/06`, `2/6`, `(2 de 6)`, `PARC 2/6`, `2 DE 6`.
- `1 ≤ parcela ≤ parcelas ≤ 60`. Compra à vista não é parcelamento: não preencha `parcela`/`parcelas` com `1/1`.
- Nunca calcule, complete ou invente parcelas futuras. A fatura atual traz apenas a parcela daquele mês.
- Se houver marcador de parcela ilegível ou incoerente, não gere a linha e liste a pendência.

## Datas e valores

- Converta `R$ 1.234,56` em `123456`; `-R$ 12,34` ou `(12,34)` em `-1234`; `R$ 45,00` de estorno em `4500`.
- Se a fatura mostrar apenas `03/07`, use o ano da fatura; se a data ficar ambígua (ex.: compra de dezembro em fatura de janeiro), escolha o ano que faça a compra pertencer ao ciclo da fatura e registre a suposição no relatório.
- Um valor por linha. Se a fatura quebrar um lançamento em várias linhas, junte-o em uma linha só.

## Ilegível ou ambíguo

Não invente, não arredonde e não “conserte” descrição ou valor. Se um campo não estiver legível ou houver dúvida entre duas leituras, **deixe a linha de fora** e registre a pendência no relatório para conferência manual.

## Validação obrigatória

Depois de gerar o arquivo (ex.: `fatura-2026-08.csv`), rode na raiz do projeto:

```bash
node scripts/validar-csv-importacao.mjs fatura fatura-2026-08.csv --mes=2026-08
```

O script usa o mesmo núcleo do app e mostra linhas com erro. Corrija o CSV até aparecer `CSV válido para importação no app.` antes de entregar.

## Relatório final (sempre)

Entregue junto com o CSV:

1. Mês de vencimento e cartão/emissor, se visíveis.
2. Total de linhas e soma em centavos e em R$.
3. Se a fatura imprime o total de lançamentos, compare com a soma e mostre a diferença (se houver).
4. Lista de pendências (linhas ilegíveis/ambíguas deixadas de fora) ou “Nenhuma pendência”.
5. Quantas linhas parceladas foram identificadas e quais.
6. Lembrete: “O arquivo não foi enviado a lugar algum. Importe no app em `Importar → Fatura de cartão`, escolha o cartão e o mês de vencimento e confira a pré-visualização antes de confirmar.”

## Privacidade

- Transcreva somente o necessário para identificar o lançamento; não copie número completo do cartão, CPF, endereço ou nome completo do titular.
- Se o usuário for enviar prints/PDFs a um agente externo, lembre que esses arquivos saem da máquina dele; o app em si não envia nada.
- Nunca grave dados financeiros reais em arquivos versionados, issues, commits ou exemplos do repositório.

## Passo a passo no app

1. Abra `Importar` e escolha **Fatura de cartão**.
2. Selecione o cartão e o mês de vencimento da fatura (competência dos gastos).
3. Envie o `.csv` ou cole o conteúdo.
4. Clique em **Pré-visualizar**. Revise categoria de cada linha; marque reembolsáveis e escolha o devedor quando for o caso.
5. Clique em **Importar lançamentos**. Reimportar o mesmo arquivo não duplica nada.
