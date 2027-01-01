# Produto — Planejamento Financeiro

## Plataforma

Aplicação web estática, instalável como site comum, publicada no GitHub Pages. Roda em navegador moderno, sem servidor de dados e sem build. Persistência canônica no IndexedDB do dispositivo; backup manual criptografado e, opcionalmente, backup automático cifrado no Google Drive do usuário com um Worker sem estado apenas para trocar tokens OAuth.

## Usuários

Uma família que planeja o mês a partir do salário e concentra a maior parte dos gastos em cartão de crédito. O planejamento é mensal, feito no computador; consultas e pequenos ajustes podem acontecer no celular. O idioma é português do Brasil.

## Propósito

Responder, mês a mês: quanto entra, quanto já está comprometido, quanto cada área pode gastar, quanto falta para cada objetivo e quanto sobra de fato. O sistema substitui uma planilha grande e ambígua por um ledger determinístico que deriva parcelas, projeções, reservas e alocações.

## Contexto operacional

- A renda do mês é planejada e pode ter mais de uma linha (salário, salário de outra pessoa, extras).
- Despesas de cartão pertencem ao mês de vencimento da fatura. Débito, PIX e dinheiro pertencem ao mês da data.
- Compras parceladas são fatos únicos com cronograma; cada parcela entra automaticamente como gasto realizado no mês da fatura.
- Gastos recorrentes previsíveis geram ocorrências automáticas realizadas e ocupam o orçamento da categoria; não são um segundo orçamento.
- Compras feitas para outras pessoas ou para o Ateliê Bonjour são reembolsáveis: ficam fora do orçamento doméstico e viram valores a receber. O recebimento não é receita.
- Reservas são objetivos com meta. Aportes param ao atingir a meta. Gastos podem usar a reserva; se faltar saldo, o restante é despesa do mês.
- Investimentos têm saldo atualizado manualmente. Posições virtuais distribuem o ativo entre objetivos; rendimento é proporcional; realocação virtual não move dinheiro real.
- Importações chegam por CSV canônico, inclusive arquivos produzidos por um agente a partir de prints/PDFs.
- Nuvem opcional (desligada por padrão): conectar o Google Drive via OAuth com escopo `drive.file`, criar um cofre local criptografado (AES-256-GCM/PBKDF2), enviar snapshots automaticamente após alterações locais, baixar versões remotas quando o dispositivo está limpo, resolver conflitos de versão sem sobrescrita silenciosa, restaurar snapshots do histórico e desconectar/apagar os dados da nuvem. O Worker de autenticação não recebe dados financeiros.
- Reservas e alocações do mês oferecem uma melhor estratégia de compensação: resgates pendentes e aportes pendentes são casados por realocação virtual dentro do mesmo investimento antes de qualquer movimentação real.

## Capacidades da versão 1.0

- Mês: receitas planejadas e recebidas, orçamentos por categoria agrupados por reserva, aportes planejados, realizado (incluindo parcelas e recorrências automáticas), sobra e alocações por objetivo; totais mostram planejado e realizado lado a lado; movimentos do mês têm filtros no cabeçalho (data, descrição, categoria, forma/cartão, situação) e ordenação por coluna; ocorrências automáticas podem ser excluídas pontualmente.
- Reservas ligadas a orçamentos: Capital de Giro cobre excessos do dia a dia, Viagem desconta gastos do aporte, Emergência recebe a sobra até o teto e transborda para Futura Casa; aportes e resgates são transferências editáveis e confirmáveis.
- Categorias com cor própria e marcador visual nas tabelas; regras de classificação reutilizáveis na importação.
- Lançamentos manuais de despesas e estornos, com forma de pagamento, vínculo opcional a parcela/recorrente, reembolsável e uso de reserva; edição inline nas tabelas de Mês e Movimentos, edição completa em diálogo e exclusão de lançamentos já inseridos; reclassificar uma parcela atualiza a compra parcelada e todas as parcelas futuras.
- Movimentos: busca e filtros combináveis por competência, categoria, cartão, forma de pagamento, reembolsável, tipo (despesa/crédito) e devedor; parcelas e recorrências aparecem como movimentos realizados automáticos do mês, sem botão de lançar, e podem ser excluídas no mês se o gasto mudar ou não acontecer.
- Importação futura reconhece parcelas e recorrências existentes (inclusive com valor diferente no mês), mantém a categoria, substitui a ocorrência automática daquele mês pelo valor importado e marca a mesma movimentação como duplicada em vez de criar outra.
- Compromissos: compras parceladas em lista (agrupável por categoria), despesas recorrentes e ocorrências automáticas do mês; projeção dos próximos meses já com parcelas e recorrências no realizado.
- Importação de fatura de cartão e de débito/PIX/dinheiro, com regras de classificação, deduplicação e criação/vínculo de parcelamentos.
- Reembolsáveis: devedores, recebíveis, baixa integral e resumo de valores em aberto.
- Reservas: objetivos, metas, aportes, resgates, atualização de saldo, rendimento proporcional, realocação e uso em despesas.
- Backup criptografado por senha (AES-GCM/PBKDF2), restauração com pré-visualização, dados de exemplo sintéticos e reinício.
- Privacidade: por padrão, zero requisições externas em execução; fontes, scripts e ativos locais; CSP restritiva com rede permitida só para os endpoints opcionais da nuvem (Google Drive e Worker de autenticação) quando o usuário conecta.

## Fora do escopo da 1.0

Backend de dados próprio, login próprio, sincronização fora do Google Drive (outros provedores ficam para depois), merge automático/CRDT de edições concorrentes, conciliação de saldo bancário, orçamento por pessoa, rateio ou baixa parcial de reembolsável, cálculo automático de CDI, apuração de IR/come-cotas, criptografia dos dados em repouso no navegador, PDF nativo no navegador, notificações, multiusuário, IA no cliente. O Worker de autenticação sem dados financeiros faz parte da nuvem opcional.

## Princípios de produto

1. **Decidir, não só mostrar.** A tela Mês responde o que fazer com o dinheiro que entra.
2. **Planejado, realizado e automático são camadas explícitas.** Nunca somar sem rótulo.
3. **Uma fonte de verdade por conceito.** Categoria não é orçamento; orçamento não é reserva; recebível não é receita.
4. **O sistema deriva o que dá para derivar.** Parcelas futuras, faltantes, totais e rendimento proporcional.
5. **Privacidade por padrão.** O que é local só sai quando o usuário conecta a nuvem, e só em forma cifrada; nenhum dado financeiro passa pelo Worker de autenticação.
6. **Densidade com legibilidade.** Tabela de planejamento densa no desktop, cartões claros no celular.
7. **Simplicidade operacional.** Sem framework, sem build, sem dependências de runtime.

## Critérios de sucesso

- Um mês inteiro pode ser planejado e conferido sem tocar na planilha.
- Reimportar a mesma fatura não duplica nada.
- Os exemplos canônicos do domínio (parcelas, reembolsável, reserva insuficiente, meta atingida, rendimento proporcional, realocação) são cobertos por testes.
- Backup e restauração funcionam em navegador limpo.
- A nuvem opcional: conectar o Drive, salvar automaticamente, baixar em outro dispositivo, conflitos explícitos e restauração pelo histórico, sem colocar dados em texto claro no provedor.
- O site publicado não faz nenhuma requisição externa com a nuvem desligada, só permite os endpoints opcionais ao conectar e não contém dados reais.
