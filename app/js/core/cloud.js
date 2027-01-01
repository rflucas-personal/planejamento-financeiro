// Cofre e snapshots da nuvem: AES-256-GCM com chave derivada por PBKDF2.
// Módulo puro (Web Crypto apenas): sem DOM, sem rede, sem relógio.
import { validateStateDoc } from './model.js';

export const CLOUD_FORMAT = 'planejamento-financeiro-cloud';
export const CLOUD_SNAPSHOT_FORMAT = 'planejamento-financeiro-cloud-snapshot';
export const CLOUD_VERSION = 1;
export const CLOUD_KDF_ITERATIONS = 310000;
export const CLOUD_MIN_PASSWORD_LENGTH = 8;
export const CLOUD_VAULT_FILE = 'cofre.json';
export const CLOUD_FOLDER_NAME = 'Planejamento Financeiro';
export const CLOUD_HISTORY_FOLDER = 'historico';
export const CLOUD_MAX_UPLOAD_BYTES = 4500000;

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

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  subtleCrypto().getRandomValues(bytes);
  return bytes;
}

function randomId() {
  return bytesToBase64(randomBytes(16))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function validateCloudPassword(password) {
  if (typeof password !== 'string' || password.length < CLOUD_MIN_PASSWORD_LENGTH) {
    throw new Error(`A senha do cofre precisa ter pelo menos ${CLOUD_MIN_PASSWORD_LENGTH} caracteres.`);
  }
}

function normalizeKdf(kdf) {
  if (
    !kdf || typeof kdf !== 'object' || Array.isArray(kdf) ||
    kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' ||
    !Number.isInteger(kdf.iterations) || kdf.iterations < 100000 || kdf.iterations > 5000000 ||
    typeof kdf.salt !== 'string'
  ) {
    throw new Error('Parâmetros de criptografia do cofre inválidos.');
  }
  const salt = base64ToBytes(kdf.salt);
  if (salt.length !== 16) throw new Error('Parâmetros de criptografia do cofre inválidos.');
  return {
    name: 'PBKDF2',
    hash: 'SHA-256',
    iterations: kdf.iterations,
    salt: kdf.salt,
  };
}

/** Metadados públicos do cofre, guardados em cofre.json (sem segredo). */
export function createVaultMetadata() {
  return {
    format: CLOUD_FORMAT,
    version: CLOUD_VERSION,
    vaultId: `vault_${randomId()}`,
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: CLOUD_KDF_ITERATIONS,
      salt: bytesToBase64(randomBytes(16)),
    },
  };
}

