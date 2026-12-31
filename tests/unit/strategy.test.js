import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx } from './helpers.js';
import { createEmptyState } from '../../app/js/core/model.js';
import {
  addGoal, updateGoal, addAsset, contribute, goalBalance,
} from '../../app/js/core/wealth.js';
import {
  updateCategory, setBudget, setContribution, addIncome, addReceivedIncome, addEntry, removeEntry,
} from '../../app/js/core/planning.js';
import { computeMonth } from '../../app/js/core/selectors.js';
import {
  planMonthStrategy, applyMonthStrategy, computeAllocations,
} from '../../app/js/core/allocations.js';

function setupBase() {
  const ctx = makeCtx('2026-12-31T12:00:00.000Z');
  let s = createEmptyState(ctx.now());
  s = addGoal(s, { name: 'Capital de Giro', mode: 'categories', capCents: 100000, targetCents: 0 }, ctx);
  const cg = s.goals.find((g) => g.name === 'Capital de Giro').id;
  s = addGoal(s, { name: 'Aposentadoria Bia', mode: 'fixed', capCents: 0, targetCents: 0 }, ctx);
  const apos = s.goals.find((g) => g.name === 'Aposentadoria Bia').id;
  s = updateCategory(s, { id: 'cat-mercado', name: 'Mercado', group: 'Alimentação', goalId: cg }, ctx);
  s = updateCategory(s, { id: 'cat-lazer', name: 'Lazer', group: 'Lazer', goalId: cg }, ctx);
  s = addAsset(s, { name: 'CDB Teste', type: 'CDB', balanceCents: 0 }, ctx);
  const asset = s.assets[0].id;
  return { s, ctx, cg, apos, asset };
}

function withCapitalDeGiroPosition(s, ctx, cg, asset, amountCents = 50000) {
  return contribute(s, {
    assetId: asset, date: '2026-12-20', allocations: [{ goalId: cg, amountCents }],
  }, ctx);
}

function planWithExcess(s, ctx, { cg, asset }) {
  let next = s;
  next = setBudget(next, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 30000 }, ctx);
  next = setBudget(next, { month: '2027-01', categoryId: 'cat-lazer', amountCents: 20000 }, ctx);
  next = addIncome(next, { month: '2027-01', label: 'Salário', amountCents: 200000 }, ctx);
  next = addReceivedIncome(next, { date: '2027-01-05', description: 'Salário recebido', amountCents: 200000 }, ctx);
  // Gasto total de 60.000 contra orçamento de 50.000: excesso de 10.000 no CG.
  next = addEntry(next, { date: '2027-01-10', description: 'Mercado', amountCents: 35000, method: 'pix', categoryId: 'cat-mercado' }, ctx);
  next = addEntry(next, { date: '2027-01-11', description: 'Lazer', amountCents: 25000, method: 'pix', categoryId: 'cat-lazer' }, ctx);
  return next;
}

