// Orquestra a nuvem: OAuth, cofre, Drive, push/pull e conflitos.
// O documento financeiro continua no IndexedDB; a nuvem é uma réplica cifrada.
import { CLOUD_CONFIG, cloudRedirectUri } from './config.js';
import {
  startCloudLogin, completeCloudLogin, refreshCloudAccessToken, CloudAuthError,
} from './oauth.js';
import { GoogleDriveClient, DriveError } from './drive.js';
import {
  createVaultMetadata, validateVaultMetadata, vaultMetadataToJson,
  deriveCloudKey, encryptCloudSnapshot, decryptCloudSnapshot,
  validateCloudPassword, CLOUD_VAULT_FILE, CLOUD_HISTORY_FOLDER,
} from '../core/cloud.js';
import { buildSyncMeta, planCloudSync } from '../core/sync.js';
import { summarizeState } from '../core/model.js';

const HISTORY_MIN_INTERVAL_MS = 30 * 60 * 1000;
const UPLOAD_DEBOUNCE_MS = 3000;

function isoStamp(value) {
  return String(value).replace(/[^0-9A-Za-z]+/g, '-').replace(/^-|-$/g, '');
}

function emptyRecord(deviceId) {
  return {
    enabled: false,
    refreshToken: null,
    vault: null,
    key: null,
    folderId: null,
    historyFolderId: null,
    deviceId,
    lastSyncedRevisionId: null,
    dirty: false,
    lastSyncAt: null,
    lastHistoryAt: null,
  };
}

function normalizeRecord(raw, newId) {
  const base = emptyRecord(newId('device'));
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    deviceId: typeof raw.deviceId === 'string' && raw.deviceId ? raw.deviceId : base.deviceId,
    enabled: Boolean(raw.enabled),
    refreshToken: typeof raw.refreshToken === 'string' && raw.refreshToken ? raw.refreshToken : null,
    vault: raw.vault && typeof raw.vault === 'object' ? raw.vault : null,
    key: raw.key && typeof raw.key === 'object' ? raw.key : null,
    folderId: typeof raw.folderId === 'string' ? raw.folderId : null,
    historyFolderId: typeof raw.historyFolderId === 'string' ? raw.historyFolderId : null,
    lastSyncedRevisionId: typeof raw.lastSyncedRevisionId === 'string' ? raw.lastSyncedRevisionId : null,
    dirty: Boolean(raw.dirty),
    lastSyncAt: typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : null,
    lastHistoryAt: typeof raw.lastHistoryAt === 'string' ? raw.lastHistoryAt : null,
  };
}

function stateHasUserData(state) {
  const summary = summarizeState(state);
  return summary.entries + summary.purchases + summary.recurring + summary.receivables +
    summary.goals + summary.assets + summary.cards > 0;
}

export class CloudSyncManager {
  constructor({
    storage, getState, applyRemoteState, saveLocalSnapshot, onChange,
    toast, isEditing, newId, now, config = CLOUD_CONFIG,
    fetchImpl = (url, init) => fetch(url, init),
    locationLike = globalThis.location,
    session = globalThis.sessionStorage,
    intervalMs = 60000,
  }) {
    this.storage = storage;
    this.getState = getState;
    this.applyRemoteState = applyRemoteState;
    this.saveLocalSnapshot = saveLocalSnapshot;
    this.onChange = onChange || (() => {});
    this.toast = toast || (() => {});
    this.isEditing = isEditing || (() => false);
    this.newId = newId;
    this.now = now;
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.locationLike = locationLike;
    this.sessionStorage = session;
    this.intervalMs = intervalMs;
    this.record = null;
    this.session = { accessToken: null, expiresAt: 0 };
    this.client = new GoogleDriveClient({
      tokenProvider: (force) => this.getAccessToken(force),
      fetchImpl,
    });
    this.busy = false;
    this.phase = 'disabled';
    this.message = '';
    this.conflict = null;
    this.timer = null;
    this.interval = null;
  }

  async persist() {
    await this.storage.saveCloudRecord(this.record);
  }

  emit() {
    try {
      this.onChange();
    } catch {
      // renderização não pode quebrar a sincronização
    }
  }

  setPhase(phase, message = '') {
    this.phase = phase;
    this.message = message;
    this.emit();
  }

