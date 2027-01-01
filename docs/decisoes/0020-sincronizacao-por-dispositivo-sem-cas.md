# 0020 — Sincronização por dispositivo, sem CAS do Drive, com conflito explícito

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

O Google Drive v3 não documenta escrita condicional (`If-Match`/ETag) para atualização de arquivos; o v2 tem ETag/`If-Match`, mas é API legada e o contrato não é documentado para escrita condicional. Ainda assim é preciso permitir que mais de um navegador/dispositivo use a mesma pasta sem perder dados quando dois lados mudam. O produto não deve fazer merge silencioso de um ledger financeiro.

## Decisão

- **Cada dispositivo escreve apenas o próprio arquivo-cabeça** `estado-<deviceId>.pfc` (nome aleatório estável em `cloud.deviceId`). Nenhum dispositivo sobrescreve o cabeça de outro; o Drive não precisa de compare-and-swap.
- Cada snapshot contém, além do estado cifrado, `sync = { revisionId, parentRevisionId, ancestors, deviceId, savedAt }`. `revisionId` é novo a cada envio; `parent` é a revisão remota que o dispositivo tinha como última sincronizada; `ancestors` guarda até 50 IDs para detectar descendência.
- O planejador puro `app/js/core/sync.js` (`planCloudSync`) recebe `localDirty`, `lastSyncedRevisionId` e as cabeças remotas decifradas e decide:
  - `noop`: nada mudou;
  - `push`: envia snapshot (nuvem vazia, ou só local mudou);
  - `pull`: baixa a ponta remota quando o local está limpo e a revisão remota descende da última sincronizada;
  - `conflict`: quando os dois lados mudaram, quando as pontas divergem ou na primeira conexão com dados remotos. Nunca sobrescreve nem mescla automaticamente.
- Snapshots do histórico vão para `Planejamento Financeiro/historico/` (imutáveis), com limite de frequência de 30 minutos por dispositivo e gravação forçada antes de resolver conflito/restaurar histórico.
- Em conflito, a interface mostra "Usar versão do Google Drive" e "Manter minha versão"; a versão preterida é preservada em snapshot local e no histórico da nuvem. Ao escolher a remota, o cabeça do dispositivo é atualizado para a mesma revisão, evitando um ramo fantasma.
- `pull` automático é adiado enquanto há diálogo aberto, edição inline ou pré-visualização de restauração (`isEditing`). Abas concorrentes usam Web Locks (`planejamento-financeiro-cloud-sync`) para que só uma sincronize por vez.
- Primeira conexão com dados nos dois lados exige escolha explícita; nunca baixa por cima do estado local sem confirmação. Restaurar um snapshot do histórico substitui o estado local (com snapshot local antes) e marca como alteração a enviar.

## Consequências

- Não dependemos de API legada do Drive nem de escrita condicional inexistente; a correção vem do protocolo de arquivos por dispositivo e do planejador testado.
- Conflitos não são resolvidos por merge campo a campo; o usuário escolhe uma versão inteira e a outra fica preservada. Merge automático/CRDT fica fora deste marco.
- O histórico pode acumular arquivos pequenos; não há poda automática nesta versão (o usuário pode apagar os dados da nuvem ou limpar a pasta no Drive).
- O cabeça de um dispositivo inativo permanece como ponta até ser superado; se divergir, aparece como conflito para escolha — nunca é apagado silenciosamente.

## Alternativas consideradas

- **Cabeça único com `If-Match` do Drive v2:** funciona em testes da comunidade, mas depende de API legada e contrato não documentado; rejeitado como base de correção.
- **Cabeça único no v3 com leitura antes da escrita:** janela de corrida e risco de sobrescrita; rejeitado.
- **CRDT (Yjs/Automerge) para merge automático:** exigiria reescrever o modelo e adicionar dependência de runtime; adiado.