test('estratégia compensa resgate pendente com aporte pendente sem mudar o saldo do investimento', () => {
  let { s, ctx, cg, apos, asset } = setupBase();
  s = withCapitalDeGiroPosition(s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);

  const beforeMonth = computeMonth(s, '2027-01');
  const beforeCg = beforeMonth.goalRows.find((r) => r.id === cg);
  const beforeApos = beforeMonth.goalRows.find((r) => r.id === apos);
  assert.equal(beforeCg.pendingWithdrawalCents, 10000);
  assert.equal(beforeApos.pendingContributionCents, 10000);

  const strategy = planMonthStrategy(s, '2027-01');
  assert.deepEqual(strategy.moves.map((m) => ({
    assetId: m.assetId, fromGoalId: m.fromGoalId, toGoalId: m.toGoalId, amountCents: m.amountCents,
  })), [{ assetId: asset, fromGoalId: cg, toGoalId: apos, amountCents: 10000 }]);
  assert.equal(strategy.residualContributions.length, 0);
  assert.equal(strategy.residualWithdrawals.length, 0);
  assert.equal(strategy.totals.nettedCents, 10000);

  const next = applyMonthStrategy(s, { month: '2027-01' }, ctx);
  // Não muta o estado de entrada.
  assert.equal(s.assets[0].balanceCents, 50000);
  // Saldo real do investimento intacto; só as posições mudaram.
  assert.equal(next.assets[0].balanceCents, 50000);
  assert.equal(goalBalance(next, cg), 40000);
  assert.equal(goalBalance(next, apos), 10000);
  assert.equal(next.events.filter((e) => e.type === 'netting').length, 1);
  assert.equal(next.events.filter((e) => e.month === '2027-01').length, 1);
  assert.equal(next.events.filter((e) => e.month === '2027-01' && (e.type === 'withdrawal' || e.type === 'contribution')).length, 0);
  assert.equal(next.meta.revision, s.meta.revision + 1);

  const afterMonth = computeMonth(next, '2027-01');
  const afterCg = afterMonth.goalRows.find((r) => r.id === cg);
  const afterApos = afterMonth.goalRows.find((r) => r.id === apos);
  assert.equal(afterCg.pendingWithdrawalCents, 0);
  assert.equal(afterCg.nettedOutCents, 10000);
  assert.equal(afterApos.pendingContributionCents, 0);
  assert.equal(afterApos.nettedInCents, 10000);
  assert.equal(afterMonth.contributionsMadeCents, 0);
  assert.equal(afterMonth.withdrawalsMadeCents, 0);
  assert.equal(afterMonth.nettedCents, 10000);
  assert.equal(afterMonth.realizedLeftoverCents, beforeMonth.realizedLeftoverCents);
});

test('estratégia compensa o máximo e deixa só o aporte real restante', () => {
  let { s, ctx, cg, apos, asset } = setupBase();
  s = addGoal(s, { name: 'Futura Casa', mode: 'fixed', capCents: 0, targetCents: 0 }, ctx);
  const futura = s.goals.find((g) => g.name === 'Futura Casa').id;
  s = withCapitalDeGiroPosition(s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: futura, amountCents: 10000 }, ctx);

  const strategy = planMonthStrategy(s, '2027-01');
  assert.equal(strategy.totals.nettedCents, 10000);
  assert.equal(strategy.residualContributions.length, 1);
  assert.equal(strategy.residualContributions[0].amountCents, 10000);
  assert.equal(strategy.residualWithdrawals.length, 0);
  const nettedTarget = strategy.moves[0].toGoalId;
  const residualTarget = strategy.residualContributions[0].goalId;
  assert.notEqual(nettedTarget, residualTarget);

  assert.throws(
    () => applyMonthStrategy(s, { month: '2027-01' }, ctx),
    /investimento de destino/,
  );
  const next = applyMonthStrategy(s, { month: '2027-01', assetId: asset }, ctx);
  assert.equal(next.assets[0].balanceCents, 60000);
  assert.equal(goalBalance(next, cg), 40000);
  assert.equal(goalBalance(next, nettedTarget), 10000);
  assert.equal(goalBalance(next, residualTarget), 10000);
  const netting = next.events.filter((e) => e.type === 'netting');
  assert.equal(netting.length, 1);
  assert.equal(netting[0].amountCents, 10000);
  const contributions = next.events.filter((e) => e.type === 'contribution' && e.month === '2027-01');
  assert.equal(contributions.length, 1);
  assert.equal(contributions[0].amountCents, 10000);
  const month = computeMonth(next, '2027-01');
  for (const row of month.goalRows) {
    assert.equal(row.pendingContributionCents, 0);
    assert.equal(row.pendingWithdrawalCents, 0);
  }
  assert.equal(month.contributionsMadeCents, 10000);
});

