import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx } from './helpers.js';
import { createEmptyState, validateStateDoc } from '../../app/js/core/model.js';
import {
  addGoal, updateGoal, addAsset, contribute, goalBalance,
} from '../../app/js/core/wealth.js';
import {
  addCategory, updateCategory, setBudget, setContribution, addIncome, addReceivedIncome,
  addEntry,
} from '../../app/js/core/planning.js';
import { computeMonth } from '../../app/js/core/selectors.js';
import { confirmMonthMovements } from '../../app/js/core/allocations.js';

function setupWorkflow() {
  const ctx = makeCtx('2026-12-31T12:00:00.000Z');
  let s = createEmptyState(ctx.now());
  s = addGoal(s, { name: 'Capital de Giro', mode: 'categories', capCents: 100000, targetCents: 100000 }, ctx);
  const cg = s.goals.find((g) => g.name === 'Capital de Giro').id;
  s = addGoal(s, { name: 'Aposentadoria Bia', mode: 'fixed', capCents: 0, targetCents: 0 }, ctx);
  const apos = s.goals.find((g) => g.name === 'Aposentadoria Bia').id;
  s = addGoal(s, { name: 'Viagem', mode: 'categories', capCents: 0, targetCents: 0 }, ctx);
  const viagem = s.goals.find((g) => g.name === 'Viagem').id;
  s = addGoal(s, { name: 'Futura Casa', mode: 'fixed', capCents: 0, targetCents: 50000 }, ctx);
  const futura = s.goals.find((g) => g.name === 'Futura Casa').id;
  s = addGoal(s, { name: 'Reserva de Emergência', mode: 'leftover', capCents: 50000, targetCents: 50000 }, ctx);
  const emergencia = s.goals.find((g) => g.name === 'Reserva de Emergência').id;
  s = updateGoal(s, {
    id: emergencia, name: 'Reserva de Emergência', mode: 'leftover', capCents: 50000,
    targetCents: 50000, overflowGoalId: futura,
  }, ctx);
  s = updateCategory(s, { id: 'cat-mercado', name: 'Mercado', group: 'Alimentação', goalId: cg }, ctx);
  s = updateCategory(s, { id: 'cat-lazer', name: 'Lazer', group: 'Lazer', goalId: cg }, ctx);
  s = addCategory(s, { name: 'Viagem', group: 'Viagem', goalId: viagem }, ctx);
  const viagemCat = s.categories.find((c) => c.name === 'Viagem').id;
  s = addAsset(s, { name: 'CDB Teste', type: 'CDB', balanceCents: 0 }, ctx);
  const asset = s.assets[0].id;
  return { s, ctx, cg, apos, viagem, viagemCat, futura, emergencia, asset };
}

