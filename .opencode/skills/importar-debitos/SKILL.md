---
name: importar-debitos
description: Converte prints, recibos, comprovantes ou extratos de débito, PIX e dinheiro no CSV canônico que o Planejamento Financeiro importa. Use sempre que o usuário pedir para transformar gastos de débito/PIX/dinheiro em arquivo importável ou transcrever comprovantes desses meios de pagamento.
---

# Importar débitos, PIX e dinheiro

Transforme comprovantes, prints de aplicativo bancário, recibos ou extratos em um **CSV canônico** para a tela `Importar → Débito, PIX ou dinheiro` do app. Você só transcreve o que está visível; categoria e reembolsável são ajustados na pré-visualização do app.

## Formato de saída

Cabeçalho obrigatório, nesta ordem:

```csv
data,descricao,valor_centavos,forma
2026-07-05,Padaria Exemplo,-2450,pix
2026-07-06,Táxi Exemplo,-3800,dinheiro
2026-07-07,Devolução Exemplo,500,debito
```

- `data`: `AAAA-MM-DD` (aceito também `DD/MM/AAAA`). Data do gasto; é ela que define o mês de competência.
- `descricao`: estabelecimento, favorecido ou descrição curta do gasto, em uma linha. Use aspas duplas se contiver vírgula, aspas ou quebra de linha.
- `valor_centavos`: inteiro em centavos, **com sinal de despesa**: gasto negativo (`-2450` = R$ 24,50), estorno/devolução positivo (`500` = R$ 5,00). Sem `R$`, sem vírgula decimal, sem ponto de milhar.
- `forma`: exatamente um de `debito`, `pix`, `dinheiro`.
- Não use colunas de parcela neste arquivo (`parcela`/`parcelas` só existem para fatura de cartão).

## O que incluir e o que excluir

Inclua cada gasto ou estorno efetivamente pago por débito, PIX ou dinheiro no período pedido.

**Não inclua**:

- pagamento de fatura de cartão de crédito;
- transferências entre contas da mesma pessoa/família;
- aplicações, resgates ou transferências para investimentos (são aportes/resgates, não despesa);
- estornos que não sejam de compra (ex.: transferência recebida de terceiro);
- saldo, limite, “saldo disponível”, totais e linhas de resumo.

Se o usuário pedir para incluir um estorno/devolução de compra, lance como valor **positivo**.

## Forma de pagamento

- Preencha `forma` somente quando estiver visível ou inequívoca na fonte (`PIX`, `Débito`, `Dinheiro`, `Espécie`, `Compra no débito` etc.).
- Se a forma não estiver visível, não adivinhe: deixe a linha de fora e registre a pendência.
- `PIX` → `pix`; `débito`/`compra no débito` → `debito`; `dinheiro`/`espécie`/`cash` → `dinheiro`.

## Datas, valores e descrições

- Converta `R$ 1.234,56` em `123456`; `-R$ 12,34` ou `(12,34)` em `-1234`.
- Para PIX recebido em reembolso de terceiro ou devolução, o usuário deve confirmar; se o comprovante mostrar apenas um PIX recebido sem contexto de estorno, **não inclua** e liste como pendência.
- Não duplique o mesmo gasto que apareça em print de notificação e em extrato: uma linha por gasto.
- Quando a descrição do extrato for um código ou nome truncado, mantenha como aparece e registre o contexto no relatório.

## Ilegível ou ambíguo

Não invente valores, datas, formas ou descrições. Se um campo não estiver legível ou houver dúvida entre duas leituras, **deixe a linha de fora** e registre a pendência.

## Validação obrigatória

Depois de gerar o arquivo (ex.: `debitos-2026-08.csv`), rode na raiz do projeto:

```bash
node scripts/validar-csv-importacao.mjs debitos debitos-2026-08.csv
```

O script usa o mesmo núcleo do app e mostra linhas com erro. Corrija o CSV até aparecer `CSV válido para importação no app.` antes de entregar.

## Relatório final (sempre)

Entregue junto com o CSV:

1. Período coberto e origem dos dados (prints, recibos, extrato).
2. Total de linhas, soma em centavos e em R$.
3. Contagem por forma de pagamento (`debito`, `pix`, `dinheiro`).
4. Lista de pendências (linhas deixadas de fora) ou “Nenhuma pendência”.
5. Lembrete: “O arquivo não foi enviado a lugar algum. Importe no app em `Importar → Débito, PIX ou dinheiro`, escolha a categoria padrão e confira a pré-visualização antes de confirmar.”

## Privacidade

- Transcreva somente o necessário para identificar o gasto; não copie chave PIX completa, CPF, agência, conta ou nome completo de terceiros.
- Se o usuário for enviar prints/recibos a um agente externo, lembre que esses arquivos saem da máquina dele; o app em si não envia nada.
- Nunca grave dados financeiros reais em arquivos versionados, issues, commits ou exemplos do repositório.

## Passo a passo no app

1. Abra `Importar` e escolha **Débito, PIX ou dinheiro**.
2. Selecione a categoria padrão para lançamentos sem regra.
3. Envie o `.csv` ou cole o conteúdo.
4. Clique em **Pré-visualizar**. Ajuste categoria e reembolsável por linha quando precisar.
5. Clique em **Importar lançamentos**. Reimportar o mesmo arquivo não duplica nada.
