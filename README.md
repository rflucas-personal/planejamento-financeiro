# Planejamento Financeiro

Aplicativo web de planejamento financeiro familiar. Roda inteiramente no navegador, é publicado como site estático no GitHub Pages e guarda os dados apenas na máquina de quem usa.

**Site:** https://rflucas-personal.github.io/planejamento-financeiro/

Nenhum dado financeiro real vive neste repositório. O app não tem backend, conta, telemetria, CDN, IA no cliente nem chamadas de rede em execução.

## O que ele faz

- Planeja o mês por categoria: receitas, orçamentos e aportes para objetivos.
- Compra parcelada vira um cronograma: o comprometimento dos meses seguintes é derivado, não digitado à mão.
- Fatura de cartão e gastos em débito/PIX entram por CSV ou por arquivo produzido por um agente a partir de prints/PDFs, usando as skills em `.opencode/skills/` e os prompts em `prompts/`.
- Reembolsáveis ficam fora do orçamento doméstico e são controlados como valores a receber.
- Reservas por objetivo podem pagar gastos; o que faltar continua sendo despesa do mês.
- Investimentos têm saldo atualizado manualmente e posições virtuais por objetivo; rendimento é distribuído proporcionalmente e realocações não movem dinheiro real.
- Backup completo criptografado por senha, com restauração versionada.

## Rodar localmente

Requer Node 22 e Python 3 apenas para desenvolvimento e testes.

```bash
npm install
npm run check      # sintaxe + tipos + testes unitários + Playwright
npm run serve      # http://127.0.0.1:4173
```

A aplicação é a pasta `app/`. Não há etapa de build.

## Fluxo de desenvolvimento

Trunk-based: commits diretos na `main`. Cada push dispara o workflow `Pipeline`:

```text
push na main → verificar (sintaxe, tipos, unidade, interface) → publicar GitHub Pages
```

Se a verificação falhar, o deploy não acontece. O pipeline e o site também podem ser acionados manualmente em Actions.

## Documentação

- [`AGENTS.md`](AGENTS.md) — ponto de entrada para agentes.
- [`PRODUCT.md`](PRODUCT.md) — problema, princípios e escopo.
- [`DESIGN.md`](DESIGN.md) — direção visual e padrões de interface.
- [`docs/dominio.md`](docs/dominio.md) — modelo financeiro e invariantes.
- [`docs/arquitetura.md`](docs/arquitetura.md) — módulos, persistência, privacidade.
- [`docs/importacao.md`](docs/importacao.md) — formatos importáveis e uso das skills de importação.
- [`docs/decisoes/`](docs/decisoes/) — ADRs (stack, competência, persistência, backup, importação, reservas/reembolsáveis, escopo 1.0).
- [`.opencode/skills/`](.opencode/skills/) — skills do projeto, incluindo `importar-fatura` e `importar-debitos`.
- [`prompts/`](prompts/) — prompts prontos para colar em qualquer agente que converta prints/PDFs em CSV.
- [`scripts/validar-csv-importacao.mjs`](scripts/validar-csv-importacao.mjs) — valida um CSV com o mesmo núcleo do app antes de importar.

## Backup e privacidade

Os dados ficam no IndexedDB daquele navegador. Limpar dados do site, trocar de navegador ou de computador sem backup significa perder o histórico. Exporte backups com senha regularmente e guarde a senha fora do navegador (por exemplo, em um gerenciador de senhas). Não há recuperação de senha.

O código roda em `github.io`, mas os dados financeiros não são enviados ao GitHub.
