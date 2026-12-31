# 0010 — Plano mensal herdado até edição

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

Planejar receitas, orçamentos e aportes todo mês é repetitivo: a maior parte do plano de um mês é igual à do mês anterior. O usuário quer que o planejamento de um mês valha para os seguintes até que outro mês seja editado, mantendo o histórico dos meses anteriores intacto.

## Decisão

- `state.plans[YYYY-MM]` continua guardando apenas o plano explícito do mês, sem mudar o schema.
- O plano efetivo de um mês é o último plano explícito com chave `<= mês`; sem nenhum anterior, é vazio. O plano herdado abrange receitas, orçamentos e aportes planejados.
- A primeira edição de um mês (adicionar/remover receita, definir/zerar orçamento ou aporte) materializa uma cópia completa do plano herdado em `plans[mês]` e aplica a mudança. O mês vira a nova base para os seguintes; os anteriores permanecem iguais.
- A regra fica em `app/js/core/plan.js` (`resolvePlan`, `planFor`, `materializePlan`). `selectors.js` informa `planSourceMonth` e `planInherited`; a interface mostra a origem do plano e avisa nos diálogos que editar cria um plano próprio.
- Documentos existentes continuam válidos: meses sem chave em `plans` passam a herdar o plano anterior.

## Consequências

- O mês corrente e a projeção dos próximos meses repetem automaticamente o último plano editado.
- Um mês com plano próprio congela a herança: mudanças em meses anteriores não o alteram nem aos meses que dependem dele.
- Não há comando para "voltar a herdar": para isso seria necessário remover o plano próprio (fora do escopo desta decisão).
- Testes unitários e E2E cobrem herança, edição em mês posterior, alteração retroativa e remoção de itens herdados.

## Alternativas consideradas

- **Copiar o plano automaticamente ao abrir um mês novo:** criaria planos próprios sem edição e impediria que mudanças no mês anterior alcançassem meses futuros ainda não editados.
- **Herança por categoria/campo com overrides individuais:** mais complexa e menos previsível; o usuário descreveu a edição do mês como um novo plano para os seguintes.
- **Recorrências para receitas e orçamentos:** aumentaria o modelo e os casos de conflito; a herança por último plano explícito resolve o mesmo problema.
