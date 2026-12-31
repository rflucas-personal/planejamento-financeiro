// Alocações mensais por reserva: planejado x realizado, regras de Capital de
// Giro/Viagem, aporte fixo, sobra para Emergência e transbordo para Futura Casa.
// Puro, sem DOM e sem relógio.
import { clone } from './model.js';
import { assertMonth, endOfMonthDate, monthOfDate } from './month.js';
import { assertInt, formatBRL } from './money.js';
import { goalBalance, drawFromGoal } from './wealth.js';
import { planFor } from './plan.js';
import { autoEntriesForMonth } from './occurrences.js';

function checkCtx(ctx) {
  if (!ctx || typeof ctx.newId !== 'function' || typeof ctx.now !== 'function') {
    throw new Error('Contexto de comando inválido.');
  }
  const now = ctx.now();
  return {
    newId(prefix = 'id') {
      const id = ctx.newId(prefix);
      if (typeof id !== 'string' || !id) throw new Error('Falha ao gerar identificador.');
      return id;
    },
    now,
  };
}

export function goalCapCents(goal) {
  if (Number.isSafeInteger(goal?.capCents)) return goal.capCents;
  return Number.isSafeInteger(goal?.targetCents) ? goal.targetCents : 0;
}

export function receivedIncomesForMonth(state, month) {
  assertMonth(month);
  return (state.receivedIncomes || []).filter((income) => typeof income.date === 'string' && income.date.slice(0, 7) === month);
}

function reservedForEntry(entry) {
  return Array.isArray(entry.reserveUses)
    ? entry.reserveUses.reduce((acc, use) => acc + (use?.amountCents || 0), 0)
    : 0;
}

function eventsForMonth(state, month) {
  return (state.events || []).filter((event) => event && event.month === month);
}

function contributionMap(state, month) {
  const byGoal = new Map();
  let total = 0;
  const destination = { emergency: 0, overflow: 0, other: 0 };
  for (const event of eventsForMonth(state, month)) {
    if (event.type !== 'contribution') continue;
    total += event.amountCents || 0;
    const allocations = Array.isArray(event.allocations) ? event.allocations : [];
    for (const alloc of allocations) {
      if (!alloc || !alloc.goalId) continue;
      byGoal.set(alloc.goalId, (byGoal.get(alloc.goalId) || 0) + (alloc.amountCents || 0));
      const goal = state.goals.find((g) => g.id === alloc.goalId);
      if (event.allocationKind === 'emergency' || event.allocationKind === 'overflow') {
        destination[event.allocationKind] += alloc.amountCents || 0;
      } else if (goal && goal.mode === 'leftover') {
        destination.emergency += alloc.amountCents || 0;
      } else {
        destination.other += alloc.amountCents || 0;
      }
    }
  }
  return { byGoal, total, destination };
}

function withdrawalMap(state, month) {
  const byGoal = new Map();
  let total = 0;
  let reserveSpend = 0;
  for (const event of eventsForMonth(state, month)) {
    if (event.type !== 'withdrawal') continue;
    total += event.amountCents || 0;
    if (event.reason === 'reserve_spend') reserveSpend += event.amountCents || 0;
    if (event.goalId) byGoal.set(event.goalId, (byGoal.get(event.goalId) || 0) + (event.amountCents || 0));
  }
  return { byGoal, total, reserveSpend, availableToCash: total - reserveSpend };
}

/**
 * Calcula as linhas de reservas e os totais do mês. `plan` é o plano efetivo
 * (próprio ou herdado) do mês.
 */