  getViewState() {
    const record = this.record || emptyRecord('device_pendente');
    return {
      enabled: record.enabled,
      phase: this.phase,
      message: this.message,
      busy: this.busy,
      dirty: record.dirty,
      lastSyncAt: record.lastSyncAt,
      hasVault: Boolean(record.vault),
      hasKey: Boolean(record.key),
      needsVaultMode: record.enabled && !record.vault && this.phase !== 'needsReconnect' ? 'create' : '',
      canSync: Boolean(record.enabled && record.vault && record.key),
      needsReconnect: this.phase === 'needsReconnect',
      conflict: this.conflict ? {
        kind: this.conflict.kind,
        localDirty: this.conflict.localDirty,
        remoteCount: this.conflict.remoteTips.length,
        savedAt: this.conflict.remoteTips[0]?.sync?.savedAt || null,
      } : null,
    };
  }

  clearTimers() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  startInterval() {
    if (!this.intervalMs || this.interval) return;
    this.interval = setInterval(() => {
      this.maybeAutoSync();
    }, this.intervalMs);
  }

  async init() {
    const raw = await this.storage.loadCloudRecord();
    this.record = normalizeRecord(raw, this.newId);
    if (!this.record.enabled) {
      this.phase = 'disabled';
      this.message = '';
      return;
    }
    if (!this.record.refreshToken) {
      this.phase = 'needsReconnect';
      this.message = 'Conecte novamente ao Google Drive para retomar a sincronização.';
      this.emit();
      return;
    }
    this.phase = 'inspecting';
    this.message = 'Verificando o Google Drive…';
    this.emit();
    try {
      await this.getAccessToken();
      await this.prepareWorkspace();
      if (!this.record.vault) {
        this.phase = 'needsVault';
        this.message = 'Defina a senha do cofre na nuvem para começar.';
      } else if (!this.record.key) {
        this.phase = 'locked';
        this.message = 'Digite a senha do cofre para desbloquear a nuvem neste dispositivo.';
      } else {
        this.phase = 'idle';
        this.message = '';
        this.startInterval();
        this.scheduleSync(0);
      }
    } catch (error) {
      this.handleError(error, { silent: true });
    }
    this.emit();
  }

  async getAccessToken(force = false) {
    const nowMs = Date.now();
    if (!force && this.session.accessToken && nowMs < this.session.expiresAt) {
      return this.session.accessToken;
    }
    if (!this.record || !this.record.refreshToken) {
      throw new CloudAuthError('Conecte ao Google Drive para continuar.', 'needs_auth');
    }
    try {
      const refreshed = await refreshCloudAccessToken({
        refreshToken: this.record.refreshToken,
        config: this.config,
        fetchImpl: this.fetchImpl,
      });
      this.session = {
        accessToken: refreshed.accessToken,
        expiresAt: Date.now() + Math.max(60, refreshed.expiresIn - 60) * 1000,
      };
      return this.session.accessToken;
    } catch (error) {
      if (error instanceof CloudAuthError && error.code === 'invalid_grant') {
        this.session = { accessToken: null, expiresAt: 0 };
        this.record.refreshToken = null;
        await this.persist().catch(() => {});
        throw new CloudAuthError('A autorização do Google expirou. Reconecte ao Google Drive.', 'invalid_grant');
      }
      throw error;
    }
  }

  async beginLogin() {
    const { url } = await startCloudLogin({
      config: this.config,
      locationLike: this.locationLike,
      session: this.sessionStorage,
    });
    this.locationLike.assign(url);
  }

  async handleOAuthCallback() {
    const tokens = await completeCloudLogin({
      search: this.locationLike.search || '',
      session: this.sessionStorage,
      config: this.config,
      fetchImpl: this.fetchImpl,
    });
    if (!this.record) this.record = normalizeRecord(await this.storage.loadCloudRecord(), this.newId);
    this.record.enabled = true;
    this.record.refreshToken = tokens.refreshToken;
    this.record.dirty = this.record.dirty || false;
    this.session = {
      accessToken: tokens.accessToken,
      expiresAt: Date.now() + Math.max(60, tokens.expiresIn - 60) * 1000,
    };
    await this.persist();
    try {
      await this.prepareWorkspace();
      if (!this.record.vault) {
        this.phase = 'needsVault';
        this.message = 'Crie a senha do cofre para enviar seus dados ao Google Drive.';
      } else if (!this.record.key) {
        this.phase = 'locked';
        this.message = 'Digite a senha do cofre para baixar ou enviar dados.';
      } else {
        this.phase = 'idle';
        this.message = '';
        this.startInterval();
        this.scheduleSync(0);
      }
    } catch (error) {
      this.handleError(error, { silent: true });
    }
    this.emit();
  }