export function validateVaultMetadata(value) {
  let data = value;
  if (typeof value === 'string') {
    try {
      data = JSON.parse(value);
    } catch {
      throw new Error('Arquivo do cofre inválido: não foi possível ler o JSON.');
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Arquivo do cofre inválido.');
  }
  if (data.format !== CLOUD_FORMAT) throw new Error('Este arquivo não é um cofre do Planejamento Financeiro.');
  if (data.version !== CLOUD_VERSION) throw new Error(`Versão de cofre não suportada (${String(data.version)}).`);
  if (typeof data.vaultId !== 'string' || !/^vault_[A-Za-z0-9_-]{8,80}$/.test(data.vaultId)) {
    throw new Error('Identificador do cofre inválido.');
  }
  return {
    format: CLOUD_FORMAT,
    version: CLOUD_VERSION,
    vaultId: data.vaultId,
    kdf: normalizeKdf(data.kdf),
  };
}

export function vaultMetadataToJson(vault) {
  return JSON.stringify(validateVaultMetadata(vault), null, 2);
}

/** Deriva a chave AES-GCM do cofre. A chave não é exportável. */
export async function deriveCloudKey(password, vault) {
  validateCloudPassword(password);
  const normalized = validateVaultMetadata(vault);
  const crypto = subtleCrypto();
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: base64ToBytes(normalized.kdf.salt),
      iterations: normalized.kdf.iterations,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function validateSyncMetaForEncrypt(sync) {
  if (
    !sync || typeof sync !== 'object' || Array.isArray(sync) ||
    typeof sync.revisionId !== 'string' || !sync.revisionId ||
    typeof sync.deviceId !== 'string' || !sync.deviceId ||
    typeof sync.savedAt !== 'string' || Number.isNaN(Date.parse(sync.savedAt))
  ) {
    throw new Error('Metadados de sincronização inválidos.');
  }
  if (sync.parentRevisionId != null && typeof sync.parentRevisionId !== 'string') {
    throw new Error('Metadados de sincronização inválidos.');
  }
  if (sync.ancestors != null && (!Array.isArray(sync.ancestors) || sync.ancestors.some((id) => typeof id !== 'string'))) {
    throw new Error('Metadados de sincronização inválidos.');
  }
}

/** Cria o texto JSON do snapshot cifrado com o estado + metadados de sync. */
export async function encryptCloudSnapshot({ state, sync }, key, vault) {
  const normalizedVault = validateVaultMetadata(vault);
  const validation = validateStateDoc(state);
  if (!validation.ok) throw new Error(`Estado inválido para envio: ${validation.errors[0]}`);
  validateSyncMetaForEncrypt(sync);
  const crypto = subtleCrypto();
  if (!key || key.type !== 'secret' || key.algorithm?.name !== 'AES-GCM') {
    throw new Error('Chave do cofre inválida.');
  }
  const iv = randomBytes(12);
  const plaintext = new TextEncoder().encode(JSON.stringify({
    format: CLOUD_SNAPSHOT_FORMAT,
    version: CLOUD_VERSION,
    state: validation.state,
    sync: {
      revisionId: sync.revisionId,
      parentRevisionId: sync.parentRevisionId || null,
      ancestors: Array.isArray(sync.ancestors) ? sync.ancestors.slice(0, 50) : [],
      deviceId: sync.deviceId,
      savedAt: sync.savedAt,
    },
  }));
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return JSON.stringify({
    format: CLOUD_FORMAT,
    version: CLOUD_VERSION,
    vaultId: normalizedVault.vaultId,
    kdf: normalizedVault.kdf,
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
  }, null, 2);
}

/** Decifra e valida um snapshot da nuvem. */
export async function decryptCloudSnapshot(text, key, { expectedVaultId = '' } = {}) {
  if (typeof text !== 'string' || !text) throw new Error('Snapshot da nuvem vazio ou inválido.');
  let envelope;
  try {
    envelope = JSON.parse(text);
  } catch {
    throw new Error('Snapshot da nuvem inválido: não foi possível ler o JSON.');
  }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new Error('Snapshot da nuvem inválido.');
  }
  if (envelope.format !== CLOUD_FORMAT) throw new Error('Este arquivo não é um snapshot do Planejamento Financeiro.');
  if (envelope.version !== CLOUD_VERSION) throw new Error(`Versão de snapshot não suportada (${String(envelope.version)}).`);
  if (typeof envelope.vaultId !== 'string') throw new Error('Snapshot da nuvem sem cofre.');
  if (expectedVaultId && envelope.vaultId !== expectedVaultId) {
    throw new Error('Este snapshot pertence a outro cofre.');
  }
  if (!envelope.cipher || envelope.cipher.name !== 'AES-GCM' || typeof envelope.ciphertext !== 'string') {
    throw new Error('Envelope do snapshot inválido ou corrompido.');
  }
  let kdf;
  let iv;
  let ciphertext;
  try {
    kdf = normalizeKdf(envelope.kdf);
    iv = base64ToBytes(envelope.cipher.iv);
    ciphertext = base64ToBytes(envelope.ciphertext);
  } catch {
    throw new Error('Envelope do snapshot inválido ou corrompido.');
  }
  if (iv.length !== 12 || ciphertext.length === 0) {
    throw new Error('Envelope do snapshot inválido ou corrompido.');
  }
  if (!key || key.type !== 'secret' || key.algorithm?.name !== 'AES-GCM') {
    throw new Error('Chave do cofre inválida.');
  }
  let plain;
  try {
    const plainBuffer = await subtleCrypto().subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    plain = JSON.parse(new TextDecoder().decode(plainBuffer));
  } catch {
    throw new Error('Senha do cofre incorreta ou snapshot corrompido.');
  }
  if (
    !plain || typeof plain !== 'object' ||
    plain.format !== CLOUD_SNAPSHOT_FORMAT || plain.version !== CLOUD_VERSION
  ) {
    throw new Error('Conteúdo do snapshot inválido.');
  }
  const validation = validateStateDoc(plain.state);
  if (!validation.ok) throw new Error(`Snapshot com dados inválidos: ${validation.errors[0]}`);
  const sync = plain.sync;
  validateSyncMetaForEncrypt(sync);
  return {
    state: validation.state,
    sync: {
      revisionId: sync.revisionId,
      parentRevisionId: sync.parentRevisionId || null,
      ancestors: Array.isArray(sync.ancestors) ? sync.ancestors.slice(0, 50) : [],
      deviceId: sync.deviceId,
      savedAt: sync.savedAt,
    },
    vaultId: envelope.vaultId,
    kdf,
  };
}
