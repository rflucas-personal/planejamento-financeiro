---
name: interface-financeira
description: Implementa e revisa telas, componentes e acessibilidade do Planejamento Financeiro no estilo mesa de planejamento. Use ao criar ou alterar tela, diálogo, tabela, cartão, formulário, estilo em app/css/ ou revisar layout em 390×844 e 1280×800.
---

# Interface financeira

Leia `DESIGN.md` (direção, tokens, componentes, acessibilidade) antes de alterar `app/css/main.css`, `app/index.html` ou `app/js/ui/`.

## Princípios visuais

- **Mesa de planejamento**: papel quente, tinta escura, verde de contabilidade e acentos terrosos. Não é dashboard de banco nem planilha cinza.
- **Operar, não apresentar**: a primeira dobra do Mês mostra resumo (Receita, Orçamentos, Aportes, Sobra) e realizado, sem hero decorativo.
- **Números primeiro**: valores em R$ alinhados à direita, numerais tabulares, sinal e palavra acompanhando a cor; nunca depender só de cor.
- **Camadas explícitas**: planejado, realizado, previsto e reserva têm rótulos e tratamentos próprios; nunca somar sem rótulo.
- **Formulários em diálogo**: criação/edição em `<dialog id="app-dialog">` com `<form id="dialog-form" novalidate>`, foco preso pelo navegador, erro em `#dialog-error[role=alert]` acima do rodapé, Cancelar e ação primária.
- **Vazio**: explica o próximo passo com até duas ações, sem ilustração decorativa.
- **Movimento discreto**: transições de 120–180 ms; `prefers-reduced-motion: reduce` remove tudo.

## Layout e componentes

- **Desktop ≥ 1024 px**: barra lateral fixa de 232 px (marca, navegação, rodapé de privacidade), conteúdo com largura máxima de 1320 px, respiro de 28–32 px. Sem barra inferior.
- **Mobile**: cabeçalho compacto com marca e navegação inferior fixa com seis destinos (`Mês`, `Lançar`, `Importar`, `Futuro`, `Reservas`, `Ajustes`), 16 px de margem lateral e `padding-bottom` para não cobrir conteúdo. Sem sidebar.
- **Telas**: `month.js`, `entries.js`, `import.js`, `commitments.js`, `wealth.js`, `settings.js`; diálogos em `forms.js`, edição inline em `inline-entry.js` e helpers em `components.js`. Cada tela devolve string HTML e delega eventos por `data-action`/`data-*` para `app.js`; não grave estado direto na UI.
- **Tabelas**: use `.responsive-table` com `data-label` em cada `<td>`; no desktop viram tabela densa (cabeçalho em caixa alta pequena, linhas de 44 px), no mobile viram cartões com rótulo via `::before`.
- **Chips**: só para estado (Automático, Reembolsável, Recebido, Meta atingida, Teto atingido, Reserva, Duplicado, Pausada, Falta, Erro), sempre com texto.
- **Diálogos**: abra via `app.openDialog({ title, description, body, submitLabel, cancelLabel, danger, onMount, onAction, onSubmit })`. `onSubmit` recebe `FormData` e retorna `'keep'` para manter aberto após erro; erros do núcleo viram texto em `#dialog-error`. Não use validação nativa `checkValidity()` para campos condicionais ocultos; valide no handler e mostre erro no diálogo. Campos condicionais usam wrappers `[data-field="..."]` com `hidden` (CSS tem `[hidden]{display:none!important}`).
- **Toast**: canto inferior, `aria-live="polite"`, some em 4 s; erros em 7 s.
- **Nuvem (Google Drive)**: em Ajustes, cartão `data-testid="cloud-card"` com estado textual (`cloud-status`, `data-phase`), ações de conectar, criar/abrir cofre (diálogo com senha), sincronizar, histórico (diálogo com lista e restauração), desconectar e apagar dados; conflito é bloco de alerta com escolha explícita entre versão do Drive e local. Nunca exibir senha, token ou conteúdo financeiro decifrado vindo da nuvem sem aplicar/confirmar.

## Acessibilidade (WCAG 2.2 AA como referência)

- Contraste mínimo 4,5:1 para texto e 3:1 para componentes; foco visível `outline: 3px solid var(--blue)` em tudo que é focável.
- Rótulos explícitos (`<label for>`), `aria-current="page"` na navegação ativa, `<dialog aria-labelledby="dialog-title">`.
- Alvos de toque mínimos de 44 px em `pointer: coarse` (botões, links de navegação, campos, selects, checkboxes).
- Barras de progresso com `<progress>`/`role="progressbar"` e texto alternativo; nenhuma informação só por cor.
- Textos em português do Brasil, diretos e cordiais, “você” em vez de “nós”; valores em R$ com duas casas; meses por extenso (“agosto de 2026”), datas curtas “21 ago”.

## Privacidade e restrições técnicas

- CSP restritiva em `app/index.html`: sem script/estilo inline (`style` attributes, `onclick`), sem fonte/ícone/imagem externos; `connect-src` só permite o próprio app, a API do Google Drive e o Worker de autenticação, e o app só chama a rede quando o usuário conecta a nuvem. Use `esc()` de `ui/components.js` para todo texto dinâmico antes de interpolar em HTML.
- Nada de framework, build ou dependência de runtime. CSS e JS são arquivos estáticos servidos como estão.
- Cuidado com `sessionStorage`: só o mês selecionado, preferências efêmeras de UI e o `state`/`code_verifier` do login em andamento; nunca dados financeiros nem tokens.

## Verificação

- Rode os E2E de `tests/e2e/responsive.spec.js`: 1280×800 sem rolagem horizontal, sidebar de 232 px, resumo na primeira dobra, foco visível por teclado; 390×844 com navegação inferior, tabelas em cartões, alvos ≥ 44 px e diálogo dentro da tela.
- Ao criar/alterar componente visual, capture screenshots em `/tmp/opencode/` e confira legibilidade e alinhamento antes de encerrar.
- `npm run check` precisa ficar verde antes do commit.