  async prepareWorkspace() {
    const client = this.client;
    const folder = await client.ensureFolder(this.config.folderName, null, 'workspace');
    const history = await client.ensureFolder(CLOUD_HISTORY_FOLDER, folder.id, 'history');
    const folderChanged = this.record.folderId !== folder.id;
    this.record.folderId = folder.id;
    this.record.historyFolderId = history.id;
    const children = await client.listChildren(folder.id);
    const vaultFile = children.find((file) => file.name === CLOUD_VAULT_FILE);
    if (vaultFile) {
      const text = await client.getText(vaultFile.id);
      const remoteVault = validateVaultMetadata(text);
      if (this.record.vault && this.record.vault.vaultId !== remoteVault.vaultId) {
        this.record.key = null;
        this.record.lastSyncedRevisionId = null;
      }
      this.record.vault = remoteVault;
    } else if (this.record.vault) {
      // A pasta foi apagada/recriada: restaura o marcador público do cofre.
      await client.createTextFile({
        name: CLOUD_VAULT_FILE,
        parentId: folder.id,
        text: vaultMetadataToJson(this.record.vault),
        appProperties: { kind: 'vault' },
      });
    } else if (folderChanged) {
      this.record.key = null;
    }
    await this.persist();
    return { folder, history, folderChanged };
  }

  async createVault(password) {
    if (!this.record || !this.record.enabled) throw new Error('Conecte ao Google Drive primeiro.');
    validateCloudPassword(password);
    if (this.record.vault) throw new Error('Já existe um cofre na nuvem. Digite a senha para abri-lo.');
    if (!this.record.folderId) await this.prepareWorkspace();
    if (this.record.vault) throw new Error('Já existe um cofre na nuvem. Digite a senha para abri-lo.');
    const vault = createVaultMetadata();
    const key = await deriveCloudKey(password, vault);
    await this.client.createTextFile({
      name: CLOUD_VAULT_FILE,
      parentId: this.record.folderId,
      text: vaultMetadataToJson(vault),
      appProperties: { kind: 'vault' },
    });
    this.record.vault = vault;
    this.record.key = key;
    await this.persist();
    this.phase = 'idle';
    this.startInterval();
    await this.syncNow({ auto: false });
    return { ok: true };
  }

  async unlockVault(password) {
    if (!this.record || !this.record.vault) throw new Error('Não há cofre na nuvem para abrir.');
    if (!this.record.folderId) await this.prepareWorkspace();
    const key = await deriveCloudKey(password, this.record.vault);
    const children = await this.client.listChildren(this.record.folderId);
    const heads = children.filter((file) => /^estado-.*\.pfc$/.test(file.name));
    if (heads.length) {
      const text = await this.client.getText(heads[0].id);
      try {
        await decryptCloudSnapshot(text, key, { expectedVaultId: this.record.vault.vaultId });
      } catch {
        throw new Error('Senha do cofre incorreta.');
      }
    }
    this.record.key = key;
    await this.persist();
    this.phase = 'idle';
    this.startInterval();
    await this.syncNow({ auto: false });
    return { ok: true };
  }

  headFileName() {
    return `estado-${this.record.deviceId}.pfc`;
  }

  async pushHistorySnapshot(state, sync, force = false) {
    if (!this.record.historyFolderId) return null;
    const nowMs = Date.parse(sync.savedAt);
    const lastMs = this.record.lastHistoryAt ? Date.parse(this.record.lastHistoryAt) : 0;
    if (!force && lastMs && nowMs - lastMs < HISTORY_MIN_INTERVAL_MS) return null;
    const text = await encryptCloudSnapshot({ state, sync }, this.record.key, this.record.vault);
    const name = `snapshot-${isoStamp(sync.savedAt)}-${sync.revisionId}.pfc`;
    await this.client.createTextFile({
      name,
      parentId: this.record.historyFolderId,
      text,
      appProperties: { kind: 'history', revision: sync.revisionId },
    });
    this.record.lastHistoryAt = sync.savedAt;
    return { name };
  }

  async findOwnHeadFile() {
    const children = await this.client.listChildren(this.record.folderId);
    return children.find((file) => file.name === this.headFileName()) || null;
  }

