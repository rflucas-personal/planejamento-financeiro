# AGENTS.md — Planejamento Financeiro

Mapa curto para agentes. Leia os documentos linkados conforme a tarefa; não duplique regras aqui.

## Regras não negociáveis

- **Privacidade:** nenhum dado financeiro real em código, testes, issues, commits, prints ou fixtures. Use apenas dados sintéticos. O app não faz chamadas de rede em execução.
- **Stack:** HTML, CSS e ES Modules sem framework, sem build e sem dependências de runtime. Ferramentas de desenvolvimento ficam em `devDependencies`.
- **Núcleo puro:** `app/js/core/` não acessa DOM, IndexedDB, relógio ou rede. Dinheiro é sempre inteiro em centavos; nunca use float para somar dinheiro.
- **Domínio:** leia [`docs/dominio.md`](docs/dominio.md) antes de alterar regras. Competência de cartão é o mês de vencimento da fatura; débito/PIX/dinheiro usam o mês da data.
- **Trunk-based:** commits pequenos e diretos na `main`, sem branches de longa duração e sem PR. Antes de cada commit rode `npm run check`. Nunca deixe a `main` quebrada; se o pipeline falhar, a correção é a próxima prioridade.
- **Pipeline:** `.github/workflows/pipeline.yml` verifica e só então publica `app/` no GitHub Pages. `.github/workflows/worker.yml` testa e publica `cloud/auth-worker/` na Cloudflare (com aviso e sem falhar se os secrets da Cloudflare ainda não estiverem configurados).
- **Nuvem opcional:** desligada por padrão, zero requisições externas sem conectar; arquivos no Drive sempre cifrados no cliente (AES-256-GCM/PBKDF2), o Worker de autenticação nunca recebe dados financeiros e conflitos de sincronização nunca são mesclados/sobrescritos silenciosamente.
- **Interface:** toda tela precisa funcionar em 390×844 e 1280×800, sem rolagem horizontal, com foco visível, rótulos, alvos de toque de 44 px e `prefers-reduced-motion`.
- **Golden rules:** compras parceladas não são lançamentos manuais em cada mês; recebível não é receita; aporte não é despesa; alocação virtual não movimenta dinheiro real; compensação virtual não é resgate nem aporte e não é revertida automaticamente; orçamento é teto total da categoria (recorrentes ocupam o teto, não somam por cima); backup na nuvem é cópia cifrada do documento inteiro e conflito de sincronização preserva as duas versões até escolha explícita.

## Por tarefa, leia

| Tarefa | Leia primeiro | Skill |
|---|---|---|
| Nova funcionalidade / recorte | `PRODUCT.md` | `produto-financeiro` |
| Decisão de arquitetura, dependência, esquema | `docs/arquitetura.md`, ADRs | `decisao-tecnica` |
| Regra financeira / cálculo | `docs/dominio.md` | `motor-financeiro` |
| Tela, componente, revisão visual | `DESIGN.md` | `interface-financeira` |
| Importação / formato / agente | `docs/importacao.md` | `importar-fatura`, `importar-debitos` |
| Implementação em geral | docs acima + testes existentes | `test-driven-development` |

## Estrutura

```text
app/                    aplicação estática publicada no Pages (sem build)
  index.html
  css/                  tokens e estilos
  js/core/              domínio puro, sem DOM/rede/armazenamento
  js/cloud/             OAuth, Drive REST e orquestração da nuvem
  js/ui/                telas e componentes
  js/storage.js         IndexedDB + fallback (inclui store cloud)
  js/app.js             bootstrap, rotas, eventos
  assets/               fontes e ícones locais
cloud/auth-worker/      Worker Cloudflare de OAuth (deploy separado; sem dados financeiros)
tests/unit/             node --test
tests/e2e/              Playwright
docs/                   domínio, arquitetura, importação, ADRs em docs/decisoes/
prompts/                prompts prontos para agentes converterem prints/PDFs em CSV
scripts/                utilitários de desenvolvimento (inclui validar-csv-importacao.mjs)
.opencode/skills/       skills do projeto e convidados (importar-fatura, importar-debitos etc.)
.github/workflows/      pipeline trunk-based
```

## Comandos

```bash
npm run check        # tudo o que o pipeline exige
npm run check:js     # sintaxe
npm run check:types  # JSDoc/TS sem emitir
npm run test:unit    # regras determinísticas + Worker/crypto/sync
npm run test:worker  # só o handler do Worker OAuth
npm run test:e2e     # navegador real (Playwright)
npm run serve        # app em http://127.0.0.1:4173
```

## Definição de pronto

1. Comportamento descrito com critérios de aceite (issue ou plano curto).
2. Testes cobrindo regra e, quando houver UI, fluxo real em desktop e mobile.
3. `npm run check` verde localmente.
4. Documentação afetada atualizada (domínio, arquitetura, DESIGN ou importação).
5. Commit convencional em português (`feat:`, `fix:`, `docs:`, `test:`, `chore:`), push na `main` e pipeline verde.

## Limites do MVP (não reabrir sem decisão explícita)

Sem backend, login, sincronização em nuvem, saldo bancário, orçamento por pessoa, rateio ou baixa parcial de reembolsável, cálculo automático de rendimento/IR, notificações, multiusuário ou IA no cliente. Veja `PRODUCT.md`.
