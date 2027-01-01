---
name: produto-financeiro
description: Orienta decisões de produto, recorte de funcionalidades, textos e critérios de aceite do Planejamento Financeiro. Use antes de propor nova funcionalidade, mudar fluxo ou escrever issue/plano curto; lembra os limites do MVP e os princípios do produto.
---

# Produto financeiro

Leia `PRODUCT.md` e `docs/dominio.md` antes de decidir. O produto substitui uma planilha familiar mensal por um ledger determinístico local-first.

## Antes de codar

1. Escreva o recorte em 3–6 linhas: problema, comportamento, critérios de aceite verificáveis.
2. Diga qual tela/fluxo muda e como isso aparece em 390×844 e 1280×800.
3. Confirme que a mudança respeita os princípios:
   - **Decidir, não só mostrar**: a tela Mês responde o que fazer com o dinheiro que entra.
   - **Camadas distintas**: planejado, realizado, previsto e reserva nunca somam sem rótulo.
   - **Uma fonte de verdade por conceito**: categoria ≠ orçamento ≠ reserva ≠ recebível ≠ receita.
   - **Derivar em vez de duplicar**: parcelas futuras, faltantes, totais, rendimento proporcional.
   - **Privacidade por padrão**: nada sai do navegador sem o usuário conectar a nuvem; dados reais nunca entram no repositório.
   - **Simplicidade operacional**: HTML/CSS/ES Modules, sem framework, sem build, sem dependência de runtime.

## Golden rules (não violar)

- Compra parcelada não é lançamento manual em cada mês; é um fato único com cronograma.
- Recorrente é previsão dentro do teto da categoria, não orçamento extra.
- Recebível não é receita.
- Aporte não é despesa.
- Alocação virtual não movimenta dinheiro real.
- Compensação virtual não é resgate nem aporte: move só a alocação dentro do mesmo investimento e não entra nos totais reais do mês.
- Compensação aplicada não é revertida automaticamente; quando o mês muda, o excesso é sinalizado.
- Orçamento é teto total da categoria: recorrentes e parcelas previstas ocupam o teto.
- Cartão pertence ao mês de vencimento da fatura; débito/PIX/dinheiro pertencem ao mês da data.
- Nuvem opcional é cópia cifrada do documento inteiro; conflito entre dispositivos nunca é mesclado nem sobrescrito sem escolha explícita.
- O Worker de autenticação troca apenas tokens OAuth; nenhum dado financeiro passa por ele.

## Limites do MVP (não reabrir sem decisão explícita)

Sem backend de dados próprio, login próprio, saldo bancário, orçamento por pessoa, rateio ou baixa parcial de reembolsável, cálculo automático de rendimento/IR, notificações, multiusuário ou IA no cliente. A nuvem opcional no Google Drive com Worker de autenticação sem dados faz parte do produto (ADRs 0018–0020); outros provedores e merge automático/CRDT ficam fora. PDF nativo no navegador não entra: a conversão é feita por agente externo via skills de importação.

## Definição de pronto

- Critérios de aceite descritos.
- Teste unitário da regra e, se houver UI, E2E desktop e mobile.
- `npm run check` verde.
- Documentação afetada (`PRODUCT.md`, `docs/dominio.md`, `DESIGN.md`, `docs/importacao.md`) atualizada.
- Commit convencional em português na `main`.
