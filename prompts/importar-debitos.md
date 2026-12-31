# Prompt — converter comprovantes de débito/PIX/dinheiro em CSV importável

Copie o texto abaixo para um agente com acesso aos prints/recibos/comprovantes (ex.: OpenCode, Claude, ChatGPT). Anexe ou aponte os arquivos. O CSV gerado será importado em `Importar → Débito, PIX ou dinheiro` do Planejamento Financeiro.

---

Você vai converter os comprovantes/prints de gastos em débito, PIX e dinheiro em um CSV canônico para importação no app Planejamento Financeiro.

**Formato de saída** (cabeçalho obrigatório, exatamente estas colunas):

```csv
data,descricao,valor_centavos,forma
2026-07-05,Padaria Exemplo,-2450,pix
2026-07-06,Táxi Exemplo,-3800,dinheiro
2026-07-07,Devolução Exemplo,500,debito
```

Regras:

1. Uma linha por gasto ou estorno efetivamente pago em débito, PIX ou dinheiro no período. Não inclua pagamento de fatura de cartão, transferência entre contas próprias, aplicação/resgate de investimento, saldos, limites ou totais.
2. `data` em `AAAA-MM-DD` (ou `DD/MM/AAAA`). `descricao` curta e fiel ao comprovante, em uma linha; use aspas duplas se contiver vírgula.
3. `valor_centavos` é inteiro em centavos com sinal de despesa: gastos negativos (`-2450` = R$ 24,50), estornos/devoluções positivos (`500` = R$ 5,00). Nada de `R$`, vírgula decimal ou ponto de milhar.
4. `forma` é exatamente `debito`, `pix` ou `dinheiro`, somente quando visível ou inequívoca. Se não estiver visível, não adivinhe: deixe a linha de fora e registre a pendência.
5. PIX recebido sem contexto claro de estorno/devolução não deve ser incluído; liste como pendência para o usuário confirmar.
6. Não duplique um mesmo gasto que apareça em mais de um print/extrato.
7. Se algo estiver ilegível ou ambíguo, **não invente**: deixe a linha de fora e liste a pendência no relatório.
8. Entregue o CSV completo em um único bloco de código `csv` e, depois, um relatório com:
   - período coberto e origem dos dados;
   - total de linhas, soma em centavos e em R$;
   - contagem por forma (`debito`, `pix`, `dinheiro`);
   - pendências (ou “Nenhuma pendência”).
9. Não classifique categorias no CSV: isso é feito na pré-visualização do app (com categoria padrão e regras do usuário).
10. Privacidade: transcreva só o necessário para identificar o gasto; não copie chave PIX completa, CPF, agência, conta ou nome completo de terceiros. Avise que o arquivo não foi enviado a lugar algum e que a importação acontece localmente no app.
11. Se possível, salve o CSV como `debitos-AAAA-MM.csv` e valide com `node scripts/validar-csv-importacao.mjs debitos debitos-AAAA-MM.csv` (na raiz do projeto). Se não tiver acesso ao repositório, apenas gere o CSV e o relatório.

---

**No app:** `Importar → Débito, PIX ou dinheiro` → escolha a categoria padrão → envie o `.csv` ou cole o conteúdo → **Pré-visualizar** → ajuste categorias e reembolsáveis por linha → **Importar lançamentos**. Reimportar o mesmo arquivo não duplica lançamentos.