test('estratégia respeita o teto do objetivo de destino e mantém o resgate real restante', () => {
  let { s, ctx, cg, apos, asset } = setupBase();
  s = updateGoal(s, {
    id: apos, name: 'Aposentadoria Bia', mode: 'fixed', capCents: 3000, targetCents: 0,
  }, ctx);
  s = withCapitalDeGiroPosition(s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);

  let month = computeMonth(s, '2027-01');
  assert.equal(month.goalRows.find((r) => r.id === apos).pendingContributionCents, 3000);
  const strategy = planMonthStrategy(s, '2027-01');
  assert.equal(strategy.totals.nettedCents, 3000);
  assert.equal(strategy.residualContributions.length, 0);
  assert.equal(strategy.residualWithdrawals.length, 1);
  assert.equal(strategy.residualWithdrawals[0].amountCents, 7000);

  const next = applyMonthStrategy(s, { month: '2027-01' }, ctx);
  // Compensação de 3.000 + resgate real de 7.000: saldo cai para 43.000.
  assert.equal(next.assets[0].balanceCents, 43000);
  assert.equal(goalBalance(next, cg), 40000);
  assert.equal(goalBalance(next, apos), 3000);
  month = computeMonth(next, '2027-01');
  assert.equal(month.goalRows.find((r) => r.id === cg).pendingWithdrawalCents, 0);
  assert.equal(month.goalRows.find((r) => r.id === apos).pendingContributionCents, 0);
  assert.equal(month.goalRows.find((r) => r.id === apos).capReached, true);
  assert.equal(month.withdrawalsMadeCents, 7000);
  assert.equal(month.nettedCents, 3000);
});

test('estratégia usa posições de mais de um investimento sem movimentar saldos', () => {
  let { s, ctx, cg, apos, asset } = setupBase();
  s = addAsset(s, { name: 'Tesouro Teste', type: 'Tesouro Selic', balanceCents: 0 }, ctx);
  const second = s.assets[1].id;
  s = contribute(s, { assetId: asset, date: '2026-12-20', allocations: [{ goalId: cg, amountCents: 5000 }] }, ctx);
  s = contribute(s, { assetId: second, date: '2026-12-21', allocations: [{ goalId: cg, amountCents: 5000 }] }, ctx);
  s = planWithExcess(s, ctx, { cg, asset });
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);

  const strategy = planMonthStrategy(s, '2027-01');
  assert.equal(strategy.totals.nettedCents, 10000);
  assert.equal(strategy.moves.length, 2);
  assert.deepEqual(new Set(strategy.moves.map((m) => m.assetId)), new Set([asset, second]));
  const next = applyMonthStrategy(s, { month: '2027-01' }, ctx);
  assert.equal(next.assets.find((a) => a.id === asset).balanceCents, 5000);
  assert.equal(next.assets.find((a) => a.id === second).balanceCents, 5000);
  assert.equal(goalBalance(next, cg), 0);
  assert.equal(goalBalance(next, apos), 10000);
  const month = computeMonth(next, '2027-01');
  assert.equal(month.goalRows.find((r) => r.id === cg).pendingWithdrawalCents, 0);
  assert.equal(month.goalRows.find((r) => r.id === apos).pendingContributionCents, 0);
});

test('estratégia com Emergência mantém a sobra total e fecha as pendências', () => {
  let { s, ctx, cg, asset } = setupBase();
  s = addGoal(s, { name: 'Reserva de Emergência', mode: 'leftover', capCents: 100000, targetCents: 0 }, ctx);
  const emergencia = s.goals.find((g) => g.name === 'Reserva de Emergência').id;
  s = withCapitalDeGiroPosition(s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });

  const before = computeMonth(s, '2027-01');
  const beforeRow = before.goalRows.find((r) => r.id === emergencia);
  assert.equal(beforeRow.pendingContributionCents, 100000);
  const strategy = planMonthStrategy(s, '2027-01');
  assert.equal(strategy.totals.nettedCents, 10000);
  assert.equal(strategy.residualContributions.length, 1);
  assert.equal(strategy.residualContributions[0].goalId, emergencia);
  assert.equal(strategy.residualContributions[0].amountCents, 90000);

  const next = applyMonthStrategy(s, { month: '2027-01', assetId: asset }, ctx);
  assert.equal(next.assets[0].balanceCents, 140000);
  assert.equal(goalBalance(next, cg), 40000);
  assert.equal(goalBalance(next, emergencia), 100000);
  const after = computeMonth(next, '2027-01');
  assert.equal(after.goalRows.find((r) => r.id === emergencia).pendingContributionCents, 0);
  assert.equal(after.goalRows.find((r) => r.id === cg).pendingWithdrawalCents, 0);
});

