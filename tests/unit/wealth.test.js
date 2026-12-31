import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx } from './helpers.js';
import { createEmptyState } from '../../app/js/core/model.js';
import {
  addGoal, updateGoal, removeGoal, addAsset, removeAsset, contribute, reallocate,
  updateAssetBalance, withdrawReserve, goalBalance, assetAllocated, goalSummaries, assetSummaries,
} from '../../app/js/core/wealth.js';
import { setContribution } from '../../app/js/core/planning.js';

function wealthSetup() {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = addGoal(s, { name: 'Emergência', targetCents: 100000 }, ctx);
  const goalA = s.goals[0].id;
  s = addGoal(s, { name: 'Viagem', targetCents: 0 }, ctx);
  const goalB = s.goals[1].id;
  s = addAsset(s, { name: 'CDB Teste', type: 'CDB', balanceCents: 0 }, ctx);
  const assetId = s.assets[0].id;
  return { s, ctx, goalA, goalB, assetId };
}

test('aporte distribui entre objetivos, soma ao saldo e respeita a meta', () => {
  let { s, ctx, goalA, goalB, assetId } = wealthSetup();
  s = contribute(s, {
    assetId, date: '2026-08-02',
    allocations: [{ goalId: goalA, amountCents: 60000 }, { goalId: goalB, amountCents: 40000 }],
  }, ctx);
  assert.equal(s.assets[0].balanceCents, 100000);
  assert.equal(goalBalance(s, goalA), 60000);
  assert.equal(goalBalance(s, goalB), 40000);
  assert.equal(s.events.length, 1);
  assert.equal(s.events[0].type, 'contribution');
  assert.equal(s.events[0].month, '2026-08');
  let summaries = assetSummaries(s);
  assert.equal(summaries[0].unallocatedCents, 0);
  assert.equal(goalSummaries(s, '2026-08')[0].missingCents, 40000);
  assert.throws(() => contribute(s, {
    assetId, date: '2026-08-03', allocations: [{ goalId: goalA, amountCents: 40001 }],
  }, ctx), /excede o que falta/);
  s = contribute(s, { assetId, date: '2026-08-04', allocations: [{ goalId: goalA, amountCents: 40000 }] }, ctx);
  assert.equal(goalBalance(s, goalA), 100000);
  assert.equal(goalSummaries(s)[0].reached, true);
  assert.equal(goalSummaries(s)[0].progress, 1);
  assert.throws(() => contribute(s, { assetId, date: '2026-08-05', allocations: [{ goalId: goalA, amountCents: 1 }] }, ctx), /já foi atingida/);
  assert.throws(() => contribute(s, { assetId, date: '2026-08-05', allocations: [] }, ctx), /pelo menos um/);
  assert.throws(() => contribute(s, { assetId, date: '2026-08-05', allocations: [{ goalId: 'x', amountCents: 100 }] }, ctx), /não encontrado/);
  assert.throws(() => contribute(s, { assetId, date: '2026-08-05', allocations: [{ goalId: goalB, amountCents: 0 }] }, ctx), /maior que zero/);
});

