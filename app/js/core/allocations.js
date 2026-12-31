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
  const nettedTo = new Map();
  const nettedToKind = new Map();
  const goalsById = new Map(state.goals.map((goal) => [goal.id, goal]));
  let total = 0;
  let nettedTotal = 0;
  let nettedToDestination = 0;
  const destination = { emergency: 0, overflow: 0, other: 0 };
  for (const event of eventsForMonth(state, month)) {
    if (event.type === 'netting') {
      const amount = event.amountCents || 0;
      if (!event.toGoalId || !event.fromGoalId) continue;
      nettedTo.set(event.toGoalId, (nettedTo.get(event.toGoalId) || 0) + amount);
      const kind = event.allocationKind === 'emergency' || event.allocationKind === 'overflow'
        ? event.allocationKind
        : 'plan';
      const key = `${event.toGoalId}|${kind}`;
      nettedToKind.set(key, (nettedToKind.get(key) || 0) + amount);
      const target = goalsById.get(event.toGoalId);
      if (kind !== 'plan' || (target && target.mode === 'leftover')) nettedToDestination += amount;
      nettedTotal += amount;
      continue;
    }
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
  return { byGoal, nettedTo, nettedToKind, total, nettedTotal, nettedToDestination, destination };
}

function withdrawalMap(state, month) {
  const byGoal = new Map();
  const nettedFrom = new Map();
  let total = 0;
  let reserveSpend = 0;
  let nettedTotal = 0;
  for (const event of eventsForMonth(state, month)) {
    if (event.type === 'netting') {
      const amount = event.amountCents || 0;
      if (!event.fromGoalId || !event.toGoalId) continue;
      nettedFrom.set(event.fromGoalId, (nettedFrom.get(event.fromGoalId) || 0) + amount);
      nettedTotal += amount;
      continue;
    }
    if (event.type !== 'withdrawal') continue;
    total += event.amountCents || 0;
    if (event.reason === 'reserve_spend') reserveSpend += event.amountCents || 0;
    if (event.goalId) byGoal.set(event.goalId, (byGoal.get(event.goalId) || 0) + (event.amountCents || 0));
  }
  return { byGoal, nettedFrom, total, reserveSpend, nettedTotal, availableToCash: total - reserveSpend };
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
    const nettedInCents = contrib.nettedTo.get(goal.id) || 0;
    // A compensação só abate a pendência do mesmo tipo: transbordo compensado
    // não quita o aporte planejado do mesmo objetivo.
    const nettedInPlanCents = contrib.nettedToKind.get(`${goal.id}|plan`) || 0;
    const nettedInOverflowCents = contrib.nettedToKind.get(`${goal.id}|overflow`) || 0;
    const confirmedWithdrawalCents = withdraw.byGoal.get(goal.id) || 0;
    const nettedOutCents = withdraw.nettedFrom.get(goal.id) || 0;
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
      const remainingContribution = Math.max(rawContributionCents - confirmedContributionCents - nettedInPlanCents, 0);
      pendingContributionCents = roomCents === null ? remainingContribution : Math.min(remainingContribution, roomCents);
      const remainingWithdrawal = Math.max(rawWithdrawalCents - confirmedWithdrawalCents - nettedOutCents, 0);
      pendingWithdrawalCents = Math.min(remainingWithdrawal, balanceCents);
      uncoveredCents = Math.max(remainingWithdrawal - pendingWithdrawalCents, 0);
      plannedContributionCents = 0;
    } else if (mode === 'fixed' || mode === 'manual') {
      rawContributionCents = plannedFixedEffective;
      pendingContributionCents = Math.max(plannedFixedEffective - confirmedContributionCents - nettedInPlanCents, 0);
    }

    // Compensação que ficou acima do que o mês justifica (o mês mudou depois de
    // aplicar). Não vira pendência nova: é sinalizada para o usuário revisar.
    const nettedOverOutCents = Math.max(nettedOutCents - rawWithdrawalCents, 0);
    const nettedOverInCents = mode === 'leftover' ? 0 : Math.max(nettedInCents - rawContributionCents, 0);
    const nettedOverCents = nettedOverOutCents + nettedOverInCents;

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
      nettedInCents,
      nettedInPlanCents,
      nettedInOverflowCents,
      confirmedWithdrawalCents,
      nettedOutCents,
      nettedOverOutCents,
      nettedOverInCents,
      nettedOverCents,
      pendingContributionCents,
      pendingWithdrawalCents,
      pendingOverflowContributionCents: 0,
      pendingOverflowBlockedCents: 0,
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
  let blockedOverflowCents = 0;

  for (const row of rows.filter((item) => item.mode === 'leftover')) {
    const room = row.capCents > 0 ? Math.max(row.capCents - row.balanceCents, 0) : null;
    const pending = Math.min(Math.max(projectedCashCents, 0), room === null ? Infinity : room);
    row.rawContributionCents = pending;
    row.pendingContributionCents = pending;
    pendingEmergencyCents += pending;
    projectedCashCents -= pending;
    if (projectedCashCents > 0 && row.overflowGoalId) {
      const target = rows.find((item) => item.id === row.overflowGoalId);
      if (target) {
        const already = target.pendingOverflowContributionCents || 0;
        // O transbordo respeita o espaço do objetivo de destino: o que não cabe
        // fica no caixa do mês em vez de estourar o teto na hora de aplicar.
        const targetRoom = target.capCents > 0
          ? Math.max(target.capCents - target.balanceCents - target.pendingContributionCents - already, 0)
          : Infinity;
        const applied = Math.min(projectedCashCents, targetRoom);
        const blocked = projectedCashCents - applied;
        target.pendingOverflowContributionCents = already + applied;
        target.pendingOverflowBlockedCents = (target.pendingOverflowBlockedCents || 0) + blocked;
        pendingOverflowCents += applied;
        blockedOverflowCents += blocked;
        projectedCashCents -= applied;
      }
    }
  }

  const realizedLeftoverGeneratedCents = receivedIncomeTotalCents
    + withdraw.availableToCash
    + pendingWithdrawalTotalCents
    - salarySpentCents
    - contrib.destination.other
    - nonLeftoverPendingContribCents
    // Resgates compensados para a sobra/transbordo continuam sendo sobra gerada:
    // a compensação não movimenta caixa, então não pode encolher a sobra realizada.
    + contrib.nettedToDestination;
  const destinationConfirmedCents = contrib.destination.emergency + contrib.destination.overflow;
  const nettedOverCents = rows.reduce((acc, row) => acc + row.nettedOverCents, 0);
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
    nettedCents: contrib.nettedTotal,
    nettedToDestinationCents: contrib.nettedToDestination,
    nettedOverCents,
    salarySpentTotalCents: salarySpentCents,
    realizedLeftoverGeneratedCents,
    unallocatedCashCents: unallocatedCashBeforePendingCents,
    projectedCashCents,
    faltaCents,
    pendingEmergencyCents,
    pendingOverflowCents,
    blockedOverflowCents,
    plannedFixedTotalCents,
  };
}

