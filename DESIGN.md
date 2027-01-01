# Design — Planejamento Financeiro

Direção: **mesa de planejamento**. Papel quente, tinta escura, verde de contabilidade e acentos terrosos. A interface deve parecer um caderno de planejamento bem organizado, não um dashboard genérico de banco nem uma planilha cinza.

## Princípios de interface

- **Operar, não apresentar.** A primeira dobra do Mês já mostra receita, orçamento, aportes e sobra, sem hero decorativo.
- **Números primeiro.** Valores alinhados à direita, numerais tabulares, sinal e palavra acompanhando a cor. Nunca depender só de cor.
- **Camadas explícitas.** Planejado, realizado, automático e reserva têm rótulos e tratamentos próprios.
- **Densidade com dignidade.** Desktop 1280×800 mostra o mês inteiro sem rolagem excessiva. Celular 390×844 reorganiza em cartões; nada de rolagem horizontal da página.
- **Formulários em diálogo.** Criação e edição acontecem em `<dialog>` com foco preso pelo navegador, cancelamento claro e erro junto ao campo.
- **Movimento discreto.** Transições de 120–180 ms para abrir, confirmar e atualizar. `prefers-reduced-motion` remove tudo.

## Tokens

```css
--paper: #f3eee3;
--paper-deep: #e9e1d1;
--surface: #fffdf8;
--surface-2: #f8f3e8;
--ink: #1e2a2b;
--ink-2: #43514f;
--muted: #68736e;
--line: #d8cfbe;
--line-strong: #b6aa95;

--green: #1f5c4a;
--green-strong: #164536;
--green-soft: #e2eee7;
--terra: #b5532f;
--terra-soft: #f8e7de;
--amber: #996515;
--amber-soft: #f8edd4;
--red: #a83a30;
--red-soft: #f7e1dd;
--blue: #2e5d78;
--blue-soft: #e3edf3;

--font-display: "Fraunces", "Iowan Old Style", "Palatino Linotype", Georgia, serif;
--font-body: "Public Sans", "Segoe UI", system-ui, -apple-system, sans-serif;

--radius-sm: 8px;
--radius-md: 12px;
--radius-lg: 18px;
--shadow-card: 0 1px 0 rgba(30, 42, 43, 0.04), 0 8px 24px rgba(30, 42, 43, 0.05);
--shadow-dialog: 0 24px 64px rgba(30, 42, 43, 0.22);
```

As fontes são arquivos locais em `app/assets/fonts/`; nenhum carregamento externo.

## Layout

- **Desktop:** barra lateral fixa de 232 px com marca, navegação vertical e rodapé de privacidade. Conteúdo com largura máxima de 1320 px e respiro de 28–32 px.
- **Mobile:** cabeçalho compacto com marca e navegação inferior fixa com seis destinos (Mês, Lançar, Importar, Futuro, Reservas, Ajustes). Área principal com 16 px de margem e `padding-bottom` para não cobrir conteúdo.
- **Navegação:** `Mês` (painel), `Lançamentos`, `Importar`, `Compromissos` (rótulo curto no mobile: Futuro), `Reservas`, `Ajustes`.
- **Mês:** seletor `‹ mês ›` + botão Hoje; resumo; orçamentos; movimentos do mês; próximos meses; reservas.

## Componentes

