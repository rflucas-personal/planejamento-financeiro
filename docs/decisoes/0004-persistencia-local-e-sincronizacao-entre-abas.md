# 0004 — Persistência local em IndexedDB e aviso entre abas

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

Não há backend nem login: os dados vivem no navegador da máquina de quem usa. O documento inteiro (planejamento, lançamentos, reservas, investimentos) cabe com folga em um único registro JSON, mas precisa sobreviver a recarregamentos e permitir recuperar o estado anterior a operações destrutivas (restaurar backup, carregar exemplo, reiniciar dados). O planejamento é feito no computador, possivelmente com mais de uma aba aberta.

## Decisão

- IndexedDB `planejamento-financeiro` com dois stores: `state` (documento atual, chave `current`) e `snapshots` (autoIncrement, últimos 10). Fallback para `localStorage` somente se IndexedDB não estiver disponível.
- `navigator.storage.persist()` é solicitado ao abrir para reduzir o risco de despejo pelo navegador.
- Toda gravação passa por uma fila encadeada (`saveChain`) e incrementa `meta.revision`.
- Um `BroadcastChannel('planejamento-financeiro')` avisa outras abas após cada gravação. Elas exibem um aviso de recarga; a última gravação vence, sem merge automático.
- Antes de restaurar backup, carregar dados de exemplo ou reiniciar dados, um snapshot é gravado.
- Preferências efêmeras (mês selecionado, filtros) ficam em `sessionStorage`/memória, nunca dados financeiros.

## Consequências

- Zero servidor e zero conta; limpar os dados do site significa perder o histórico se não houver backup exportado.
- Não há criptografia em repouso no navegador; o perfil do navegador é a fronteira de segurança.
- Abas concorrentes não mesclam edições: quem salvar por último vence e as demais são avisadas.

## Alternativas consideradas

- **Só `localStorage`:** limite de ~5 MB, síncrono e sem snapshots; mantido apenas como fallback.
- **File System Access API como armazenamento canônico:** indisponível em parte dos navegadores e exigiria permissão a cada sessão.