test('sem pendências ou com apenas um lado não há compensação e aplicar sem nada falha', () => {
  let { s, ctx, cg, apos, asset } = setupBase();
  let strategy = planMonthStrategy(s, '2027-01');
  assert.equal(strategy.moves.length, 0);
  assert.equal(strategy.residualContributions.length, 0);
  assert.equal(strategy.residualWithdrawals.length, 0);
  assert.throws(() => applyMonthStrategy(s, { month: '2027-01' }, ctx), /Nenhum movimento de reserva pendente/);

  // Só resgate pendente: sem aportes para compensar, o resgate é real.
  s = withCapitalDeGiroPosition(s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });
  strategy = planMonthStrategy(s, '2027-01');
  assert.equal(strategy.moves.length, 0);
  assert.equal(strategy.residualContributions.length, 0);
  assert.equal(strategy.residualWithdrawals.length, 1);
  assert.equal(strategy.residualWithdrawals[0].amountCents, 10000);
  const afterResgate = applyMonthStrategy(s, { month: '2027-01' }, ctx);
  assert.equal(afterResgate.assets[0].balanceCents, 40000);
  assert.equal(goalBalance(afterResgate, cg), 40000);
  assert.equal(afterResgate.events.some((e) => e.type === 'netting'), false);
  const month = computeMonth(afterResgate, '2027-01');
  assert.equal(month.goalRows.find((r) => r.id === cg).pendingWithdrawalCents, 0);

  // Só aporte pendente: exige investimento de destino e não cria compensação.
  let only = setupBase();
  only.s = setContribution(only.s, { month: '2027-01', goalId: only.apos, amountCents: 10000 }, only.ctx);
  strategy = planMonthStrategy(only.s, '2027-01');
  assert.equal(strategy.moves.length, 0);
  assert.equal(strategy.residualContributions.length, 1);
  assert.equal(strategy.residualContributions[0].amountCents, 10000);
  assert.throws(
    () => applyMonthStrategy(only.s, { month: '2027-01' }, only.ctx),
    /investimento de destino/,
  );
  const next = applyMonthStrategy(only.s, { month: '2027-01', assetId: only.asset }, only.ctx);
  assert.equal(next.assets[0].balanceCents, 10000);
  assert.equal(goalBalance(next, only.apos), 10000);
  assert.equal(next.events.some((e) => e.type === 'netting'), false);
});

function withOverflowGoals(s, ctx, { emergenciaCapCents = 10000, futuraCapCents = 0 } = {}) {
  let next = addGoal(s, { name: 'Reserva de Emergência', mode: 'leftover', capCents: emergenciaCapCents, targetCents: 0 }, ctx);
  const emergencia = next.goals.find((g) => g.name === 'Reserva de Emergência').id;
  next = addGoal(next, { name: 'Futura Casa', mode: 'fixed', capCents: futuraCapCents, targetCents: 0 }, ctx);
  const futura = next.goals.find((g) => g.name === 'Futura Casa').id;
  next = updateGoal(next, {
    id: emergencia,
    name: 'Reserva de Emergência',
    mode: 'leftover',
    capCents: emergenciaCapCents,
    targetCents: 0,
    overflowGoalId: futura,
  }, ctx);
  return { s: next, emergencia, futura };
}