/** Trecho comum de um aporte real (confirmação manual ou estratégia). */
function applyContributionItem(next, item, { month, date, ctx, source = 'month-confirmation', note = '' }) {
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
    source,
    note: note || '',
    createdAt: ctx.now,
  });
}

/** Trecho comum de um resgate real do mês. */
function applyWithdrawalItem(next, item, { month, date, rawCtx, reason = 'goal_overage', note = '' }) {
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
    reason,
    note: note || `Resgate do mês ${month}`,
  });
  if (drawn !== amountCents) {
    throw new Error(`Não foi possível resgatar ${formatBRL(amountCents)} de "${goal.name}".`);
  }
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
  const note = typeof params?.note === 'string' ? params.note.trim().slice(0, 160) : '';
  for (const item of contributions) {
    applyContributionItem(next, item, { month, date, ctx, source: 'month-confirmation', note });
  }
  for (const item of withdrawals) {
    applyWithdrawalItem(next, item, { month, date, rawCtx });
  }
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

/**
 * Calcula a melhor compensação do mês sem alterar o estado: casar resgates
 * pendentes com aportes pendentes movendo só a alocação virtual dentro do
 * mesmo investimento. Devolve as realocações virtuais e o que sobra de real.
 */
export function planMonthStrategy(state, month) {
  assertMonth(month);
  const allocations = computeAllocations(state, month);
  const pendingContribItems = [];
  allocations.rows.forEach((row, index) => {
    if (row.pendingContributionCents > 0) {
      pendingContribItems.push({
        goalId: row.id,
        goalName: row.name,
        amountCents: row.pendingContributionCents,
        allocationKind: row.mode === 'leftover' ? 'emergency' : 'plan',
        order: index * 2,
      });
    }
    if (row.pendingOverflowContributionCents > 0) {
      pendingContribItems.push({
        goalId: row.id,
        goalName: row.name,
        amountCents: row.pendingOverflowContributionCents,
        allocationKind: 'overflow',
        order: index * 2 + 1,
      });
    }
  });

  const pendingWithdrawItems = allocations.rows
    .filter((row) => row.pendingWithdrawalCents > 0)
    .map((row, index) => ({
      goalId: row.id,
      goalName: row.name,
      amountCents: row.pendingWithdrawalCents,
      remaining: row.pendingWithdrawalCents,
      order: index,
      assets: state.assets.map((asset) => {
        const position = state.positions.find((p) => p.assetId === asset.id && p.goalId === row.id && p.amountCents > 0);
        return position
          ? { assetId: asset.id, assetName: asset.name, remaining: position.amountCents }
          : null;
      }).filter(Boolean),
    }));

  const capLeft = new Map();
  for (const goal of state.goals) {
    const capCents = goalCapCents(goal);
    capLeft.set(goal.id, capCents > 0 ? Math.max(capCents - goalBalance(state, goal.id), 0) : Infinity);
  }

  const demands = pendingContribItems
    .map((item) => ({ ...item, key: `${item.goalId}|${item.allocationKind}`, remaining: item.amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents || a.order - b.order);
  const moves = [];

  for (const demand of demands) {
    while (demand.remaining > 0) {
      const room = capLeft.get(demand.goalId);
      if (room !== undefined && room <= 0) break;
      const candidates = pendingWithdrawItems
        .filter((supply) => supply.goalId !== demand.goalId
          && supply.remaining > 0
          && supply.assets.some((item) => item.remaining > 0))
        .sort((a, b) => b.remaining - a.remaining || a.order - b.order);
      if (candidates.length === 0) break;
      const supply = candidates[0];
      const assetsAvailable = supply.assets
        .filter((item) => item.remaining > 0)
        .sort((a, b) => b.remaining - a.remaining);
      const asset = assetsAvailable[0];
      const amount = Math.min(
        demand.remaining,
        supply.remaining,
        asset.remaining,
        room === undefined ? Infinity : room,
      );
      if (!Number.isSafeInteger(amount) || amount <= 0) break;
      const existing = moves.find((move) => move.assetId === asset.assetId
        && move.fromGoalId === supply.goalId
        && move.toGoalId === demand.goalId
        && move.allocationKind === demand.allocationKind);
      if (existing) existing.amountCents += amount;
      else {
        moves.push({
          assetId: asset.assetId,
          assetName: asset.assetName,
          fromGoalId: supply.goalId,
          fromGoalName: supply.goalName,
          toGoalId: demand.goalId,
          toGoalName: demand.goalName,
          amountCents: amount,
          allocationKind: demand.allocationKind,
        });
      }
      demand.remaining -= amount;
      supply.remaining -= amount;
      asset.remaining -= amount;
      if (room !== undefined && room !== Infinity) capLeft.set(demand.goalId, room - amount);
    }
  }

  const nettedByDemand = new Map();
  const nettedBySupply = new Map();
  for (const move of moves) {
    const demandKey = `${move.toGoalId}|${move.allocationKind}`;
    nettedByDemand.set(demandKey, (nettedByDemand.get(demandKey) || 0) + move.amountCents);
    nettedBySupply.set(move.fromGoalId, (nettedBySupply.get(move.fromGoalId) || 0) + move.amountCents);
  }
  const residualContributions = pendingContribItems
    .map((item) => ({
      goalId: item.goalId,
      goalName: item.goalName,
      allocationKind: item.allocationKind,
      amountCents: item.amountCents - (nettedByDemand.get(`${item.goalId}|${item.allocationKind}`) || 0),
    }))
    .filter((item) => item.amountCents > 0);
  const residualWithdrawals = pendingWithdrawItems
    .map((item) => ({
      goalId: item.goalId,
      goalName: item.goalName,
      amountCents: item.amountCents - (nettedBySupply.get(item.goalId) || 0),
    }))
    .filter((item) => item.amountCents > 0);

  const sum = (items) => items.reduce((acc, item) => acc + item.amountCents, 0);
  const pendingContributionsCents = sum(pendingContribItems);
  const pendingWithdrawalsCents = sum(pendingWithdrawItems);
  const nettedCents = sum(moves);
  return {
    month,
    moves,
    residualContributions,
    residualWithdrawals,
    totals: {
      pendingContributionsCents,
      pendingWithdrawalsCents,
      nettedCents,
      residualContributionsCents: sum(residualContributions),
      residualWithdrawalsCents: sum(residualWithdrawals),
    },
    hasPending: pendingContributionsCents > 0 || pendingWithdrawalsCents > 0,
  };
}

/**
 * Aplica a melhor estratégia do mês em uma única gravação: compensações
 * virtuais (sem mudar saldos dos investimentos) e o que restar de aportes
 * e resgates reais.
 */
export function applyMonthStrategy(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const month = assertMonth(params?.month, 'Mês');
  const strategy = planMonthStrategy(state, month);
  const { moves, residualContributions, residualWithdrawals } = strategy;
  const onlyNetting = params?.onlyNetting === true;
  if (onlyNetting && moves.length === 0) {
    throw new Error('Não há compensação virtual para aplicar neste mês.');
  }
  if (moves.length === 0 && residualContributions.length === 0 && residualWithdrawals.length === 0) {
    throw new Error('Nenhum movimento de reserva pendente neste mês.');
  }
  const next = clone(state);
  const date = endOfMonthDate(month);
  const note = typeof params?.note === 'string' ? params.note.trim().slice(0, 160) : '';

  for (const move of moves) {
    const asset = next.assets.find((a) => a.id === move.assetId);
    if (!asset) throw new Error('Investimento da compensação não encontrado.');
    const target = next.goals.find((g) => g.id === move.toGoalId);
    if (!target) throw new Error('Objetivo de destino da compensação não encontrado.');
    const capCents = goalCapCents(target);
    if (capCents > 0 && goalBalance(next, target.id) + move.amountCents > capCents) {
      throw new Error(`A compensação excede o teto de "${target.name}".`);
    }
    const fromPosition = next.positions.find((p) => p.assetId === asset.id && p.goalId === move.fromGoalId);
    if (!fromPosition || fromPosition.amountCents < move.amountCents) {
      throw new Error('Saldo insuficiente na origem da compensação.');
    }
    fromPosition.amountCents -= move.amountCents;
    if (fromPosition.amountCents === 0) next.positions.splice(next.positions.indexOf(fromPosition), 1);
    const toPosition = next.positions.find((p) => p.assetId === asset.id && p.goalId === move.toGoalId);
    if (toPosition) toPosition.amountCents += move.amountCents;
    else {
      next.positions.push({
        id: ctx.newId('pos'),
        assetId: asset.id,
        goalId: move.toGoalId,
        amountCents: move.amountCents,
      });
    }
    next.events.push({
      id: ctx.newId('evt'),
      type: 'netting',
      date,
      month,
      assetId: asset.id,
      fromGoalId: move.fromGoalId,
      toGoalId: move.toGoalId,
      amountCents: move.amountCents,
      allocationKind: move.allocationKind || 'plan',
      note: note || 'Compensação virtual do mês',
      source: 'month-strategy',
      createdAt: ctx.now,
    });
  }

  // `onlyNetting` aplica só as realocações virtuais e deixa os movimentos reais
  // pendentes para uma confirmação posterior.
  if (!onlyNetting) {
    if (residualContributions.length > 0) {
      const asset = next.assets.find((a) => a.id === params?.assetId);
      if (!asset) throw new Error('Escolha um investimento de destino existente para os aportes restantes.');
      for (const item of residualContributions) {
        applyContributionItem(next, {
          goalId: item.goalId,
          assetId: asset.id,
          amountCents: item.amountCents,
          allocationKind: item.allocationKind,
        }, { month, date, ctx, source: 'month-strategy', note });
      }
    }
    for (const item of residualWithdrawals) {
      applyWithdrawalItem(next, item, { month, date, rawCtx });
    }
  }

  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export { monthOfDate };
