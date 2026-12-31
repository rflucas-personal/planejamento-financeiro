# 0003 — Núcleo puro com comandos que retornam novo estado

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

As regras financeiras precisam ser testáveis rapidamente no Node, sem navegador, e a interface não pode duplicar cálculo. O estado precisa ser serializável para IndexedDB, backups e restauração. Testes determinísticos exigem controlar IDs, datas e instantes.

## Decisão

- `app/js/core/` não acessa DOM, IndexedDB, relógio ou rede. É um conjunto de módulos puros.
- Comandos têm a forma `comando(state, params, ctx)` em que `ctx = { newId(prefix), now() }`. Eles clonam o estado recebido, validam as entradas, lançam `Error` com mensagem em português e retornam um **novo** estado; nunca mutam a entrada.
- IDs, datas e instantes entram sempre pela borda; o núcleo não chama `Date.now()` nem `crypto.randomUUID()`.
- `selectors.js` só deriva visões (mês, categoria, fatura, próximos meses, metas, posições) e nunca grava.
- A UI (`app/js/ui/`) e `app/js/app.js` só coletam dados, chamam comandos/selectors e renderizam.

## Consequências

- Testes unitários com `node --test` são rápidos e determinísticos, com `ctx` previsível.
- Cada comando carrega o documento inteiro; para o tamanho de uma família isso é irrelevante e simplifica snapshots, backup e desfazer por snapshot.
- A validação de estrutura vive em `validateStateDoc` (`model.js`) e protege tanto o carregamento quanto a restauração de backup.

## Alternativas consideradas

- **Mutação direta com eventos/store reativo:** mais difícil de testar e de serializar; descartado.
- **Banco relacional no navegador (SQLite/WASM):** dependência de runtime e complexidade desnecessárias para um documento JSON pequeno.