test('estratégia com transbordo no teto aplica sem erro e deixa o excedente no caixa', () => {
  const { s: base, ctx, cg, asset } = setupBase();
  const overflow = withOverflowGoals(base, ctx, { emergenciaCapCents: 10000, futuraCapCents: 5000 });
  const { emergencia, futura } = overflow;
  let s = withCapitalDeGiroPosition(overflow.s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });

  const before = computeMonth(s, '2027-01');
  assert.equal(before.goalRows.find((r) => r.id === emergencia).pendingContributionCents, 10000);
  assert.equal(before.goalRows.find((r) => r.id === futura).pendingOverflowContributionCents, 5000);
  assert.equal(before.goalRows.find((r) => r.id === futura).pendingOverflowBlockedCents, 135000);
  assert.equal(before.blockedOverflowCents, 135000);

  const strategy = planMonthStrategy(s, '2027-01');
  assert.deepEqual(
    strategy.moves.map((move) => ({ from: move.fromGoalName, to: move.toGoalName, amountCents: move.amountCents })),
    [{ from: 'Capital de Giro', to: 'Reserva de Emergência', amountCents: 10000 }],
  );
  assert.deepEqual(
    strategy.residualContributions.map((item) => ({ goal: item.goalName, kind: item.allocationKind, amountCents: item.amountCents })),
    [{ goal: 'Futura Casa', kind: 'overflow', amountCents: 5000 }],
  );

  const next = applyMonthStrategy(s, { month: '2027-01', assetId: asset }, ctx);
  assert.equal(next.assets[0].balanceCents, 55000);
  assert.equal(goalBalance(next, cg), 40000);
  assert.equal(goalBalance(next, emergencia), 10000);
  assert.equal(goalBalance(next, futura), 5000);

  const after = computeMonth(next, '2027-01');
  assert.equal(after.goalRows.find((r) => r.id === futura).pendingOverflowContributionCents, 0);
  assert.equal(after.goalRows.find((r) => r.id === futura).pendingOverflowBlockedCents, 135000);
  assert.equal(after.blockedOverflowCents, 135000);
});

test('sobra realizada não muda quando a compensação vai para a Emergência', () => {
  const { s: base, ctx, cg, asset } = setupBase();
  const overflow = withOverflowGoals(base, ctx, { emergenciaCapCents: 200000, futuraCapCents: 0 });
  let s = withCapitalDeGiroPosition(overflow.s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });

  const before = computeMonth(s, '2027-01');
  assert.equal(before.realizedLeftoverCents, 150000);
  assert.equal(before.pendingEmergencyCents, 150000);

  const next = applyMonthStrategy(s, { month: '2027-01', assetId: asset }, ctx);
  const after = computeMonth(next, '2027-01');
  assert.equal(after.nettedToDestinationCents, 10000);
  assert.equal(after.realizedLeftoverCents, before.realizedLeftoverCents);
  assert.equal(after.pendingEmergencyCents, 0);
  assert.equal(goalBalance(next, overflow.emergencia), 150000);
});