  async pushSnapshot({ parent, ownHeadFile, state, forceHistory = false }) {
    const sync = buildSyncMeta({
      deviceId: this.record.deviceId,
      revisionId: this.newId('rev'),
      parent,
      savedAt: this.now(),
    });
    const text = await encryptCloudSnapshot({ state, sync }, this.record.key, this.record.vault);
    const nowMs = Date.parse(sync.savedAt);
    const lastMs = this.record.lastHistoryAt ? Date.parse(this.record.lastHistoryAt) : 0;
    const writeHistory = forceHistory || !lastMs || nowMs - lastMs >= HISTORY_MIN_INTERVAL_MS;
    if (writeHistory && this.record.historyFolderId) {
      const name = `snapshot-${isoStamp(sync.savedAt)}-${sync.revisionId}.pfc`;
      await this.client.createTextFile({
        name,
        parentId: this.record.historyFolderId,
        text,
        appProperties: { kind: 'history', revision: sync.revisionId },
      });
      this.record.lastHistoryAt = sync.savedAt;
    }
    if (ownHeadFile) {
      await this.client.updateTextFile(ownHeadFile.id, text);
    } else {
      await this.client.createTextFile({
        name: this.headFileName(),
        parentId: this.record.folderId,
        text,
        appProperties: { kind: 'head', device: this.record.deviceId },
      });
    }
    return sync;
  }

