// Planejador puro da sincronização com a nuvem.
// Cada dispositivo escreve apenas o próprio cabeça; o histórico é imutável.
// Não há compare-and-swap no Drive v3, então conflitos são explícitos.

export const MAX_SYNC_ANCESTORS = 50;

/** Metadados de uma revisão; `parent` é o snapshot remoto do qual ela nasceu. */
export function buildSyncMeta({ deviceId, revisionId, parent = null, savedAt }) {
  if (typeof deviceId !== 'string' || !deviceId) throw new Error('deviceId ausente.');
  if (typeof revisionId !== 'string' || !revisionId) throw new Error('revisionId ausente.');
  if (typeof savedAt !== 'string' || Number.isNaN(Date.parse(savedAt))) {
    throw new Error('savedAt inválido.');
  }
  const parentMeta = parent && typeof parent === 'object' ? parent : null;
  const parentId = parentMeta ? (parentMeta.revisionId || null) : null;
  const ancestors = [];
  if (parentId) ancestors.push(parentId);
  if (parentMeta && Array.isArray(parentMeta.ancestors)) {
    for (const id of parentMeta.ancestors) {
      if (typeof id === 'string' && id && !ancestors.includes(id)) ancestors.push(id);
    }
  }
  return {
    deviceId,
    revisionId,
    parentRevisionId: parentId,
    ancestors: ancestors.slice(0, MAX_SYNC_ANCESTORS),
    savedAt,
  };
}

export function isValidSyncMeta(sync) {
  return Boolean(
    sync && typeof sync === 'object' &&
    typeof sync.revisionId === 'string' && sync.revisionId &&
    typeof sync.deviceId === 'string' && sync.deviceId &&
    typeof sync.savedAt === 'string' && !Number.isNaN(Date.parse(sync.savedAt)),
  );
}

function isAncestorRevision(candidate, descendantSync) {
  if (!candidate || !descendantSync) return false;
  const id = candidate.revisionId || candidate;
  return descendantSync.parentRevisionId === id ||
    (Array.isArray(descendantSync.ancestors) && descendantSync.ancestors.includes(id));
}

function uniqueHeads(remoteHeads) {
  const map = new Map();
  for (const head of Array.isArray(remoteHeads) ? remoteHeads : []) {
    if (!head || !isValidSyncMeta(head.sync)) continue;
    const id = head.sync.revisionId;
    const existing = map.get(id);
    if (!existing || Date.parse(head.sync.savedAt) > Date.parse(existing.sync.savedAt)) {
      map.set(id, head);
    }
  }
  return [...map.values()];
}

/** Cabeças que não são ancestrais de outra cabeça. */
export function findRemoteTips(remoteHeads) {
  const heads = uniqueHeads(remoteHeads);
  return heads.filter((head) => !heads.some((other) => (
    other.sync.revisionId !== head.sync.revisionId && isAncestorRevision(head.sync, other.sync)
  )));
}

function newestFirst(tips) {
  return [...tips].sort((a, b) => Date.parse(b.sync.savedAt) - Date.parse(a.sync.savedAt));
}

/**
 * Decide o que fazer dadas as cabeças remotas decifradas.
 * Retorna { type: 'noop' | 'push' | 'pull' | 'conflict', ... }.
 */
export function planCloudSync({ localDirty = false, lastSyncedRevisionId = null, remoteHeads = [] }) {
  const tips = newestFirst(findRemoteTips(remoteHeads));
  if (tips.length === 0) {
    return { type: 'push', parent: null, reason: 'cloud-empty' };
  }
  if (tips.length > 1) {
    return { type: 'conflict', kind: 'branches', remoteTips: tips, localDirty: Boolean(localDirty) };
  }
  const tip = tips[0];
  const last = lastSyncedRevisionId || null;

  if (!last) {
    return {
      type: 'conflict',
      kind: 'initial',
      remoteTips: [tip],
      localDirty: Boolean(localDirty),
    };
  }

  if (tip.sync.revisionId === last) {
    if (localDirty) return { type: 'push', parent: tip.sync, reason: 'local-changed' };
    return { type: 'noop', tip };
  }

  const descendant = isAncestorRevision({ revisionId: last }, tip.sync);
  if (descendant) {
    if (localDirty) {
      return { type: 'conflict', kind: 'diverge', remoteTips: [tip], localDirty: true };
    }
    return { type: 'pull', snapshot: tip };
  }

  return {
    type: 'conflict',
    kind: localDirty ? 'diverge' : 'unrelated',
    remoteTips: [tip],
    localDirty: Boolean(localDirty),
  };
}
