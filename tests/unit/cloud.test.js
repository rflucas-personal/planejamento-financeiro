import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyState } from '../../app/js/core/model.js';
import { addIncome } from '../../app/js/core/planning.js';
import { makeCtx } from './helpers.js';
import {
  createVaultMetadata, validateVaultMetadata, vaultMetadataToJson,
  deriveCloudKey, encryptCloudSnapshot, decryptCloudSnapshot,
  validateCloudPassword, CLOUD_FORMAT, CLOUD_SNAPSHOT_FORMAT, CLOUD_KDF_ITERATIONS,
} from '../../app/js/core/cloud.js';

function sampleState(ctx) {
  let s = createEmptyState(ctx.now());
  s = addIncome(s, { month: '2027-01', label: 'Receita Sintética', amountCents: 123456 }, ctx);
  return s;
}

const sync = {
  revisionId: 'rev_1',
  parentRevisionId: null,
  ancestors: [],
  deviceId: 'device_teste',
  savedAt: '2027-01-01T12:00:00.000Z',
};

test('cofre: metadados públicos são validados sem conter segredo', () => {
  const vault = createVaultMetadata();
  assert.equal(vault.format, CLOUD_FORMAT);
  assert.equal(vault.kdf.iterations, CLOUD_KDF_ITERATIONS);
  assert.match(vault.vaultId, /^vault_/);
  assert.deepEqual(validateVaultMetadata(vaultMetadataToJson(vault)), vault);
  assert.throws(() => validateVaultMetadata({ format: 'outro', version: 1 }), /não é um cofre/);
  assert.throws(() => validateCloudPassword('curta'), /pelo menos 8/);
});

test('snapshot da nuvem: cifra, decifra e valida o estado', async () => {
  const ctx = makeCtx('2027-01-01T12:00:00.000Z');
  const state = sampleState(ctx);
  const vault = createVaultMetadata();
  const key = await deriveCloudKey('senha-forte-teste', vault);
  const text = await encryptCloudSnapshot({ state, sync }, key, vault);
  assert.ok(!text.includes('Receita Sintética'));
  assert.ok(!text.includes('rev_1'));
  const envelope = JSON.parse(text);
  assert.equal(envelope.format, CLOUD_FORMAT);
  assert.equal(envelope.vaultId, vault.vaultId);
  assert.ok(envelope.ciphertext.length > 40);
  const decrypted = await decryptCloudSnapshot(text, key, { expectedVaultId: vault.vaultId });
  assert.equal(decrypted.state.entries.length, 0);
  assert.deepEqual(decrypted.sync, sync);
  assert.equal(decrypted.state.plans['2027-01'].incomes[0].label, 'Receita Sintética');
});

test('snapshot da nuvem: senha errada, adulteração e outro cofre são recusados', async () => {
  const ctx = makeCtx('2027-01-01T12:00:00.000Z');
  const vault = createVaultMetadata();
  const key = await deriveCloudKey('senha-forte-teste', vault);
  const wrongKey = await deriveCloudKey('outra-senha-forte', vault);
  const text = await encryptCloudSnapshot({ state: sampleState(ctx), sync }, key, vault);
  await assert.rejects(() => decryptCloudSnapshot(text, wrongKey), /Senha do cofre incorreta/);

  const tampered = JSON.parse(text);
  const bytes = atob(tampered.ciphertext).split('');
  bytes[0] = bytes[0] === 'A' ? 'B' : 'A';
  tampered.ciphertext = btoa(bytes.join(''));
  await assert.rejects(() => decryptCloudSnapshot(JSON.stringify(tampered), key), /Senha do cofre incorreta/);

  await assert.rejects(
    () => decryptCloudSnapshot(text, key, { expectedVaultId: 'vault_outro' }),
    /outro cofre/,
  );
  await assert.rejects(
    () => decryptCloudSnapshot('{"format":"x"}', key),
    /não é um snapshot/,
  );
});

test('snapshot da nuvem: payload com versão errada e sync inválido são recusados', async () => {
  const ctx = makeCtx('2027-01-01T12:00:00.000Z');
  const vault = createVaultMetadata();
  const key = await deriveCloudKey('senha-forte-teste', vault);
  await assert.rejects(
    () => encryptCloudSnapshot({ state: sampleState(ctx), sync: { ...sync, savedAt: 'invalido' } }, key, vault),
    /Metadados de sincronização inválidos/,
  );
  const badState = sampleState(ctx);
  /** @type {any} */ (badState).entries = 'não é lista';
  await assert.rejects(
    () => encryptCloudSnapshot({ state: badState, sync }, key, vault),
    /Estado inválido/,
  );
});