  async withSyncLock(fn) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
    if (!locks || typeof locks.request !== 'function') return fn();
    let ran = false;
    let result;
    await locks.request('planejamento-financeiro-cloud-sync', { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      ran = true;
      result = await fn();
    });
    if (!ran) return { ok: true, skipped: 'locked' };
    return result;
  }

  async syncNow({ auto = false } = {}) {
    if (this.busy) return { ok: false, skipped: 'busy' };
    if (!this.record || !this.record.enabled) return { ok: false, skipped: 'disabled' };
    if (!this.record.refreshToken) {
      this.setPhase('needsReconnect', 'Reconecte ao Google Drive para retomar a sincronização.');
      return { ok: false, skipped: 'needs_reconnect' };
    }
    if (!this.record.vault) {
      this.setPhase('needsVault', 'Defina a senha do cofre na nuvem para começar.');
      return { ok: false, skipped: 'needs_vault' };
    }
    if (!this.record.key) {
      this.setPhase('locked', 'Digite a senha do cofre para desbloquear a nuvem neste dispositivo.');
      return { ok: false, skipped: 'locked' };
    }
    if (this.conflict) {
      this.phase = 'conflict';
      this.emit();
      return { ok: false, skipped: 'conflict' };
    }
    this.busy = true;
    this.phase = 'syncing';
    this.message = auto ? 'Salvando na nuvem…' : 'Sincronizando com o Google Drive…';
    this.emit();
    try {
      const result = await this.withSyncLock(async () => {
        await this.getAccessToken();
        await this.prepareWorkspace();
        if (!this.record.vault) throw new Error('Cofre da nuvem não encontrado.');
        const children = await this.client.listChildren(this.record.folderId);
        const ownHeadFile = children.find((file) => file.name === this.headFileName()) || null;
        const headFiles = children.filter((file) => /^estado-.*\.pfc$/.test(file.name));
        const remoteHeads = [];
        for (const file of headFiles) {
          const text = await this.client.getText(file.id);
          const snapshot = await decryptCloudSnapshot(text, this.record.key, {
            expectedVaultId: this.record.vault.vaultId,
          });
          remoteHeads.push({
            fileId: file.id,
            name: file.name,
            sync: snapshot.sync,
            state: snapshot.state,
          });
        }
        const plan = planCloudSync({
          localDirty: this.record.dirty,
          lastSyncedRevisionId: this.record.lastSyncedRevisionId,
          remoteHeads,
        });
        if (plan.type === 'noop') {
          this.record.lastSyncAt = this.now();
          await this.persist();
          this.phase = 'synced';
          this.message = 'Tudo sincronizado.';
          return { ok: true, outcome: 'noop' };
        }
        if (plan.type === 'pull') {
          if (this.isEditing && this.isEditing()) {
            this.phase = 'pending';
            this.message = 'Há uma versão mais nova no Drive. Feche o formulário para baixá-la.';
            return { ok: true, outcome: 'deferred', deferred: true };
          }
          await this.saveLocalSnapshot(this.getState(), 'before-cloud-pull');
          this.applyRemoteState(plan.snapshot.state, 'Dados atualizados do Google Drive.');
          this.record.lastSyncedRevisionId = plan.snapshot.sync.revisionId;
          this.record.dirty = false;
          this.record.lastSyncAt = this.now();
          await this.persist();
          this.phase = 'synced';
          this.message = 'Dados baixados do Google Drive.';
          return { ok: true, outcome: 'pull' };
        }
        if (plan.type === 'push') {
          const sync = await this.pushSnapshot({
            parent: plan.parent,
            ownHeadFile,
            state: this.getState(),
          });
          this.record.lastSyncedRevisionId = sync.revisionId;
          this.record.dirty = false;
          this.record.lastSyncAt = sync.savedAt;
          await this.persist();
          this.phase = 'synced';
          this.message = 'Salvo no Google Drive.';
          return { ok: true, outcome: 'push' };
        }
        this.conflict = {
          kind: plan.kind,
          localDirty: plan.localDirty,
          remoteTips: plan.remoteTips,
        };
        this.phase = 'conflict';
        this.message = 'Há versões diferentes neste dispositivo e no Google Drive.';
        return { ok: true, outcome: 'conflict' };
      });
      return result || { ok: false, skipped: 'locked' };
    } catch (error) {
      this.handleError(error, { silent: auto });
      return { ok: false, error };
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  async resolveConflict(direction) {
    if (!this.conflict) throw new Error('Não há conflito para resolver.');
    if (this.busy) throw new Error('Aguarde a sincronização atual terminar.');
    const tip = this.conflict.remoteTips[0];
    if (!tip) throw new Error('Versão remota indisponível.');
    if (direction !== 'remote' && direction !== 'local') throw new Error('Escolha inválida.');
    this.busy = true;
    this.phase = 'syncing';
    this.message = 'Resolvendo conflito…';
    this.emit();
    try {
      await this.getAccessToken();
      await this.prepareWorkspace();
      if (direction === 'remote') {
        await this.saveLocalSnapshot(this.getState(), 'before-cloud-conflict-remote');
        const localSync = buildSyncMeta({
          deviceId: this.record.deviceId,
          revisionId: this.newId('rev'),
          parent: null,
          savedAt: this.now(),
        });
        await this.pushHistorySnapshot(this.getState(), localSync, true);
        const ownHeadFile = await this.findOwnHeadFile();
        if (ownHeadFile) {
          const remoteText = await encryptCloudSnapshot(
            { state: tip.state, sync: tip.sync },
            this.record.key,
            this.record.vault,
          );
          await this.client.updateTextFile(ownHeadFile.id, remoteText);
        }
        this.applyRemoteState(tip.state, 'Versão do Google Drive restaurada.');
        this.record.lastSyncedRevisionId = tip.sync.revisionId;
        this.record.dirty = false;
      } else {
        await this.saveLocalSnapshot(this.getState(), 'before-cloud-conflict-local');
        await this.pushHistorySnapshot(tip.state, tip.sync, true);
        const ownHeadFile = await this.findOwnHeadFile();
        const sync = await this.pushSnapshot({
          parent: tip.sync,
          ownHeadFile,
          state: this.getState(),
          forceHistory: true,
        });
        this.record.lastSyncedRevisionId = sync.revisionId;
        this.record.dirty = false;
      }
      this.record.lastSyncAt = this.now();
      this.conflict = null;
      await this.persist();
      this.phase = 'synced';
      this.message = direction === 'remote'
        ? 'Versão do Google Drive aplicada.'
        : 'Sua versão foi mantida e enviada ao Google Drive.';
      return { ok: true };
    } catch (error) {
      this.handleError(error, { silent: false });
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  markDirty() {
    if (!this.record || !this.record.enabled) return;
    this.record.dirty = true;
    this.persist().catch(() => {});
    this.emit();
    if (this.phase === 'conflict' || this.phase === 'needsReconnect' || this.phase === 'locked' || this.phase === 'needsVault') {
      return;
    }
    this.scheduleSync(UPLOAD_DEBOUNCE_MS);
  }

  scheduleSync(delay = UPLOAD_DEBOUNCE_MS) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.busy) this.syncNow({ auto: true }).catch(() => {});
    }, delay);
  }

  maybeAutoSync() {
    if (!this.record || !this.record.enabled) return;
    if (this.busy || this.conflict) return;
    if (!this.record.refreshToken || !this.record.vault || !this.record.key) return;
    this.syncNow({ auto: true }).catch(() => {});
  }

  async listHistory() {
    await this.getAccessToken();
    await this.prepareWorkspace();
    if (!this.record.historyFolderId) return [];
    const files = await this.client.listChildren(this.record.historyFolderId);
    return files
      .filter((file) => /\.pfc$/.test(file.name))
      .sort((a, b) => Date.parse(b.createdTime || b.modifiedTime || 0) - Date.parse(a.createdTime || a.modifiedTime || 0))
      .map((file) => ({
        id: file.id,
        name: file.name,
        createdTime: file.createdTime || file.modifiedTime || null,
        size: file.size || null,
      }));
  }

  async restoreHistory(fileId) {
    if (!fileId) throw new Error('Escolha um snapshot do histórico.');
    if (this.busy) throw new Error('Aguarde a sincronização atual terminar.');
    if (this.conflict) throw new Error('Resolva o conflito atual antes de restaurar outro snapshot.');
    this.busy = true;
    this.phase = 'syncing';
    this.message = 'Baixando snapshot do histórico…';
    this.emit();
    try {
      await this.getAccessToken();
      await this.prepareWorkspace();
      if (!this.record.key || !this.record.vault) throw new Error('Abra o cofre antes de restaurar.');
      const text = await this.client.getText(fileId);
      const snapshot = await decryptCloudSnapshot(text, this.record.key, {
        expectedVaultId: this.record.vault.vaultId,
      });
      await this.saveLocalSnapshot(this.getState(), 'before-cloud-history-restore');
      this.applyRemoteState(snapshot.state, 'Versão do histórico restaurada.');
      this.record.dirty = true;
      await this.persist();
      this.busy = false;
      const result = await this.syncNow({ auto: false });
      return result;
    } catch (error) {
      this.handleError(error, { silent: false });
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  async deleteRemoteData() {
    if (!this.record || !this.record.enabled) return { ok: true };
    if (this.busy) throw new Error('Aguarde a sincronização atual terminar.');
    this.busy = true;
    try {
      await this.getAccessToken();
      await this.prepareWorkspace();
      if (this.record.historyFolderId) {
        const historyFiles = await this.client.listChildren(this.record.historyFolderId);
        for (const file of historyFiles) await this.client.deleteFile(file.id);
        await this.client.deleteFile(this.record.historyFolderId);
      }
      if (this.record.folderId) {
        const files = await this.client.listChildren(this.record.folderId);
        for (const file of files) await this.client.deleteFile(file.id);
        await this.client.deleteFile(this.record.folderId);
      }
      await this.resetLocalConnection();
      return { ok: true };
    } catch (error) {
      this.handleError(error, { silent: false });
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  async resetLocalConnection() {
    this.clearTimers();
    const deviceId = this.record.deviceId;
    this.record = emptyRecord(deviceId);
    this.session = { accessToken: null, expiresAt: 0 };
    this.conflict = null;
    this.phase = 'disabled';
    this.message = '';
    await this.storage.saveCloudRecord(this.record);
  }

  async disconnect() {
    await this.resetLocalConnection();
    this.emit();
  }

  handleError(error, { silent = false } = {}) {
    if (error instanceof CloudAuthError) {
      if (error.code === 'invalid_grant' || error.code === 'needs_auth') {
        this.phase = 'needsReconnect';
        this.message = error.message || 'Reconecte ao Google Drive.';
      } else if (error.code === 'network') {
        this.phase = 'offline';
        this.message = error.message;
      } else {
        this.phase = 'error';
        this.message = error.message;
      }
    } else if (error instanceof DriveError) {
      if (error.status === 401) {
        this.session = { accessToken: null, expiresAt: 0 };
        this.phase = 'needsReconnect';
        this.message = 'Reconecte ao Google Drive para continuar.';
      } else if (error.status === 0) {
        this.phase = 'offline';
        this.message = error.message;
      } else {
        this.phase = 'error';
        this.message = error.message;
      }
    } else {
      this.phase = 'error';
      this.message = error instanceof Error ? error.message : 'Não foi possível sincronizar com o Google Drive.';
    }
    if (!silent && this.phase === 'error') {
      this.toast(this.message, 'error');
    }
    this.emit();
  }
}

export { CloudAuthError, stateHasUserData, cloudRedirectUri };
