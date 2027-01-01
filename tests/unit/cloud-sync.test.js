import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSyncMeta, planCloudSync, findRemoteTips, MAX_SYNC_ANCESTORS,
} from '../../app/js/core/sync.js';

function head(revisionId, parent = null, deviceId = 'd1', savedAt = '2027-01-01T12:00:00.000Z') {
  return {
    fileId: `file_${revisionId}`,
    sync: buildSyncMeta({ deviceId, revisionId, parent, savedAt }),
    state: { mockState: revisionId },
  };
}

test('sync: nuvem vazia envia; remoto inalterado e local limpo não faz nada', () => {
  assert.deepEqual(planCloudSync({ remoteHeads: [] }), { type: 'push', parent: null, reason: 'cloud-empty' });
  const r1 = head('r1');
  assert.equal(planCloudSync({ lastSyncedRevisionId: 'r1', localDirty: false, remoteHeads: [r1] }).type, 'noop');
  const push = planCloudSync({ lastSyncedRevisionId: 'r1', localDirty: true, remoteHeads: [r1] });
  assert.equal(push.type, 'push');
  assert.equal(push.parent.revisionId, 'r1');
});

test('sync: remoto descendente e local limpo baixa; local sujo gera conflito', () => {
  const r1 = head('r1');
  const r2 = head('r2', r1.sync, 'd2', '2027-01-02T12:00:00.000Z');
  const pull = planCloudSync({ lastSyncedRevisionId: 'r1', localDirty: false, remoteHeads: [r1, r2] });
  assert.equal(pull.type, 'pull');
  assert.equal(pull.snapshot.sync.revisionId, 'r2');
  const conflict = planCloudSync({ lastSyncedRevisionId: 'r1', localDirty: true, remoteHeads: [r1, r2] });
  assert.equal(conflict.type, 'conflict');
  assert.equal(conflict.kind, 'diverge');
});

test('sync: primeira conexão com dados remotos exige escolha explícita', () => {
  const r1 = head('r1');
  const plan = planCloudSync({ lastSyncedRevisionId: null, localDirty: false, remoteHeads: [r1] });
  assert.equal(plan.type, 'conflict');
  assert.equal(plan.kind, 'initial');
  assert.equal(plan.remoteTips[0].sync.revisionId, 'r1');
});

test('sync: ramos divergentes viram conflito e cabeças ancestrais são ignoradas', () => {
  const r1 = head('r1', null, 'd1', '2027-01-01T12:00:00.000Z');
  const a = head('a', r1.sync, 'd1', '2027-01-02T12:00:00.000Z');
  const b = head('b', r1.sync, 'd2', '2027-01-03T12:00:00.000Z');
  const tips = findRemoteTips([r1, a, b]);
  assert.deepEqual(tips.map((t) => t.sync.revisionId).sort(), ['a', 'b']);
  const conflict = planCloudSync({ lastSyncedRevisionId: 'r1', localDirty: false, remoteHeads: [r1, a, b] });
  assert.equal(conflict.type, 'conflict');
  assert.equal(conflict.kind, 'branches');
  assert.equal(conflict.remoteTips.length, 2);
  const unrelated = planCloudSync({ lastSyncedRevisionId: 'x', localDirty: false, remoteHeads: [a] });
  assert.equal(unrelated.type, 'conflict');
  assert.equal(unrelated.kind, 'unrelated');
});

test('sync: metadados de ancestralidade limitam a lista e ignoram duplicatas', () => {
  let meta = buildSyncMeta({ deviceId: 'd1', revisionId: 'r0', savedAt: '2027-01-01T00:00:00.000Z' });
  for (let i = 1; i <= MAX_SYNC_ANCESTORS + 5; i++) {
    meta = buildSyncMeta({
      deviceId: 'd1', revisionId: `r${i}`, parent: meta, savedAt: '2027-01-01T01:00:00.000Z',
    });
  }
  assert.equal(meta.ancestors.length, MAX_SYNC_ANCESTORS);
  assert.equal(meta.parentRevisionId, `r${MAX_SYNC_ANCESTORS + 4}`);
  assert.ok(meta.ancestors.includes(`r${MAX_SYNC_ANCESTORS + 4}`));
  assert.ok(!meta.ancestors.includes('r0'));
  const dup = { ...head('r1'), fileId: 'file_r1_dup' };
  const tips = findRemoteTips([head('r1'), dup]);
  assert.equal(tips.length, 1);
});
