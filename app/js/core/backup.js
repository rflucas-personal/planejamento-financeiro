// Backup criptografado por senha: AES-256-GCM com chave derivada por PBKDF2.
// A senha nunca é armazenada. Esquecê-la torna o arquivo inutilizável.
import { clone, validateStateDoc, SCHEMA_VERSION } from './model.js';

export const BACKUP_FORMAT = 'planejamento-financeiro-backup';
export const BACKUP_VERSION = 1;
export const KDF_ITERATIONS = 310000;
const MIN_PASSWORD_LENGTH = 8;

function subtleCrypto() {
  const c = globalThis.crypto;
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error('Esta página não oferece Web Crypto. Use um navegador atual em HTTPS ou localhost.');
  }
  return c;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) {
    throw new Error('Base64 inválido.');
  }
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(password, salt, iterations) {
  const crypto = subtleCrypto();
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function validateBackupPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`A senha do backup precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
}

/** Gera o texto JSON do backup criptografado. `exportedAt` deve ser um instante ISO. */
export async function createEncryptedBackup(state, password, exportedAt) {
  validateBackupPassword(password);
  if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) {
    throw new Error('Instante de exportação inválido.');
  }
  const crypto = subtleCrypto();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, KDF_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify(state));
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  const envelope = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    encrypted: true,
    exportedAt,
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64(salt),
    },
    cipher: {
      name: 'AES-GCM',
      iv: bytesToBase64(iv),
    },
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
  return JSON.stringify(envelope, null, 2);
}

/**
 * Decifra e valida um backup. Retorna { state, exportedAt }.
 * Lança erro com mensagem amigável se a senha estiver errada ou o arquivo for inválido.
 */
export async function decryptBackup(text, password) {
  if (typeof password !== 'string' || !password) throw new Error('Informe a senha do backup.');
  let envelope;
  try {
    envelope = JSON.parse(text);
  } catch {
    throw new Error('Arquivo de backup inválido: não foi possível ler o JSON.');
  }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new Error('Arquivo de backup inválido.');
  }
  if (envelope.format !== BACKUP_FORMAT) throw new Error('Este arquivo não é um backup do Planejamento Financeiro.');
  if (envelope.version !== BACKUP_VERSION) throw new Error(`Versão de backup não suportada (${String(envelope.version)}).`);
  if (envelope.encrypted !== true) throw new Error('Somente backups criptografados por senha são aceitos.');
  const kdf = envelope.kdf;
  const cipher = envelope.cipher;
  if (
    !kdf || kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' ||
    !Number.isInteger(kdf.iterations) || kdf.iterations < 100000 || kdf.iterations > 5000000 ||
    !cipher || cipher.name !== 'AES-GCM' || typeof envelope.ciphertext !== 'string'
  ) {
    throw new Error('Envelope de backup inválido ou corrompido.');
  }
  let salt;
  let iv;
  let ciphertext;
  try {
    salt = base64ToBytes(kdf.salt);
    iv = base64ToBytes(cipher.iv);
    ciphertext = base64ToBytes(envelope.ciphertext);
  } catch {
    throw new Error('Envelope de backup inválido ou corrompido.');
  }
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length === 0) {
    throw new Error('Envelope de backup inválido ou corrompido.');
  }
  try {
    const key = await deriveKey(password, salt, kdf.iterations);
    const plainBuffer = await subtleCrypto().subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const plainText = new TextDecoder().decode(plainBuffer);
    const data = JSON.parse(plainText);
    const validation = validateStateDoc(data);
    if (!validation.ok) {
      throw new Error(`Backup com dados inválidos: ${validation.errors[0]}`);
    }
    return { state: validation.state, exportedAt: envelope.exportedAt || null };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Backup com dados inválidos')) throw error;
    throw new Error('Senha incorreta ou backup corrompido.');
  }
}

/** Marca a data do último backup bem-sucedido no documento. */
export function markBackupDone(state, exportedAt) {
  if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) {
    throw new Error('Instante de backup inválido.');
  }
  const next = clone(state);
  next.settings.lastBackupAt = exportedAt;
  return next;
}

export { SCHEMA_VERSION };
