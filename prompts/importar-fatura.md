# Prompt — converter fatura de cartão em CSV importável

Copie o texto abaixo para um agente com acesso aos prints/PDF da fatura (ex.: OpenCode, Claude, ChatGPT). Anexe ou aponte os arquivos da fatura. O CSV gerado será importado em `Importar → Fatura de cartão` do Planejamento Financeiro.

---

Você vai converter a fatura de cartão de crédito anexada em um CSV canônico para importação no app Planejamento Financeiro.

**Formato de saída** (cabeçalho obrigatório, exatamente estas colunas):

```csv
data,descricao,valor_centavos,parcela,parcelas
2026-07-03,Supermercado Exemplo,-18450,,
2026-06-12,Loja Exemplo 02/06,-9990,2,6
2026-07-08,Estorno Loja Exemplo,4500,,
```

Regras:

1. Uma linha por lançamento da fatura atual. Não inclua pagamento da fatura anterior, saldo anterior/devedor, limite, total da fatura, resumos nem projeções de próximas faturas.
2. `data` em `AAAA-MM-DD` (ou `DD/MM/AAAA`). `descricao` como impressa, em uma linha; use aspas duplas se contiver vírgula.
3. `valor_centavos` é inteiro em centavos com sinal de despesa: compras/encargos negativos (`-18450` = R$ 184,50), estornos/créditos positivos (`4500` = R$ 45,00). Nada de `R$`, vírgula decimal ou ponto de milhar. Se a fatura mostrar compras positivas, inverta o sinal.
4. `parcela` e `parcelas` só para compras parceladas, ambas juntas (`2,6`), extraídas de marcadores explícitos como `02/06`, `2/6`, `(2 de 6)` ou `PARC 2/6`. Compra à vista deixa as duas vazias. Nunca calcule ou invente parcelas futuras.
5. Se algo estiver ilegível ou ambíguo, **não invente**: deixe a linha de fora e liste a pendência no relatório.
6. Entregue o CSV completo em um único bloco de código `csv` e, depois, um relatório com:
   - mês de vencimento e cartão/emissor (se visíveis);
   - total de linhas, soma em centavos e em R$;
   - comparação com o total de lançamentos impresso na fatura, se houver (mostre a diferença);
   - linhas parceladas identificadas;
   - pendências (ou “Nenhuma pendência”).
7. Não classifique categorias nem marque reembolsáveis no CSV: isso é feito na pré-visualização do app.
8. Privacidade: transcreva só o necessário para identificar o lançamento; não copie número completo do cartão, CPF, endereço ou nome completo do titular. Avise que o arquivo não foi enviado a lugar algum e que a importação acontece localmente no app.
9. Se possível, salve o CSV como `fatura-AAAA-MM.csv` e valide com `node scripts/validar-csv-importacao.mjs fatura fatura-AAAA-MM.csv --mes=AAAA-MM` (na raiz do projeto). Se não tiver acesso ao repositório, apenas gere o CSV e o relatório.

---

**No app:** `Importar → Fatura de cartão` → escolha o cartão e o mês de vencimento da fatura → envie o `.csv` ou cole o conteúdo → **Pré-visualizar** → ajuste categorias e reembolsáveis → **Importar lançamentos**. Reimportar o mesmo arquivo não duplica lançamentos.