test('compensação de transbordo não abate o aporte planejado do mesmo objetivo', () => {
  const { s: base, ctx, cg, asset } = setupBase();
  const overflow = withOverflowGoals(base, ctx, { emergenciaCapCents: 10000, futuraCapCents: 0 });
  const { emergencia, futura } = overflow;
  let s = withCapitalDeGiroPosition(overflow.s, ctx, cg, asset, 50000);
  // Emergência já cheia: toda a sobra do mês transborda para Futura Casa.
  s = contribute(s, { assetId: asset, date: '2026-12-21', allocations: [{ goalId: emergencia, amountCents: 10000 }] }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 30000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-lazer', amountCents: 20000 }, ctx);
  s = addReceivedIncome(s, { date: '2027-01-05', description: 'Salário recebido', amountCents: 80000 }, ctx);
  // Gasto de 70.000 contra orçamento de 50.000: excesso de 20.000 no CG.
  s = addEntry(s, { date: '2027-01-10', description: 'Mercado', amountCents: 40000, method: 'pix', categoryId: 'cat-mercado' }, ctx);
  s = addEntry(s, { date: '2027-01-11', description: 'Lazer', amountCents: 30000, method: 'pix', categoryId: 'cat-lazer' }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: futura, amountCents: 10000 }, ctx);

  const before = computeMonth(s, '2027-01');
  assert.equal(before.goalRows.find((r) => r.id === emergencia).pendingContributionCents, 0);
  assert.equal(before.goalRows.find((r) => r.id === futura).pendingContributionCents, 10000);
  assert.equal(before.goalRows.find((r) => r.id === futura).pendingOverflowContributionCents, 20000);

  const strategy = planMonthStrategy(s, '2027-01');
  assert.deepEqual(
    strategy.moves.map((move) => ({ to: move.toGoalName, kind: move.allocationKind, amountCents: move.amountCents })),
    [{ to: 'Futura Casa', kind: 'overflow', amountCents: 20000 }],
  );
  assert.deepEqual(
    strategy.residualContributions.map((item) => ({ goal: item.goalName, kind: item.allocationKind, amountCents: item.amountCents })),
    [{ goal: 'Futura Casa', kind: 'plan', amountCents: 10000 }],
  );

  const applied = applyMonthStrategy(s, { month: '2027-01', assetId: asset }, ctx);
  // O plano de Futura Casa sobe depois da compensação: o transbordo compensado
  // não pode ter abatido o aporte planejado daquele objetivo.
  const next = setContribution(applied, { month: '2027-01', goalId: futura, amountCents: 30000 }, ctx);
  const after = computeMonth(next, '2027-01');
  const row = after.goalRows.find((r) => r.id === futura);
  assert.equal(row.nettedInPlanCents, 0);
  assert.equal(row.nettedInOverflowCents, 20000);
  assert.equal(row.pendingContributionCents, 20000);
  assert.equal(row.pendingOverflowContributionCents, 0);
  assert.equal(after.faltaCents, 20000);
});

test('compensação acima do que o mês justifica aparece na linha e no total', () => {
  const { s: base, ctx, cg, apos, asset } = setupBase();
  let s = withCapitalDeGiroPosition(base, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  const applied = applyMonthStrategy(s, { month: '2027-01' }, ctx);

  // O excesso do CG some (lançamento excluído), mas a compensação continua lá.
  const lazer = applied.entries.find((entry) => entry.description === 'Lazer');
  const withoutExcess = removeEntry(applied, { id: lazer.id }, ctx);
  const month = computeMonth(withoutExcess, '2027-01');
  const cgRow = month.goalRows.find((r) => r.id === cg);
  assert.equal(cgRow.rawWithdrawalCents, 0);
  assert.equal(cgRow.nettedOutCents, 10000);
  assert.equal(cgRow.nettedOverOutCents, 10000);
  assert.equal(cgRow.nettedOverCents, 10000);
  assert.equal(cgRow.pendingWithdrawalCents, 0);
  assert.equal(month.nettedOverCents, 10000);

  // O plano de Aposentadoria cai para 5.000: 5.000 acima do planejado.
  const reduced = setContribution(withoutExcess, { month: '2027-01', goalId: apos, amountCents: 5000 }, ctx);
  const after = computeMonth(reduced, '2027-01');
  const aposRow = after.goalRows.find((r) => r.id === apos);
  assert.equal(aposRow.nettedOverInCents, 5000);
  assert.equal(aposRow.pendingContributionCents, 0);
  assert.equal(after.nettedOverCents, 15000);
});

test('aplicar só a compensação mantém os movimentos reais pendentes', () => {
  const { s: base, ctx, cg, apos, asset } = setupBase();
  let s = addGoal(base, { name: 'Futura Casa', mode: 'fixed', capCents: 0, targetCents: 0 }, ctx);
  const futura = s.goals.find((g) => g.name === 'Futura Casa').id;
  s = withCapitalDeGiroPosition(s, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: futura, amountCents: 10000 }, ctx);

  const next = applyMonthStrategy(s, { month: '2027-01', onlyNetting: true }, ctx);
  assert.equal(next.assets[0].balanceCents, 50000);
  assert.equal(next.events.filter((e) => e.type === 'netting').length, 1);
  assert.equal(next.events.filter((e) => e.month === '2027-01' && (e.type === 'contribution' || e.type === 'withdrawal')).length, 0);
  assert.equal(goalBalance(next, cg), 40000);

  const month = computeMonth(next, '2027-01');
  assert.equal(month.nettedCents, 10000);
  const pending = month.goalRows.reduce((acc, row) => acc + row.pendingContributionCents + row.pendingWithdrawalCents, 0);
  assert.equal(pending, 10000);
});