test('realocação virtual conserva o saldo real e só move rótulos', () => {
  let { s, ctx, goalA, goalB, assetId } = wealthSetup();
  s = addAsset(s, { name: 'Dinheiro', type: 'Dinheiro', balanceCents: 50000 }, ctx);
  const cashId = s.assets[1].id;
  // Saldo inicial de 10.000 fica não alocado e permite testar as duas direções.
  s = updateAssetBalance(s, { assetId, newBalanceCents: 10000, date: '2026-08-01' }, ctx);
  s = contribute(s, {
    assetId, date: '2026-08-02', allocations: [{ goalId: goalA, amountCents: 30000 }, { goalId: goalB, amountCents: 30000 }],
  }, ctx);
  const beforeBalance = s.assets[0].balanceCents;
  s = reallocate(s, { assetId, fromGoalId: goalB, toGoalId: goalA, amountCents: 10000, date: '2026-08-03' }, ctx);
  assert.equal(s.assets[0].balanceCents, beforeBalance);
  assert.equal(goalBalance(s, goalA), 40000);
  assert.equal(goalBalance(s, goalB), 20000);
  // Não alocado do CDB -> objetivo.
  s = reallocate(s, { assetId, fromGoalId: null, toGoalId: goalB, amountCents: 5000, date: '2026-08-04' }, ctx);
  assert.equal(s.assets[0].balanceCents, beforeBalance);
  assert.equal(goalBalance(s, goalB), 25000);
  assert.equal(assetSummaries(s)[0].unallocatedCents, 5000);
  // Objetivo -> não alocado.
  s = reallocate(s, { assetId, fromGoalId: goalA, toGoalId: null, amountCents: 10000, date: '2026-08-05' }, ctx);
  assert.equal(goalBalance(s, goalA), 30000);
  assert.equal(assetSummaries(s)[0].unallocatedCents, 15000);
  assert.equal(s.assets[0].balanceCents, beforeBalance);
  assert.equal(s.events.filter((e) => e.type === 'reallocation').length, 3);
  assert.throws(() => reallocate(s, { assetId, fromGoalId: goalA, toGoalId: goalB, amountCents: 30001, date: '2026-08-06' }, ctx), /Saldo insuficiente/);
  assert.throws(() => reallocate(s, { assetId, fromGoalId: goalA, toGoalId: goalA, amountCents: 1, date: '2026-08-06' }, ctx), /diferentes/);
  assert.throws(() => reallocate(s, { assetId: cashId, fromGoalId: null, toGoalId: goalA, amountCents: 60000, date: '2026-08-06' }, ctx), /Saldo insuficiente/);
});

test('atualização manual de saldo distribui rendimento proporcional às fatias', () => {
  let { s, ctx, goalA, goalB, assetId } = wealthSetup();
  s = contribute(s, {
    assetId, date: '2026-08-02', allocations: [{ goalId: goalA, amountCents: 10000 }, { goalId: goalB, amountCents: 20000 }],
  }, ctx);
  // 30.000 -> 40.000: 10/30 e 20/30; maior resto => 13.333 e 26.667.
  s = updateAssetBalance(s, { assetId, newBalanceCents: 40000, date: '2026-08-31' }, ctx);
  assert.equal(s.assets[0].balanceCents, 40000);
  assert.equal(goalBalance(s, goalA), 13333);
  assert.equal(goalBalance(s, goalB), 26667);
  assert.equal(goalBalance(s, goalA) + goalBalance(s, goalB), 40000);
  const valuation = s.events.find((e) => e.type === 'valuation');
  assert.equal(valuation.amountCents, 10000);
  assert.equal(valuation.previousBalanceCents, 30000);
  assert.equal(valuation.newBalanceCents, 40000);
  assert.equal(valuation.allocation.length, 2);

  // Renda negativa também proporcional e soma exata.
  s = updateAssetBalance(s, { assetId, newBalanceCents: 35000, date: '2026-09-30' }, ctx);
  assert.equal(goalBalance(s, goalA) + goalBalance(s, goalB), 35000);
  assert.equal(goalBalance(s, goalA), 11666);
  assert.equal(goalBalance(s, goalB), 23334);
  assert.equal(s.events.filter((e) => e.type === 'valuation').length, 2);
  assert.throws(() => updateAssetBalance(s, { assetId, newBalanceCents: 35000, date: '2026-10-01' }, ctx), /igual ao saldo atual/);
});