function planJanuary(s, ctx, { cg, apos, viagemCat, futura }) {
  s = addIncome(s, { month: '2027-01', label: 'Salário', amountCents: 200000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 30000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-lazer', amountCents: 20000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: viagemCat, amountCents: 40000 }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: futura, amountCents: 30000 }, ctx);
  s = addReceivedIncome(s, { date: '2027-01-05', description: 'Salário recebido', amountCents: 200000 }, ctx);
  s = addEntry(s, { date: '2027-01-10', description: 'Mercado', amountCents: 30000, method: 'pix', categoryId: 'cat-mercado' }, ctx);
  s = addEntry(s, { date: '2027-01-11', description: 'Lazer', amountCents: 10000, method: 'pix', categoryId: 'cat-lazer' }, ctx);
  s = addEntry(s, { date: '2027-01-12', description: 'Viagem', amountCents: 15000, method: 'pix', categoryId: viagemCat }, ctx);
  return s;
}

test('alocações: CG e Viagem descontam gastos, Emergência pega a sobra e transborda para Futura Casa', () => {
  let { s, ctx, cg, apos, viagem, viagemCat, futura, emergencia, asset } = setupWorkflow();
  s = planJanuary(s, ctx, { cg, apos, viagemCat, futura });

  let m = computeMonth(s, '2027-01');
  assert.equal(m.incomeTotalCents, 200000);
  assert.equal(m.receivedIncomeTotalCents, 200000);
  assert.equal(m.plannedLeftoverCents, 70000);
  assert.equal(m.plannedEmergencyCents, 50000);
  assert.equal(m.plannedOverflowCents, 20000);
  assert.equal(m.realizedLeftoverCents, 70000);

  const row = (id) => m.goalRows.find((r) => r.id === id);
  assert.equal(row(cg).plannedBudgetCents, 50000);
  assert.equal(row(cg).actualSpentCents, 40000);
  assert.equal(row(cg).pendingContributionCents, 10000);
  assert.equal(row(viagem).plannedBudgetCents, 40000);
  assert.equal(row(viagem).actualSpentCents, 15000);
  assert.equal(row(viagem).pendingContributionCents, 25000);
  assert.equal(row(apos).pendingContributionCents, 10000);
  assert.equal(row(futura).pendingContributionCents, 30000);
  assert.equal(row(emergencia).pendingContributionCents, 50000);
  assert.equal(row(futura).pendingOverflowContributionCents, 20000);
  assert.equal(m.faltaCents, 0);
  assert.equal(m.unallocatedCashCents, 145000);

  // Confirma os movimentos do mês (aportes são transferências, não despesas).
  s = confirmMonthMovements(s, {
    month: '2027-01',
    contributions: [
      { goalId: cg, assetId: asset, amountCents: 10000 },
      { goalId: viagem, assetId: asset, amountCents: 25000 },
      { goalId: apos, assetId: asset, amountCents: 10000 },
      { goalId: futura, assetId: asset, amountCents: 30000, allocationKind: 'plan' },
      { goalId: futura, assetId: asset, amountCents: 20000, allocationKind: 'overflow' },
      { goalId: emergencia, assetId: asset, amountCents: 50000, allocationKind: 'emergency' },
    ],
    withdrawals: [],
  }, ctx);

  m = computeMonth(s, '2027-01');
  assert.equal(goalBalance(s, cg), 10000);
  assert.equal(goalBalance(s, viagem), 25000);
  assert.equal(goalBalance(s, apos), 10000);
  assert.equal(goalBalance(s, futura), 50000);
  assert.equal(goalBalance(s, emergencia), 50000);
  assert.equal(s.assets[0].balanceCents, 145000);
  assert.equal(m.contributionsMadeCents, 145000);
  assert.equal(m.destinationContributionsCents, 70000);
  assert.equal(m.nonDestinationContributionsCents, 75000);
  assert.equal(m.unallocatedCashCents, 0);
  assert.equal(m.realizedLeftoverCents, 70000);
  assert.equal(m.goalRows.find((r) => r.id === emergencia).capReached, true);
  for (const r of m.goalRows) {
    assert.equal(r.pendingContributionCents, 0);
    assert.equal(r.pendingWithdrawalCents, 0);
    assert.equal(r.pendingOverflowContributionCents, 0);
  }

  // Fevereiro herda o plano; Emergência cheia manda toda a sobra para Futura Casa,
  // que continua recebendo mesmo após passar da meta de R$ 500,00.
  s = addReceivedIncome(s, { date: '2027-02-05', description: 'Salário fevereiro', amountCents: 200000 }, ctx);
  const feb = computeMonth(s, '2027-02');
  const rowFeb = (id) => feb.goalRows.find((r) => r.id === id);
  assert.equal(rowFeb(cg).pendingContributionCents, 50000);
  assert.equal(rowFeb(viagem).pendingContributionCents, 40000);
  assert.equal(rowFeb(apos).pendingContributionCents, 10000);
  assert.equal(rowFeb(futura).pendingContributionCents, 30000);
  assert.equal(rowFeb(emergencia).pendingContributionCents, 0);
  assert.equal(rowFeb(futura).pendingOverflowContributionCents, 70000);
  assert.equal(rowFeb(futura).reached, true);

  s = confirmMonthMovements(s, {
    month: '2027-02',
    contributions: [
      { goalId: cg, assetId: asset, amountCents: 50000 },
      { goalId: viagem, assetId: asset, amountCents: 40000 },
      { goalId: apos, assetId: asset, amountCents: 10000 },
      { goalId: futura, assetId: asset, amountCents: 30000, allocationKind: 'plan' },
      { goalId: futura, assetId: asset, amountCents: 70000, allocationKind: 'overflow' },
    ],
    withdrawals: [],
  }, ctx);
  assert.equal(goalBalance(s, futura), 150000);
  assert.ok(goalBalance(s, futura) > 50000);
  assert.equal(goalBalance(s, emergencia), 50000);
  assert.equal(goalBalance(s, cg), 60000);
});

test('Capital de Giro: resgate cobre excesso, descoberto vira gasto do salário e aporte respeita o teto', () => {
  let { s, ctx, cg, asset, futura, emergencia } = setupWorkflow();
  s = addGoal(s, { name: 'Sem uso', mode: 'fixed', capCents: 0, targetCents: 0 }, ctx);
  // Saldo inicial do CG vindo de dezembro.
  s = contribute(s, { assetId: asset, date: '2026-12-20', allocations: [{ goalId: cg, amountCents: 10000 }] }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 30000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-lazer', amountCents: 20000 }, ctx);
  s = addReceivedIncome(s, { date: '2027-01-05', description: 'Salário', amountCents: 100000 }, ctx);
  s = addEntry(s, { date: '2027-01-10', description: 'Mercado', amountCents: 60000, method: 'pix', categoryId: 'cat-mercado' }, ctx);

  let m = computeMonth(s, '2027-01');
  let row = m.goalRows.find((r) => r.id === cg);
  assert.equal(row.rawWithdrawalCents, 10000);
  assert.equal(row.pendingWithdrawalCents, 10000);
  assert.equal(row.uncoveredCents, 0);

  s = confirmMonthMovements(s, { month: '2027-01', contributions: [], withdrawals: [{ goalId: cg, amountCents: 10000 }] }, ctx);
  assert.equal(goalBalance(s, cg), 0);
  assert.equal(s.assets[0].balanceCents, 0);
  const withdrawal = s.events.find((e) => e.type === 'withdrawal' && e.reason === 'goal_overage');
  assert.ok(withdrawal);
  assert.equal(withdrawal.month, '2027-01');

  // Fevereiro: gasto de 70.000 contra orçamento de 50.000 e CG zerado.
  s = addReceivedIncome(s, { date: '2027-02-05', description: 'Salário', amountCents: 50000 }, ctx);
  s = addEntry(s, { date: '2027-02-10', description: 'Mercado fevereiro', amountCents: 70000, method: 'pix', categoryId: 'cat-mercado' }, ctx);
  m = computeMonth(s, '2027-02');
  row = m.goalRows.find((r) => r.id === cg);
  assert.equal(row.rawWithdrawalCents, 20000);
  assert.equal(row.pendingWithdrawalCents, 0);
  assert.equal(row.uncoveredCents, 20000);
  assert.equal(m.faltaCents, 20000);
  assert.equal(m.goalRows.find((r) => r.id === emergencia).pendingContributionCents, 0);
  assert.equal(m.goalRows.find((r) => r.id === futura).pendingOverflowContributionCents, 0);

  // Teto do CG limita o aporte pendente ao espaço restante.
  let capped = setupWorkflow();
  capped.s = contribute(capped.s, { assetId: capped.asset, date: '2026-12-20', allocations: [{ goalId: capped.cg, amountCents: 92000 }] }, capped.ctx);
  capped.s = setBudget(capped.s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 50000 }, capped.ctx);
  capped.s = addReceivedIncome(capped.s, { date: '2027-01-05', description: 'Salário', amountCents: 100000 }, capped.ctx);
  const cm = computeMonth(capped.s, '2027-01');
  const crow = cm.goalRows.find((r) => r.id === capped.cg);
  assert.equal(crow.rawContributionCents, 50000);
  assert.equal(crow.roomCents, 8000);
  assert.equal(crow.pendingContributionCents, 8000);
});

test('receita recebida insuficiente mostra falta, zera Emergência e mantém aportes fixos pendentes', () => {
  let { s, ctx, apos, futura, emergencia } = setupWorkflow();
  s = setContribution(s, { month: '2027-01', goalId: apos, amountCents: 10000 }, ctx);
  s = setContribution(s, { month: '2027-01', goalId: futura, amountCents: 30000 }, ctx);
  s = addReceivedIncome(s, { date: '2027-01-05', description: 'Salário parcial', amountCents: 20000 }, ctx);
  const m = computeMonth(s, '2027-01');
  assert.equal(m.goalRows.find((r) => r.id === apos).pendingContributionCents, 10000);
  assert.equal(m.goalRows.find((r) => r.id === futura).pendingContributionCents, 30000);
  assert.equal(m.goalRows.find((r) => r.id === emergencia).pendingContributionCents, 0);
  assert.equal(m.faltaCents, 20000);
  assert.equal(m.unallocatedCashCents, 20000);
});

test('transbordo respeita o teto do objetivo de destino e o excedente fica no caixa', () => {
  let { s, ctx, futura, emergencia } = setupWorkflow();
  s = updateGoal(s, { id: futura, name: 'Futura Casa', mode: 'fixed', capCents: 5000, targetCents: 50000 }, ctx);
  s = addReceivedIncome(s, { date: '2027-01-05', description: 'Salário', amountCents: 200000 }, ctx);

  const m = computeMonth(s, '2027-01');
  assert.equal(m.goalRows.find((r) => r.id === emergencia).pendingContributionCents, 50000);
  const row = m.goalRows.find((r) => r.id === futura);
  assert.equal(row.pendingOverflowContributionCents, 5000);
  assert.equal(row.pendingOverflowBlockedCents, 145000);
  assert.equal(m.pendingOverflowCents, 5000);
  assert.equal(m.blockedOverflowCents, 145000);
});

test('migração v1 -> v2 completa schema, objetivo legado e categorias', () => {
  let { s, ctx } = setupWorkflow();
  s = addGoal(s, { name: 'Legado', targetCents: 100000 }, ctx);
  const legacy = JSON.parse(JSON.stringify(s));
  legacy.schemaVersion = 1;
  delete legacy.receivedIncomes;
  legacy.categories = legacy.categories.map(({ goalId, ...rest }) => rest);
  const legacyGoal = legacy.goals.find((g) => g.name === 'Legado');
  delete legacyGoal.mode;
  delete legacyGoal.capCents;
  delete legacyGoal.overflowGoalId;
  const checked = validateStateDoc(legacy);
  assert.equal(checked.ok, true);
  assert.equal(checked.state.schemaVersion, 2);
  assert.deepEqual(checked.state.receivedIncomes, []);
  const migratedGoal = checked.state.goals.find((g) => g.name === 'Legado');
  assert.equal(migratedGoal.mode, 'manual');
  assert.equal(migratedGoal.capCents, 100000);
  assert.equal(migratedGoal.overflowGoalId, null);
  assert.ok(checked.state.categories.every((c) => c.goalId === null));
});