- **Resumo do mês:** faixa com quatro colunas (Receita, Orçamentos, Aportes, Sobra). A sobra é o número principal; negativa em vermelho com texto “falta”. Cada total relevante mostra também uma linha de **realizado** (gasto doméstico, aportes feitos e sobra realizada); abaixo, a faixa de realizado detalha salário, reservas, aportes e reembolsáveis.
- **Categorias:** cada categoria tem uma cor hexadecimal editável em Ajustes; onde o nome aparece em tabelas, um ponto colorido o acompanha, sempre com o nome em texto (nunca só cor).
- **Orçamentos:** agrupados por reserva; cada linha tem nome, valor orçado, realizado (já com parcelas e recorrências automáticas), restante, automático e barra fina. Reserva usada aparece como anotação, fora do consumo do orçamento. Estouro é textual (“excedeu R$ …”).
- **Alocações por reserva:** tabela no Mês com saldo, planejado, realizado e pendente de cada objetivo; Emergência mostra a sobra e o transbordo. O botão “Confirmar movimentos do mês” abre diálogo com valores editáveis de aportes e resgates — transferências, não despesas. Ao lado, “Melhor estratégia” abre diálogo que mostra as compensações virtuais (de → para, investimento, valor) e o que sobra de aportes e resgates reais, com seletor do investimento de destino dos aportes restantes. O mesmo diálogo mostra a falta de receita recebida, o descoberto fora das reservas, o transbordo sem espaço no destino, um campo de nota e a opção “Aplicar só a compensação virtual” (deixa os movimentos reais pendentes). Quando a compensação ficou acima do que o mês justifica, a linha da tabela, a nota da tabela, o diálogo e o histórico de Reservas avisam.
- **Tabelas:** cabeçalho em caixa alta pequena com `letter-spacing`, linhas de 44 px, divisórias de 1 px, números tabulares. No celular viram cartões com título, valor e metadados, mantendo acima os controles do cabeçalho. O lápis transforma a linha em edição inline (data, descrição, valor, categoria, reembolsável/devedor) com Salvar, Cancelar e “Mais opções” para o diálogo completo. Em Movimentos do mês, o cabeçalho ordena por coluna (com `aria-sort`) e traz uma linha de filtros por data, descrição, categoria, forma/cartão e situação.
- **Chips:** apenas para estado (Automático, Reembolsável, Recebido, Meta atingida, Reserva, Duplicado). Cores semânticas com texto. Ocorrências automáticas aparecem nas tabelas com chip “Automático” e ação de excluir ocorrência; não têm edição inline nem botão de lançar.
- **Diálogos:** título em fonte display, formulário em grade de duas colunas no desktop e uma no mobile, rodapé com Cancelar e ação primária. Erros em texto vermelho acima do rodapé, com `role="alert"`.
- **Vazio:** explica o próximo passo com até duas ações, sem ilustração decorativa.
- **Nuvem (Google Drive):** cartão em Ajustes, desligado por padrão, com botão “Conectar Google Drive”. Depois de conectar mostra estado textual (`data-phase`), “Criar cofre na nuvem” ou “Abrir cofre na nuvem”, “Sincronizar agora”, “Histórico na nuvem”, “Desconectar deste dispositivo” e “Apagar dados da nuvem”. Conflito aparece num bloco de alerta com “Usar versão do Google Drive” e “Manter minha versão”; nunca resolve sozinho. Os arquivos no Drive são cifrados; a senha do cofre é pedida em diálogo próprio e nunca é exibida depois.
- **Toast:** canto inferior, `aria-live="polite"`, some em 4 s; erros em 7 s.

## Acessibilidade

WCAG 2.2 AA como referência: contraste mínimo 4,5:1 para texto e 3:1 para componentes; foco visível (`outline: 3px solid var(--blue)`); rótulos explícitos; `aria-current` na navegação; alvos de toque de 44 px em `pointer: coarse`; diálogo com título via `aria-labelledby`; mensagens de erro associadas; barras de progresso com `role="progressbar"` e texto alternativo; nenhuma informação só por cor.

## Conteúdo

Português do Brasil, direto e cordial. “Você” em vez de “nós”. Valores em R$ com duas casas. Meses por extenso (“agosto de 2026”), datas curtas “21 ago”. Verbos claros: “Salvar plano”, “Importar lançamentos”, “Aportar”, “Atualizar saldo”, “Usar reserva”, “Conectar Google Drive”, “Criar cofre na nuvem”, “Sincronizar agora”. Sem jargão contábil desnecessário; “competência” só em textos de ajuda.
