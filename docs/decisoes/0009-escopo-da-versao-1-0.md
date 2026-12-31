# 0009 — Escopo e limites da versão 1.0

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

O objetivo é substituir a planilha familiar mensal com um app local-first, privado e simples, pronto para uso real e testável de ponta a ponta por agentes. Sem escopo fechado, o projeto tende a virar um sistema bancário.

## Decisão

A versão 1.0 entrega:

- **Mês**: receitas planejadas (múltiplas linhas), orçamentos por categoria, aportes planejados, realizado, previsto e sobra; navegação entre meses.
- **Lançamentos**: despesas e estornos manuais com forma de pagamento, vínculo opcional a parcela/recorrente, reembolsável com devedor e uso de reserva.
- **Compromissos**: compras parceladas e recorrências com cronogramas derivados, previsão do mês, projeção dos próximos meses, pausa/retomada e lançamento da próxima parcela.
- **Importação**: fatura de cartão e débito/PIX/dinheiro por CSV canônico ou arquivo, com regras de classificação, overrides, deduplicação e criação/vínculo de parcelamentos; skills e prompts para agentes converterem prints/PDFs.
- **Reembolsáveis**: devedores, recebíveis em aberto, baixa integral e resumo.
- **Reservas**: objetivos com meta, ativos com saldo manual, posições virtuais, aportes, rendimento proporcional, realocação, resgate e uso de reserva em despesas.
- **Ajustes**: categorias, cartões, devedores, regras de classificação, backup criptografado `.pfbk`, restauração com pré-visualização, dados de exemplo sintéticos e reinício com snapshot.
- **Qualidade**: layout funcional em 390×844 e 1280×800, acessibilidade WCAG 2.2 AA como referência, `prefers-reduced-motion`, CSP restritiva, zero requisições externas, testes unitários e E2E em Chromium.

Fica **fora do escopo** (não reabrir sem decisão explícita): backend, login, nuvem, sincronização multi-dispositivo, conciliação de saldo bancário, orçamento por pessoa, rateio ou baixa parcial de reembolsável, cálculo automático de rendimento/IR/come-cotas, notificações, multiusuário, IA no cliente, OCR/PDF nativo no navegador, criptografia dos dados em repouso no navegador e service worker obrigatório.

## Consequências

- O produto é utilizável no dia a dia sem infraestrutura e sem custo recorrente.
- Necessidades fora da lista (ex.: relatórios avançados, importação de OFX, múltiplos usuários) devem passar por nova decisão de produto e ADR antes de qualquer código.
- O backup manual periódico é parte do fluxo, já que os dados vivem apenas no navegador.

## Alternativas consideradas

- **Adiar reservas/investimentos para depois da 1.0:** são o núcleo do pedido original (alocação virtual, rendimento proporcional, uso de reservas).
- **Backend simples para sincronizar:** contraria privacidade por padrão e simplicidade operacional.
