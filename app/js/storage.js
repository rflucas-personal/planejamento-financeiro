// Persistência local: IndexedDB para o documento e snapshots, com fallback para
// localStorage quando IndexedDB não está disponível. Nenhuma chamada de rede.

const DB_NAME = 'planejamento-financeiro';
const DB_VERSION = 2;
const STORE_STATE = 'state';
const STORE_SNAPSHOTS = 'snapshots';
const STORE_CLOUD = 'cloud';
const LOCAL_STATE_KEY = 'planejamento-financeiro:state';
const LOCAL_SNAPSHOTS_KEY = 'planejamento-financeiro:snapshots';
const LOCAL_CLOUD_KEY = 'planejamento-financeiro:cloud';
const MAX_SNAPSHOTS = 10;

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB indisponível.'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(STORE_CLOUD)) {
        db.createObjectStore(STORE_CLOUD, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error('Falha ao abrir IndexedDB.'));
    request.onblocked = () => reject(new Error('IndexedDB bloqueado por outra aba.'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Falha no IndexedDB.'));
  });
}

/** @returns {Promise<void>} */
function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Falha na transação do IndexedDB.'));
    tx.onabort = () => reject(tx.error || new Error('Transação do IndexedDB cancelada.'));
  });
}

function readLocalState() {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Carrega o estado salvo. Retorna { state, mode } — state é null se não houver
 * documento (primeiro acesso) e mode é 'indexeddb', 'localstorage' ou 'none'.
 */
export async function loadState() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_STATE, 'readonly');
    const record = await requestResult(tx.objectStore(STORE_STATE).get('current'));
    if (record && record.state) return { state: record.state, mode: 'indexeddb' };
    // Pode haver dados antigos apenas no fallback.
    const local = readLocalState();
    return { state: local, mode: local ? 'localstorage' : 'indexeddb' };
  } catch {
    const local = readLocalState();
    return { state: local, mode: local ? 'localstorage' : 'none' };
  }
}

/** Salva o documento inteiro. Lança erro se nem IndexedDB nem localStorage funcionarem. */
export async function saveState(state) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_STATE, 'readwrite');
    tx.objectStore(STORE_STATE).put({ key: 'current', state, savedAt: new Date().toISOString() });
    await transactionDone(tx);
    return 'indexeddb';
  } catch {
    try {
      localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
      return 'localstorage';
    } catch {
      throw new Error('Não foi possível salvar neste navegador. Exporte um backup e verifique o espaço disponível.');
    }
  }
}

/** Guarda um snapshot local antes de restauração, migração ou reinício. */
export async function saveSnapshot(state, reason = 'manual') {
  const snapshot = { state, reason: String(reason).slice(0, 80), savedAt: new Date().toISOString() };
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    store.add(snapshot);
    await transactionDone(tx);
    // Descarta os mais antigos mantendo no máximo MAX_SNAPSHOTS.
    const trimTx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const trimStore = trimTx.objectStore(STORE_SNAPSHOTS);
    const all = await requestResult(trimStore.getAll());
    if (Array.isArray(all) && all.length > MAX_SNAPSHOTS) {
      const sorted = all.sort((a, b) => (a.id || 0) - (b.id || 0));
      for (const old of sorted.slice(0, all.length - MAX_SNAPSHOTS)) trimStore.delete(old.id);
    }
    await transactionDone(trimTx);
    return true;
  } catch {
    try {
      const raw = localStorage.getItem(LOCAL_SNAPSHOTS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      list.push(snapshot);
      localStorage.setItem(LOCAL_SNAPSHOTS_KEY, JSON.stringify(list.slice(-5)));
      return true;
    } catch {
      return false;
    }
  }
}

/** Lista apenas metadados dos snapshots (sem expor o estado na interface). */
export async function listSnapshots() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const all = await requestResult(tx.objectStore(STORE_SNAPSHOTS).getAll());
    return (all || []).map((s) => ({ id: s.id, reason: s.reason, savedAt: s.savedAt }));
  } catch {
    try {
      const raw = localStorage.getItem(LOCAL_SNAPSHOTS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return list.map((s, index) => ({ id: index + 1, reason: s.reason, savedAt: s.savedAt }));
    } catch {
      return [];
    }
  }
}

/** Remove o documento atual (usado apenas em testes/reinício com snapshot prévio). */
export async function deleteState() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_STATE, 'readwrite');
    tx.objectStore(STORE_STATE).delete('current');
    await transactionDone(tx);
  } catch {
    // ignora
  }
  try {
    localStorage.removeItem(LOCAL_STATE_KEY);
  } catch {
    // ignora
  }
}

/** Carrega os metadados locais da nuvem (nunca entram no documento nem no backup). */
export async function loadCloudRecord() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_CLOUD, 'readonly');
    const record = await requestResult(tx.objectStore(STORE_CLOUD).get('current'));
    if (record && record.value) return record.value;
  } catch {
    // tenta fallback
  }
  try {
    const raw = localStorage.getItem(LOCAL_CLOUD_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Salva metadados locais da nuvem; CryptoKey (não exportável) só sobrevive no IndexedDB. */
export async function saveCloudRecord(value) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_CLOUD, 'readwrite');
    tx.objectStore(STORE_CLOUD).put({ key: 'current', value, savedAt: new Date().toISOString() });
    await transactionDone(tx);
    return 'indexeddb';
  } catch {
    try {
      localStorage.setItem(LOCAL_CLOUD_KEY, JSON.stringify(value));
      return 'localstorage';
    } catch {
      throw new Error('Não foi possível salvar os dados da nuvem neste navegador.');
    }
  }
}

export async function deleteCloudRecord() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_CLOUD, 'readwrite');
    tx.objectStore(STORE_CLOUD).delete('current');
    await transactionDone(tx);
  } catch {
    // ignora
  }
  try {
    localStorage.removeItem(LOCAL_CLOUD_KEY);
  } catch {
    // ignora
  }
}