test('aplicar só a compensação sem nada para compensar é recusado', () => {
  const { s, ctx, apos } = setupBase();
  const withContribution = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  assert.throws(
    () => applyMonthStrategy(withContribution, { month: '2027-01', onlyNetting: true }, ctx),
    /compensação virtual/,
  );
});

test('planejar a estratégia não altera o estado', () => {
  const { s: base, ctx, cg, apos, asset } = setupBase();
  let s = withCapitalDeGiroPosition(base, ctx, cg, asset, 50000);
  s = planWithExcess(s, ctx, { cg, asset });
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  const snapshot = JSON.stringify(s);

  const strategy = planMonthStrategy(s, '2027-01');
  assert.ok(strategy.moves.length > 0);
  computeAllocations(s, '2027-01');
  computeMonth(s, '2027-01');
  assert.equal(JSON.stringify(s), snapshot);
});

test('estratégia não compensa além do saldo e mantém o descoberto fora', () => {
  const { s: base, ctx, cg, apos, asset } = setupBase();
  let s = withCapitalDeGiroPosition(base, ctx, cg, asset, 5000);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 30000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-lazer', amountCents: 20000 }, ctx);
  s = addReceivedIncome(s, { date: '2027-01-05', description: 'Salário recebido', amountCents: 200000 }, ctx);
  // Gasto de 80.000 contra orçamento de 50.000: excesso de 30.000 com só 5.000 de saldo.
  s = addEntry(s, { date: '2027-01-10', description: 'Mercado', amountCents: 45000, method: 'pix', categoryId: 'cat-mercado' }, ctx);
  s = addEntry(s, { date: '2027-01-11', description: 'Lazer', amountCents: 35000, method: 'pix', categoryId: 'cat-lazer' }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);

  const before = computeMonth(s, '2027-01');
  const cgRow = before.goalRows.find((r) => r.id === cg);
  assert.equal(cgRow.rawWithdrawalCents, 30000);
  assert.equal(cgRow.pendingWithdrawalCents, 5000);
  assert.equal(cgRow.uncoveredCents, 25000);

  const strategy = planMonthStrategy(s, '2027-01');
  assert.equal(strategy.totals.nettedCents, 5000);
  assert.equal(strategy.residualWithdrawals.length, 0);
  assert.deepEqual(strategy.residualContributions.map((item) => item.amountCents), [5000]);

  const next = applyMonthStrategy(s, { month: '2027-01', assetId: asset }, ctx);
  assert.equal(goalBalance(next, cg), 0);
  assert.equal(goalBalance(next, apos), 10000);
  assert.equal(next.assets[0].balanceCents, 10000);
  assert.equal(next.events.filter((e) => e.month === '2027-01' && e.type === 'withdrawal').length, 0);

  const after = computeMonth(next, '2027-01');
  const row = after.goalRows.find((r) => r.id === cg);
  assert.equal(row.uncoveredCents, 25000);
  assert.equal(row.pendingWithdrawalCents, 0);
  assert.equal(after.goalRows.find((r) => r.id === apos).pendingContributionCents, 0);
});