test('rendimento inclui a fatia não alocada e saldo inicial zero fica não alocado', () => {
  let { s, ctx, goalA, goalB, assetId } = wealthSetup();
  // Saldo inicial 100.000 não alocado + aporte 50/50 => fatias 50k, 50k, 100k.
  s = addAsset(s, { name: 'Tesouro', type: 'Tesouro Selic', balanceCents: 0 }, ctx);
  const asset2 = s.assets[1].id;
  s = updateAssetBalance(s, { assetId: asset2, newBalanceCents: 100000, date: '2026-08-01' }, ctx);
  assert.equal(s.assets[1].balanceCents, 100000);
  assert.equal(s.positions.filter((p) => p.assetId === asset2).length, 0);
  assert.equal(assetSummaries(s)[1].unallocatedCents, 100000);
  s = contribute(s, {
    assetId: asset2, date: '2026-08-02', allocations: [{ goalId: goalA, amountCents: 50000 }, { goalId: goalB, amountCents: 50000 }],
  }, ctx);
  assert.equal(s.assets[1].balanceCents, 200000);
  // 200.000 -> 300.000: 50k/50k/100k viram 75k/75k/150k.
  s = updateAssetBalance(s, { assetId: asset2, newBalanceCents: 300000, date: '2026-08-31' }, ctx);
  assert.equal(goalBalance(s, goalA), 75000);
  assert.equal(goalBalance(s, goalB), 75000);
  assert.equal(assetSummaries(s)[1].unallocatedCents, 150000);
  assert.equal(assetSummaries(s)[1].balanceCents, 300000);
});

test('resgate reduz saldo do objetivo e do investimento', () => {
  let { s, ctx, goalA, goalB, assetId } = wealthSetup();
  s = contribute(s, {
    assetId, date: '2026-08-02', allocations: [{ goalId: goalA, amountCents: 50000 }, { goalId: goalB, amountCents: 20000 }],
  }, ctx);
  s = withdrawReserve(s, { assetId, goalId: goalA, amountCents: 12000, date: '2026-08-10', note: 'Resgate teste' }, ctx);
  assert.equal(goalBalance(s, goalA), 38000);
  assert.equal(s.assets[0].balanceCents, 58000);
  assert.equal(assetAllocated(s, assetId), 58000);
  const ev = s.events.find((e) => e.type === 'withdrawal');
  assert.equal(ev.reason, 'rescue');
  assert.equal(ev.note, 'Resgate teste');
  assert.throws(() => withdrawReserve(s, { assetId, goalId: goalA, amountCents: 38001, date: '2026-08-11' }, ctx), /Saldo insuficiente/);
});

test('metas e investimentos protegem histórico e vínculos', () => {
  let { s, ctx, goalA, goalB, assetId } = wealthSetup();
  s = setContribution(s, { month: '2026-08', goalId: goalB, amountCents: 5000 }, ctx);
  assert.throws(() => removeGoal(s, { id: goalB }, ctx), /aporte planejado/);
  s = contribute(s, { assetId, date: '2026-08-02', allocations: [{ goalId: goalA, amountCents: 10000 }] }, ctx);
  assert.throws(() => removeGoal(s, { id: goalA }, ctx), /saldo/);
  assert.throws(() => removeAsset(s, { id: assetId }, ctx), /valores alocados/);
  s = withdrawReserve(s, { assetId, goalId: goalA, amountCents: 10000, date: '2026-08-03' }, ctx);
  assert.throws(() => removeAsset(s, { id: assetId }, ctx), /histórico/);
  assert.throws(() => removeGoal(s, { id: goalA }, ctx), /histórico/);
  s = updateGoal(s, { id: goalA, name: 'Emergência nova', targetCents: 250000, note: 'Nova meta' }, ctx);
  assert.equal(s.goals[0].name, 'Emergência nova');
  assert.equal(s.goals[0].targetCents, 250000);
  s = addAsset(s, { name: 'Vazio', type: 'Outro', balanceCents: 0 }, ctx);
  const vazio = s.assets[1].id;
  s = removeAsset(s, { id: vazio }, ctx);
  assert.equal(s.assets.length, 1);
  assert.throws(() => addAsset(s, { name: 'X', type: 'Inválido', balanceCents: 0 }, ctx), /Tipo/);
});
