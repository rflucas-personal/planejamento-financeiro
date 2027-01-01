# 0018 — Nuvem opcional no Google Drive com cofre criptografado

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

O ADR 0009 deixava nuvem, login e sincronização fora do escopo da 1.0. O usuário pediu um novo marco: backup automático em armazenamento próprio (bring your own storage), começando pelo Google Drive, com login e sincronização entre dispositivos. Os dados financeiros são privados e o app é estático no GitHub Pages; o Google não pode receber o documento em texto claro.

## Decisão

- A nuvem é **opt-in e desligada por padrão**. Sem conectar, o app continua sem nenhuma requisição de rede.
- Pasta visível `Planejamento Financeiro` no Drive, criada pelo app, com escopo mínimo `https://www.googleapis.com/auth/drive.file` (não sensível). O restante do Drive não é acessível.
- Os arquivos no Drive são sempre cifrados no navegador com **AES-256-GCM** e chave derivada por **PBKDF2-HMAC-SHA-256 com 310.000 iterações** (mesmos parâmetros do ADR 0005), num cofre próprio:
  - `cofre.json` guarda somente formato, `vaultId` e parâmetros públicos de KDF (salt incluído); não contém segredo nem dados financeiros.
  - A senha do cofre nunca é armazenada nem enviada. A chave derivada é mantida em memória e guardada no IndexedDB como `CryptoKey` **não exportável**, para permitir o backup automático depois de recarregar o navegador.
  - Cada snapshot tem IV aleatório de 12 bytes e cifra `{ state, sync }`; o payload é validado com `validateStateDoc` depois de decifrar.
- O documento financeiro (`schemaVersion: 2`), o backup manual `.pfbk` e seus parâmetros não mudam. Metadados da nuvem (deviceId, revisão sincronizada, vault, chave, refresh token, pasta) ficam no store `cloud` do IndexedDB (banco versão 2) e **não** entram no documento nem no backup manual.
- CSP em `app/index.html` passa a permitir `connect-src` apenas para `https://www.googleapis.com` e para o Worker de autenticação. Não há script externo; o login é um redirecionamento de página inteira.
- O Worker de autenticação (ADR 0019) troca apenas códigos/tokens OAuth; nenhum dado financeiro passa por ele.
- Ajustes oferece conectar, criar/abrir cofre, sincronizar, histórico, resolver conflitos, desconectar deste dispositivo e apagar os dados da nuvem. Apagar dados é explícito e confirmado.

## Consequências

- O Google vê apenas arquivos cifrados e metadados genéricos (nome, tamanho e datas); não vê o conteúdo financeiro.
- Esquecer a senha do cofre torna os snapshots da nuvem inutilizáveis; não há recuperação. A chave guardada no navegador reduz o atrito, mas o perfil do navegador continua sendo a fronteira de segurança dos dados locais e da chave neste dispositivo.
- O app passa a depender opcionalmente de dois serviços externos (Google Drive e Worker de autenticação). Falhas neles não bloqueiam o uso local.
- A cópia manual `.pfbk` continua sendo o backup portátil e independente da nuvem.

## Alternativas consideradas

- **Guardar JSON em texto claro no Drive:** inaceitável para dados financeiros.
- **`drive.appdata` (pasta oculta):** menos visível ao usuário, porém dificulta portabilidade e inspeção; a pasta visível com `drive.file` mantém o usuário dono dos arquivos.
- **Criptografar só no servidor/Worker:** exigiria confiar dados financeiros a um backend; contraria o local-first.
- **Login sem backend com GIS token model:** só access token curto, sem refresh token e com popup a cada renovação; não atende backup automático (ver ADR 0019).
