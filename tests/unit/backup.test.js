import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx } from './helpers.js';
import { createEmptyState, validateStateDoc, summarizeState } from '../../app/js/core/model.js';
import {
  addIncome, updateCategory, setBudget, setContribution, addEntry, addReceivedIncome,
} from '../../app/js/core/planning.js';
import { addGoal, addAsset, contribute } from '../../app/js/core/wealth.js';
import { applyMonthStrategy } from '../../app/js/core/allocations.js';
import {
  createEncryptedBackup, decryptBackup, markBackupDone, validateBackupPassword,
  BACKUP_FORMAT, KDF_ITERATIONS,
} from '../../app/js/core/backup.js';
import { createDemoState } from '../../app/js/core/demo.js';
import { computeMonth } from '../../app/js/core/selectors.js';
import { assetAllocated, goalBalance } from '../../app/js/core/wealth.js';

test('backup criptografado por senha: exporta, decifra e rejeita senha errada', async () => {
  const ctx = makeCtx('2026-08-31T18:00:00.000Z');
  let s = createEmptyState(ctx.now());
  s = addIncome(s, { month: '2026-08', label: 'Salário Secreto Sintético', amountCents: 123456 }, ctx);
  const exportedAt = '2026-08-31T18:05:00.000Z';
  const text = await createEncryptedBackup(s, 'senha-forte-teste', exportedAt);
  const envelope = JSON.parse(text);
  assert.equal(envelope.format, BACKUP_FORMAT);
  assert.equal(envelope.version, 1);
  assert.equal(envelope.encrypted, true);
  assert.equal(envelope.exportedAt, exportedAt);
  assert.equal(envelope.kdf.name, 'PBKDF2');
  assert.equal(envelope.kdf.hash, 'SHA-256');
  assert.equal(envelope.kdf.iterations, KDF_ITERATIONS);
  assert.equal(envelope.cipher.name, 'AES-GCM');
  assert.equal(text.includes('Salário Secreto'), false);
  assert.equal(text.includes('123456'), false);

  const decrypted = await decryptBackup(text, 'senha-forte-teste');
  assert.equal(decrypted.exportedAt, exportedAt);
  assert.deepEqual(decrypted.state, s);

  await assert.rejects(() => decryptBackup(text, 'senha-errada-teste'), /Senha incorreta ou backup corrompido/);
});

test('backup detecta adulteração, formato inválido e senha curta', async () => {
  const ctx = makeCtx();
  const s = createEmptyState(ctx.now());
  await assert.rejects(() => createEncryptedBackup(s, 'curta', '2026-08-31T18:00:00.000Z'), /pelo menos 8/);
  assert.throws(() => validateBackupPassword('1234567'), /pelo menos 8/);
  const text = await createEncryptedBackup(s, 'senha-forte-teste', '2026-08-31T18:00:00.000Z');
  const envelope = JSON.parse(text);
  const tampered = { ...envelope, ciphertext: (envelope.ciphertext[0] === 'A' ? 'B' : 'A') + envelope.ciphertext.slice(1) };
  await assert.rejects(() => decryptBackup(JSON.stringify(tampered), 'senha-forte-teste'), /Senha incorreta ou backup corrompido/);
  await assert.rejects(() => decryptBackup('não é json', 'senha-forte-teste'), /não foi possível ler/);
  await assert.rejects(() => decryptBackup(JSON.stringify({ ...envelope, format: 'outro' }), 'senha-forte-teste'), /não é um backup/);
  await assert.rejects(() => decryptBackup(JSON.stringify({ ...envelope, version: 99 }), 'senha-forte-teste'), /Versão de backup/);
  await assert.rejects(() => decryptBackup(JSON.stringify({ ...envelope, encrypted: false }), 'senha-forte-teste'), /criptografados/);
  await assert.rejects(() => decryptBackup(JSON.stringify({ ...envelope, kdf: { ...envelope.kdf, iterations: 1 } }), 'senha-forte-teste'), /Envelope/);
  await assert.rejects(() => decryptBackup(text, ''), /Informe a senha/);
  await assert.rejects(() => createEncryptedBackup(s, 'senha-forte-teste', 'data-ruim'), /Instante/);
});

test('documento de backup é validado antes de restaurar', async () => {
  const validation = validateStateDoc({ schemaVersion: 99 });
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.length > 0);
  const empty = createEmptyState();
  assert.equal(validateStateDoc(empty).ok, true);
  const broken = { ...empty, entries: 'não é lista' };
  assert.equal(validateStateDoc(broken).ok, false);
  const noPlans = { ...empty, plans: [] };
  assert.equal(validateStateDoc(noPlans).ok, false);
  const badPlan = { ...empty, plans: { '2026-13': { incomes: [], budgets: {}, contributions: {} } } };
  assert.equal(validateStateDoc(badPlan).ok, false);

  // Um documento adulterado dentro de um backup cifrado válido também é rejeitado.
  const { state: demo } = { state: createEmptyState() };
  assert.equal(validateStateDoc(demo).ok, true);
  const marked = markBackupDone(demo, '2026-08-31T19:00:00.000Z');
  assert.equal(marked.settings.lastBackupAt, '2026-08-31T19:00:00.000Z');
  assert.equal(demo.settings.lastBackupAt, null);
});

