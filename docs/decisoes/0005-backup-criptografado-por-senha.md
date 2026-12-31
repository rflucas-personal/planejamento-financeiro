# 0005 — Backup criptografado por senha (AES-GCM + PBKDF2)

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

Os dados ficam no navegador, sem nuvem e sem sincronização. Trocar de computador, limpar o navegador ou reinstalar o sistema apagaria o histórico. Um backup em texto claro no computador ou em uma pasta de nuvem exporia os dados financeiros da família. A senha ficará guardada em um gerenciador de senhas (Bitwarden).

## Decisão

- Exportar um arquivo `.pfbk` com envelope JSON `{format, version, encrypted, exportedAt, kdf, cipher, ciphertext}`.
- Criptografia **AES-256-GCM** com chave derivada por **PBKDF2-HMAC-SHA-256**, 310.000 iterações, salt aleatório de 16 bytes e IV de 12 bytes. Tudo via Web Crypto do navegador (e disponível no Node 22 para testes).
- A senha nunca é armazenada nem sai do dispositivo; exige no mínimo 8 caracteres e confirmação. Não existe recuperação de senha.
- Restaurar: decifra, valida com `validateStateDoc`, mostra uma pré-visualização com contagens e só substitui o documento após confirmação explícita; antes, grava snapshot local.
- Exportar marca `settings.lastBackupAt` e a tela Ajustes mostra quando foi o último backup.

## Consequências

- O arquivo pode ser guardado em nuvem ou pendrive sem expor o conteúdo em claro.
- Esquecer a senha torna o backup inutilizável; isso é intencional e deve ser comunicado na interface.
- Parâmetros criptográficos são parte do formato: alterá-los exige novo ADR e compatibilidade de leitura.

## Alternativas consideradas

- **Backup JSON sem senha:** simples, mas inaceitável para dados financeiros.
- **Criptografia com chave do dispositivo:** não permitiria restaurar em outro computador.
