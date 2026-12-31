# Importação

O app aceita arquivos CSV canônicos. Eles podem ser produzidos à mão, exportados por um agente a partir de prints/PDFs ou convertidos de uma fatura existente.

## Regras gerais do CSV

- Codificação UTF-8 (com ou sem BOM). Separador `;` ou `,` — o app detecta.
- Cabeçalho obrigatório na primeira linha. Nomes normalizados (minúsculas, sem acento, `_`).
- Datas em `AAAA-MM-DD` (recomendado) ou `DD/MM/AAAA`.
- **Valores em centavos inteiros**: `-12345` significa saída de R$ 123,45; `4500` significa R$ 45,00. Não use vírgula decimal nem símbolo de moeda.
- Despesas são negativas; estornos/créditos são positivos? **Não.** O contrato canônico usa o sinal da perspectiva da despesa: `-12345` = gasto/compra de R$ 123,45; `4500` = estorno/crédito de R$ 45,00 que reduz a despesa. A interface traduz o sinal ao exibir.
- Linhas com erro de formato bloqueiam a importação inteira e são mostradas com o número da linha.
- Reimportar o mesmo arquivo não duplica linhas já importadas. A pré-visualização marca duplicados e permite revisar antes de confirmar.

## 1. Fatura de cartão

O assistente pergunta o cartão e o mês de vencimento da fatura. O CSV precisa de:

| Coluna | Obrigatória | Formato |
|---|---|---|
| `data` | sim | data da compra |
| `descricao` | sim | texto como aparece na fatura |
| `valor_centavos` | sim | inteiro com sinal de despesa |
| `parcela` | não | número da parcela (1..parcelas) |
| `parcelas` | não | total de parcelas (≥ 2 para parcelamento) |

- Para compra à vista, deixe `parcela` e `parcelas` vazios.
- Para parcelada, ambas as colunas são obrigatórias, `1 ≤ parcela ≤ parcelas ≤ 60`.
- Não inclua pagamento da fatura anterior, saldo, limite ou linhas de “próximas faturas”. Apenas lançamentos que compõem a fatura atual.
- Se a descrição contiver algo como `Loja 03/10`, o agente deve extrair `3` e `10` para as colunas; o app não adivinha.

Exemplo:

```csv
data,descricao,valor_centavos,parcelas,parcela
2026-07-03,Supermercado Exemplo,-18450,,
2026-06-12,Loja Exemplo 02/06,-9990,6,2
2026-07-08,Estorno Loja Exemplo,4500,,
```

## 2. Débito, PIX ou dinheiro

O CSV precisa de:

| Coluna | Obrigatória | Formato |
|---|---|---|
| `data` | sim | data do gasto; define o mês |
| `descricao` | sim | estabelecimento ou descrição |
| `valor_centavos` | sim | inteiro com sinal de despesa |
| `forma` | sim | `debito`, `pix` ou `dinheiro` |

Exemplo:

```csv
data,descricao,valor_centavos,forma
2026-07-05,Padaria Exemplo,-2450,pix
2026-07-06,Táxi Exemplo,-3800,dinheiro
```

## 3. Classificação no app

- As regras do usuário (`Ajustes → Regras`) são aplicadas por padrão: padrão normalizado contido na descrição, vence o mais longo.
- Toda linha precisa de categoria. Reembolsável exige um devedor e não é permitido em estorno.
- O usuário revisa e pode alterar categoria/reembolsável antes de confirmar.
- Parcelas importadas são vinculadas a uma compra existente quando há correspondência de cartão, total/número da parcela, mês previsto e descrição normalizada (ou valor igual a um único candidato). A categoria da compra é herdada por padrão; um override explícito de categoria na pré-visualização atualiza a compra e todas as parcelas reais e automáticas. O lançamento real assume o mês no lugar da ocorrência automática. Se a parcela já tiver lançamento real, a linha aparece como “Duplicado — mesma movimentação” com a categoria existente e é ignorada.
- Linhas de cartão ou débito/PIX/dinheiro também são vinculadas a uma recorrência existente por descrição equivalente (inclusive descrições de lançamentos reais já vinculados), método/cartão, mês e valor, com categoria como desempate; a categoria da recorrência é herdada e o lançamento real assume o mês no lugar da ocorrência automática com o valor importado, mesmo que o valor varie mês a mês. Os meses seguintes continuam com o valor base do modelo até serem importados. Se já houver lançamento real da recorrência no mês, a linha é marcada como mesma movimentação e não duplica.
- Várias importações no mesmo mês não repetem movimentações idênticas: mesma data, valor, forma/cartão, parcelamento e descrição equivalente em lotes diferentes vira “Duplicado — mesma movimentação” com a categoria do lançamento existente.
- Para débitos/PIX/dinheiro não há cartão nem mês de fatura: o mês vem da data.

## 4. Usando um agente a partir de prints ou PDFs

Use as skills do projeto com um agente que tenha acesso aos arquivos:

- `importar-fatura` — prints/PDF/CSV de fatura de cartão → CSV de fatura.
- `importar-debitos` — prints/recibos/comprovantes → CSV de débito/PIX/dinheiro.

Regras que o agente deve seguir:

1. Transcrever somente o que está visível. Nunca inventar, arredondar diferente, completar parcela ausente ou incluir linhas que não sejam da fatura atual.
2. Converter valores para centavos inteiros e aplicar o sinal de despesa (compra negativa, estorno positivo).
3. Extrair `parcela`/`parcelas` apenas quando explícitos na descrição ou na fatura.
4. Se um campo estiver ilegível ou ambíguo, **não gerar a linha**; listar a pendência no relatório final para o usuário conferir.
5. Informar no final: total de linhas, soma em centavos e, para fatura, se a soma bate com o total de lançamentos impresso (quando houver).
6. Avisar que o arquivo não foi enviado a lugar algum e que a importação acontece no app, localmente.

**Privacidade:** ao usar um agente externo, prints e PDFs saem da sua máquina e são enviados ao provedor do modelo. Prefira redigir dados sensíveis que não sejam necessários (nome completo, número do cartão, endereço). O app em si não envia nada.

## 5. Prompt pronto e validação

Além das skills em `.opencode/skills/`, os prompts em `prompts/` podem ser colados em qualquer agente com acesso aos arquivos. Eles pedem o CSV em bloco de código e o relatório de conferência:

- `prompts/importar-fatura.md` — fatura de cartão;
- `prompts/importar-debitos.md` — débito, PIX e dinheiro.

Depois de gerar o CSV, rode o validador na raiz do projeto para conferir o arquivo com o mesmo núcleo do app:

```bash
node scripts/validar-csv-importacao.mjs fatura fatura-2026-08.csv --mes=2026-08
node scripts/validar-csv-importacao.mjs debitos debitos-2026-08.csv
```

O script lista cada linha, a soma canônica em centavos e os erros encontrados; sai com código 0 apenas quando o CSV está importável.