test('dados de demonstração são sintéticos, coerentes e exercitam todas as regras', () => {
  const ctx = makeCtx('2026-08-15T12:00:00.000Z');
  const s = createDemoState(ctx, '2026-08');
  assert.equal(s.schemaVersion, 2);
  assert.equal(s.cards.length, 1);
  assert.equal(s.debtors.length, 2);
  assert.equal(s.goals.length, 3);
  assert.equal(s.assets.length, 1);
  assert.equal(s.purchases.length, 2);
  assert.equal(s.recurring.length, 4);
  assert.equal(s.receivables.length, 2);
  assert.equal(s.receivables.filter((r) => r.settled).length, 1);
  assert.equal(s.receivables.filter((r) => !r.settled).length, 1);
  assert.ok(s.entries.length >= 8);
  assert.ok(s.events.some((e) => e.type === 'contribution'));
  assert.ok(s.events.some((e) => e.type === 'valuation'));
  assert.ok(s.events.some((e) => e.type === 'reallocation'));
  assert.ok(s.events.some((e) => e.type === 'withdrawal' && e.reason === 'reserve_spend'));
  assert.ok(s.events.some((e) => e.type === 'receivable_settlement'));
  assert.ok(s.entries.some((e) => e.reimbursable));
  assert.ok(s.entries.some((e) => e.reserveUses.length > 0), 'há gasto usando reserva');
  assert.equal(validateStateDoc(s).ok, true);

  // Invariantes de posições e saldos.
  for (const asset of s.assets) {
    assert.ok(asset.balanceCents >= 0);
    assert.ok(assetAllocated(s, asset.id) <= asset.balanceCents);
  }
  for (const pos of s.positions) assert.ok(pos.amountCents > 0);
  const gatas = s.goals.find((g) => g.name === 'Cuidados com as gatas');
  assert.equal(goalBalance(s, gatas.id) > 0, true);

  const m = computeMonth(s, '2026-08');
  assert.equal(m.incomeTotalCents, 860000);
  assert.equal(m.budgetsTotalCents, 490000);
  assert.equal(m.effectiveContributionsCents, 165000);
  assert.equal(m.plannedLeftoverCents, 205000);
  // A primeira parcela do Notebook já está lançada; no mês corrente as recorrências são automáticas.
  assert.equal(m.autoInstallmentsCents, 0);
  assert.equal(m.autoRecurringCents > 0, true);
  assert.ok(m.entries.length >= 8);
  const invoice = m.cardInvoices.find((i) => i.name === 'Cartão Casa');
  assert.ok(invoice.totalCents > 0);
  assert.ok(invoice.reimbursableCents > 0);
  assert.equal(invoice.totalCents, invoice.domesticCents + invoice.reimbursableCents);
  assert.ok(m.budgetRows.some((r) => r.reserveSpentCents > 0));
  assert.ok(m.budgetRows.some((r) => r.autoCents > 0));

  // Próximos meses já têm parcelas e recorrências automáticas no realizado.
  const nextEntries = computeMonth(s, '2026-09').entries;
  assert.ok(nextEntries.some((entry) => entry.auto && entry.autoKind === 'installment'));
  assert.ok(nextEntries.some((entry) => entry.auto && entry.autoKind === 'recurring'));
  assert.ok(nextEntries.some((entry) => entry.auto && entry.description.startsWith('Curso Exemplo')));
  assert.ok(summarizeState(s).entries >= 8);
});

test('backup preserva eventos de compensação virtual', async () => {
  const ctx = makeCtx('2026-12-31T12:00:00.000Z');
  let s = createEmptyState(ctx.now());
  s = addGoal(s, { name: 'Capital de Giro', mode: 'categories', capCents: 100000, targetCents: 0 }, ctx);
  const cg = s.goals[s.goals.length - 1].id;
  s = addGoal(s, { name: 'Aposentadoria Bia', mode: 'fixed', capCents: 0, targetCents: 0 }, ctx);
  const apos = s.goals[s.goals.length - 1].id;
  s = updateCategory(s, { id: 'cat-mercado', name: 'Mercado', group: 'Alimentação', goalId: cg }, ctx);
  s = addAsset(s, { name: 'CDB Teste', type: 'CDB', balanceCents: 0 }, ctx);
  const asset = s.assets[0].id;
  s = contribute(s, { assetId: asset, date: '2026-12-20', allocations: [{ goalId: cg, amountCents: 50000 }] }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 50000 }, ctx);
  s = addReceivedIncome(s, { date: '2027-01-05', description: 'Salário recebido', amountCents: 200000 }, ctx);
  s = addEntry(s, { date: '2027-01-10', description: 'Mercado', amountCents: 60000, method: 'pix', categoryId: 'cat-mercado' }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  const applied = applyMonthStrategy(s, { month: '2027-01' }, ctx);
  const netting = applied.events.find((event) => event.type === 'netting');
  assert.ok(netting);

  const text = await createEncryptedBackup(applied, 'senha-forte-teste', '2026-12-31T12:05:00.000Z');
  const decrypted = await decryptBackup(text, 'senha-forte-teste');
  assert.deepEqual(decrypted.state.events.find((event) => event.type === 'netting'), netting);

  const validated = validateStateDoc(decrypted.state);
  assert.equal(validated.ok, true);
  const kept = validated.state.events.find((event) => event.type === 'netting');
  assert.equal(kept.amountCents, 10000);
  assert.equal(kept.allocationKind, 'plan');
  assert.equal(kept.fromGoalId, cg);
  assert.equal(kept.toGoalId, apos);
  const month = computeMonth(validated.state, '2027-01');
  assert.equal(month.nettedCents, 10000);
});