export function computeAllocations(state, month) {
  assertMonth(month);
  const plan = planFor(state, month);
  const entriesMonth = [
    ...state.entries.filter((entry) => entry.competenceMonth === month),
    ...autoEntriesForMonth(state, month),
  ];
  const domesticEntries = entriesMonth.filter((entry) => !entry.reimbursable);
  const salarySpentCents = domesticEntries.reduce((acc, entry) => acc + entry.amountCents - reservedForEntry(entry), 0);
  const receivedIncomeTotalCents = receivedIncomesForMonth(state, month).reduce((acc, income) => acc + income.amountCents, 0);
  const contrib = contributionMap(state, month);
  const withdraw = withdrawalMap(state, month);

  const rows = state.goals.map((goal) => {
    const mode = goal.mode || 'manual';
    const balanceCents = goalBalance(state, goal.id);
    const capCents = goalCapCents(goal);
    const targetCents = Number.isSafeInteger(goal.targetCents) ? goal.targetCents : 0;
    const linkedCategories = state.categories.filter((category) => category.goalId === goal.id);
    const linkedIds = new Set(linkedCategories.map((category) => category.id));
    const plannedBudgetCents = linkedCategories.reduce((acc, category) => acc + (plan.budgets?.[category.id] || 0), 0);
    const actualSpentCents = mode === 'categories'
      ? domesticEntries.filter((entry) => linkedIds.has(entry.categoryId)).reduce((acc, entry) => acc + entry.amountCents, 0)
      : 0;
    const confirmedContributionCents = contrib.byGoal.get(goal.id) || 0;
    const confirmedWithdrawalCents = withdraw.byGoal.get(goal.id) || 0;
    const roomCents = capCents > 0 ? Math.max(capCents - balanceCents, 0) : null;
    const missingCents = targetCents > 0 ? Math.max(targetCents - balanceCents, 0) : null;
    const missingCapCents = capCents > 0 ? Math.max(capCents - balanceCents, 0) : null;
    const plannedFixedRaw = mode === 'manual' || mode === 'fixed' ? (plan.contributions?.[goal.id] || 0) : 0;
    const plannedFixedEffective = capCents > 0
      ? Math.min(plannedFixedRaw, missingCapCents ?? 0)
      : plannedFixedRaw;

    let plannedContributionCents = plannedFixedEffective;
    let rawContributionCents = 0;
    let rawWithdrawalCents = 0;
    let pendingContributionCents = 0;
    let pendingWithdrawalCents = 0;
    let uncoveredCents = 0;

    if (mode === 'categories') {
      const net = plannedBudgetCents - actualSpentCents;
      rawContributionCents = Math.max(net, 0);
      rawWithdrawalCents = Math.max(-net, 0);
      const remainingContribution = Math.max(rawContributionCents - confirmedContributionCents, 0);
      pendingContributionCents = roomCents === null ? remainingContribution : Math.min(remainingContribution, roomCents);
      const remainingWithdrawal = Math.max(rawWithdrawalCents - confirmedWithdrawalCents, 0);
      pendingWithdrawalCents = Math.min(remainingWithdrawal, balanceCents);
      uncoveredCents = Math.max(remainingWithdrawal - pendingWithdrawalCents, 0);
      plannedContributionCents = 0;
    } else if (mode === 'fixed' || mode === 'manual') {
      rawContributionCents = plannedFixedEffective;
      pendingContributionCents = Math.max(plannedFixedEffective - confirmedContributionCents, 0);
    }

    return {
      id: goal.id,
      name: goal.name,
      note: goal.note || '',
      mode,
      capCents,
      targetCents,
      overflowGoalId: goal.overflowGoalId || null,
      balanceCents,
      roomCents,
      linkedCategories: linkedCategories.map((category) => ({ id: category.id, name: category.name })),
      plannedBudgetCents,
      actualSpentCents,
      plannedContributionCents,
      plannedFixedRawCents: plannedFixedRaw,
      rawContributionCents,
      rawWithdrawalCents,
      confirmedContributionCents,
      confirmedWithdrawalCents,
      pendingContributionCents,
      pendingWithdrawalCents,
      pendingOverflowContributionCents: 0,
      uncoveredCents,
      reached: targetCents > 0 && balanceCents >= targetCents,
      capReached: capCents > 0 && balanceCents >= capCents,
      missingCents,
      missingCapCents,
      progress: targetCents > 0 ? Math.min(balanceCents / targetCents, 1) : null,
    };
  });

  const eventTotalContrib = contrib.total;
  const unallocatedCashBeforePendingCents = receivedIncomeTotalCents + withdraw.availableToCash - salarySpentCents - eventTotalContrib;
  const nonLeftoverPendingContribCents = rows
    .filter((row) => row.mode !== 'leftover')
    .reduce((acc, row) => acc + row.pendingContributionCents, 0);
  const pendingWithdrawalTotalCents = rows.reduce((acc, row) => acc + row.pendingWithdrawalCents, 0);
  let projectedCashCents = unallocatedCashBeforePendingCents + pendingWithdrawalTotalCents - nonLeftoverPendingContribCents;
  let faltaCents = Math.max(-projectedCashCents, 0);
  let pendingEmergencyCents = 0;
  let pendingOverflowCents = 0;

  for (const row of rows.filter((item) => item.mode === 'leftover')) {
    const room = row.capCents > 0 ? Math.max(row.capCents - row.balanceCents, 0) : null;
    const pending = Math.min(Math.max(projectedCashCents, 0), room === null ? Infinity : room);
    row.rawContributionCents = pending;
    row.pendingContributionCents = pending;
    pendingEmergencyCents += pending;
    projectedCashCents -= pending;
    if (projectedCashCents > 0 && row.overflowGoalId) {
      const overflow = projectedCashCents;
      const target = rows.find((item) => item.id === row.overflowGoalId);
      if (target) {
        target.pendingOverflowContributionCents = (target.pendingOverflowContributionCents || 0) + overflow;
        pendingOverflowCents += overflow;
        projectedCashCents = 0;
      }
    }
  }

  const realizedLeftoverGeneratedCents = receivedIncomeTotalCents
    + withdraw.availableToCash
    + pendingWithdrawalTotalCents
    - salarySpentCents
    - contrib.destination.other
    - nonLeftoverPendingContribCents;
  const destinationConfirmedCents = contrib.destination.emergency + contrib.destination.overflow;
  const plannedFixedTotalCents = rows
    .filter((row) => row.mode === 'fixed' || row.mode === 'manual')
    .reduce((acc, row) => acc + row.plannedContributionCents, 0);

  return {
    rows,
    receivedIncomeTotalCents,
    receivedIncomes: receivedIncomesForMonth(state, month),
    contributionsMadeCents: eventTotalContrib,
    destinationContributionsCents: destinationConfirmedCents,
    nonDestinationContributionsCents: contrib.destination.other,
    withdrawalsMadeCents: withdraw.total,
    withdrawalsAvailableCents: withdraw.availableToCash,
    salarySpentTotalCents: salarySpentCents,
    realizedLeftoverGeneratedCents,
    unallocatedCashCents: unallocatedCashBeforePendingCents,
    projectedCashCents,
    faltaCents,
    pendingEmergencyCents,
    pendingOverflowCents,
    plannedFixedTotalCents,
  };
}

