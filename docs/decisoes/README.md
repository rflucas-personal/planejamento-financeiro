# Decisões de arquitetura (ADRs)

Registro curto das decisões que moldam o Planejamento Financeiro. Cada ADR é imutável depois de aceito; uma mudança posterior cria um novo ADR que substitui o anterior. O formato e os critérios estão na skill `decisao-tecnica` (`.opencode/skills/decisao-tecnica/SKILL.md`).

| ADR | Título | Status |
|---|---|---|
| [0001](0001-stack-estatica-sem-build.md) | Stack estática sem build e sem dependências de runtime | aceito |
| [0002](0002-dinheiro-em-centavos-e-competencia.md) | Dinheiro em centavos inteiros e competência por forma de pagamento | aceito |
| [0003](0003-comandos-puros-e-estado-derivado.md) | Núcleo puro com comandos que retornam novo estado | aceito |
| [0004](0004-persistencia-local-e-sincronizacao-entre-abas.md) | Persistência local em IndexedDB e aviso entre abas | aceito |
| [0005](0005-backup-criptografado-por-senha.md) | Backup criptografado por senha (AES-GCM + PBKDF2) | aceito |
| [0006](0006-importacao-canonica-e-deduplicacao.md) | Importação por CSV canônico com impressão digital determinística | aceito |
| [0007](0007-reservas-posicoes-virtuais-e-rendimento-proporcional.md) | Reservas como posições virtuais com rendimento proporcional | aceito |
| [0008](0008-reembolsaveis-fora-do-orcamento-e-baixa-integral.md) | Reembolsáveis fora do orçamento e baixa integral | aceito |
| [0009](0009-escopo-da-versao-1-0.md) | Escopo e limites da versão 1.0 | substituído em parte por 0018–0020 |
| [0010](0010-plano-mensal-herdado-ate-edicao.md) | Plano mensal herdado até edição | aceito |
| [0011](0011-cor-por-categoria-com-paleta-e-csp.md) | Cor por categoria com paleta e CSP | aceito |
| [0012](0012-orcamentos-vinculados-a-reservas-e-receitas-recebidas.md) | Orçamentos vinculados a reservas e receitas recebidas | aceito |
| [0013](0013-ocorrencias-automaticas-como-realizado.md) | Parcelas e recorrências como ocorrências automáticas realizadas | aceito |
| [0014](0014-importacao-atualiza-valor-da-recorrencia-no-mes.md) | Importação atualiza o valor da recorrência no mês | aceito |
| [0015](0015-compensacao-virtual-de-reservas.md) | Compensação virtual entre reservas no mês | aceito |
| [0016](0016-limites-do-transbordo-e-sobra-com-compensacao.md) | Limites do transbordo e sobra realizada com compensação | aceito |
| [0017](0017-compensacao-nao-revertida-com-aviso.md) | Compensação não revertida com aviso de excesso | aceito |
| [0018](0018-nuvem-opcional-google-drive-cofre.md) | Nuvem opcional no Google Drive com cofre criptografado | aceito |
| [0019](0019-worker-autenticacao-cloudflare.md) | Worker de autenticação OAuth na Cloudflare | aceito |
| [0020](0020-sincronizacao-por-dispositivo-sem-cas.md) | Sincronização por dispositivo, sem CAS do Drive, com conflito explícito | aceito |
