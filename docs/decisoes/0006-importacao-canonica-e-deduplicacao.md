# 0006 — Importação por CSV canônico com impressão digital determinística

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

As faturas chegam como PDFs, prints ou exportações das operadoras, com formatos diferentes. O MVP não deve embutir OCR/PDF no navegador nem IA no cliente. O usuário já usa agentes de IA externos, que podem converter prints/PDFs em um formato comum. Reimportar a mesma fatura (ou partes dela) precisa ser seguro.

## Decisão

- O app importa apenas **CSV canônico** em UTF-8 (`,` ou `;`), com cabeçalho normalizado:
  - fatura: `data, descricao, valor_centavos[, parcela, parcelas]`;
  - débito/PIX/dinheiro: `data, descricao, valor_centavos, forma`.
- A conversão de PDFs/prints em CSV é feita por agente externo usando as skills `.opencode/skills/importar-fatura/` e `importar-debitos/` (e os prompts em `prompts/`), que só transcrevem o que está visível e entregam um relatório de conferência. O script `scripts/validar-csv-importacao.mjs` valida o CSV com o mesmo núcleo do app.
- A importação é um comando puro (`previewImport`) que devolve linhas, erros, resumo e o próximo estado; a UI mostra pré-visualização com overrides de categoria/reembolsável/devedor por linha. Qualquer linha com erro bloqueia a importação inteira.
- **Deduplicação** por `fingerprint` determinístico (tipo, cartão/mês da fatura quando cartão, data, descrição normalizada, valor e parcela), com ordinal `#1`, `#2` para ocorrências idênticas no mesmo arquivo. Os fingerprints ficam em `importBatches`.
- Parcela importada vincula-se a uma compra existente quando cartão, total de parcelas, descrição normalizada sem o marcador `n/total`, número e mês previsto coincidem; caso contrário, cria a compra e projeta as parcelas seguintes.
- Classificação por regras do usuário (padrão normalizado contido na descrição, vence o mais longo) com fallback para a categoria padrão da importação.

## Consequências

- O navegador permanece leve e offline; a parte “suja” (OCR/interpretação de PDF) fica fora do app.
- Ao usar um agente externo, prints/PDFs saem da máquina do usuário; a documentação avisa e orienta redigir dados sensíveis.
- O CSV é o contrato público entre agentes e app, coberto por testes unitários e E2E.

## Alternativas consideradas

- **Leitor de PDF/OCR no navegador:** bibliotecas pesadas, contrariam a restrição de runtime e ainda exigiriam correção manual.
- **Importar OFX:** formato limitado a alguns bancos e sem parcelamentos; o CSV cobre cartão e débito/PIX/dinheiro.
- **Deduplicar por hash do arquivo inteiro:** falharia em reimportações parciais; o fingerprint por linha resolve.