/**
 * Confirma movimentos de reservas do mês. Contribuições são transferências
 * (não despesas); resgates retiram posições dos objetivos.
 */
export function confirmMonthMovements(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const month = assertMonth(params?.month, 'Mês');
  const contributions = Array.isArray(params?.contributions) ? params.contributions : [];
  const withdrawals = Array.isArray(params?.withdrawals) ? params.withdrawals : [];
  if (contributions.length === 0 && withdrawals.length === 0) {
    throw new Error('Nenhum movimento para confirmar.');
  }
  const next = clone(state);
  const date = endOfMonthDate(month);

  for (const item of contributions) {
    const goal = next.goals.find((g) => g.id === item?.goalId);
    if (!goal) throw new Error('Objetivo do aporte não encontrado.');
    const asset = next.assets.find((a) => a.id === item?.assetId);
    if (!asset) throw new Error('Escolha um investimento existente para o aporte.');
    const amountCents = item?.amountCents;
    assertInt(amountCents, 'Valor do aporte');
    if (amountCents <= 0) throw new Error('O valor do aporte deve ser maior que zero.');
    const capCents = goalCapCents(goal);
    if (capCents > 0) {
      const missing = Math.max(capCents - goalBalance(next, goal.id), 0);
      if (missing <= 0) throw new Error(`O teto de "${goal.name}" já foi atingido.`);
      if (amountCents > missing) {
        throw new Error(`O aporte para "${goal.name}" excede o teto disponível (${formatBRL(missing)}).`);
      }
    }
    asset.balanceCents += amountCents;
    asset.updatedAt = ctx.now;
    const position = next.positions.find((p) => p.assetId === asset.id && p.goalId === goal.id);
    if (position) position.amountCents += amountCents;
    else {
      next.positions.push({
        id: ctx.newId('pos'),
        assetId: asset.id,
        goalId: goal.id,
        amountCents,
      });
    }
    const allocationKind = item?.allocationKind
      || (goal.mode === 'leftover' ? 'emergency' : 'plan');
    next.events.push({
      id: ctx.newId('evt'),
      type: 'contribution',
      date,
      month,
      assetId: asset.id,
      allocations: [{ goalId: goal.id, amountCents }],
      amountCents,
      allocationKind,
      source: 'month-confirmation',
      note: typeof params?.note === 'string' ? params.note.trim().slice(0, 160) : '',
      createdAt: ctx.now,
    });
  }

  for (const item of withdrawals) {
    const goal = next.goals.find((g) => g.id === item?.goalId);
    if (!goal) throw new Error('Objetivo do resgate não encontrado.');
    const amountCents = item?.amountCents;
    assertInt(amountCents, 'Valor do resgate');
    if (amountCents <= 0) throw new Error('O valor do resgate deve ser maior que zero.');
    const available = goalBalance(next, goal.id);
    if (available < amountCents) {
      throw new Error(`Saldo insuficiente de "${goal.name}" para resgate (disponível: ${formatBRL(available)}).`);
    }
    const drawn = drawFromGoal(next, goal.id, amountCents, date, rawCtx, {
      reason: 'goal_overage',
      note: `Resgate do mês ${month}`,
    });
    if (drawn !== amountCents) {
      throw new Error(`Não foi possível resgatar ${formatBRL(amountCents)} de "${goal.name}".`);
    }
  }

  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export { monthOfDate };
