// Visões derivadas do estado. Somente leitura, sem relógio e sem efeitos.
import { METHOD_LABELS, categoryColor } from './model.js';
import { addMonths, dateInMonth, lastDayOfMonth, monthRange } from './month.js';
import { sumCents } from './money.js';
import { goalSummaries, assetSummaries, goalBalance } from './wealth.js';
import { resolvePlan } from './plan.js';
import { computeAllocations } from './allocations.js';
import { autoEntriesForMonth } from './occurrences.js';

export function reservedAmount(entry) {
  if (!Array.isArray(entry.reserveUses)) return 0;
  return entry.reserveUses.reduce((acc, use) => acc + use.amountCents, 0);
}

export function computeMonth(state, month) {
  const resolved = resolvePlan(state, month);
  const plan = resolved.plan;
  const categoriesById = new Map(state.categories.map((c) => [c.id, c]));
  const cardsById = new Map(state.cards.map((c) => [c.id, c]));
  const goalsById = new Map(state.goals.map((g) => [g.id, g]));
  const debtorsById = new Map(state.debtors.map((d) => [d.id, d]));
  const allocations = computeAllocations(state, month);

  const incomes = (plan.incomes || []).map((i) => ({ ...i }));
  const incomeTotalCents = sumCents(incomes.map((i) => i.amountCents));

  const actualEntriesMonth = state.entries.filter((e) => e.competenceMonth === month);
  const autoRawEntries = autoEntriesForMonth(state, month);
  const entriesMonth = [...actualEntriesMonth, ...autoRawEntries];
  const autoByCategory = new Map();
  for (const entry of autoRawEntries) {
    autoByCategory.set(entry.categoryId, (autoByCategory.get(entry.categoryId) || 0) + entry.amountCents);
  }
  const autoInstallmentsCents = sumCents(autoRawEntries.filter((e) => e.autoKind === 'installment').map((e) => e.amountCents));
  const autoRecurringCents = sumCents(autoRawEntries.filter((e) => e.autoKind === 'recurring').map((e) => e.amountCents));
  const autoTotalCents = autoInstallmentsCents + autoRecurringCents;

  const budgetRows = [];
  for (const category of state.categories) {
    const budgetCents = plan.budgets?.[category.id] || 0;
    const entriesForCategory = entriesMonth.filter((e) => e.categoryId === category.id && !e.reimbursable);
    let salarySpentCents = 0;
    let reserveSpentCents = 0;
    for (const entry of entriesForCategory) {
      const reserved = reservedAmount(entry);
      salarySpentCents += entry.amountCents - reserved;
      reserveSpentCents += reserved;
    }
    if (budgetCents === 0 && salarySpentCents === 0 && reserveSpentCents === 0) continue;
    const remainingCents = budgetCents - salarySpentCents;
    const excessCents = budgetCents > 0 ? Math.max(salarySpentCents - budgetCents, 0) : 0;
    const linkedGoal = category.goalId ? goalsById.get(category.goalId) : null;
    budgetRows.push({
      categoryId: category.id,
      name: category.name,
      group: category.group,
      categoryColor: categoryColor(category),
      goalId: linkedGoal ? linkedGoal.id : null,
      goalName: linkedGoal ? linkedGoal.name : 'Sem objetivo',
      budgetCents,
      salarySpentCents,
      reserveSpentCents,
      totalSpentCents: salarySpentCents + reserveSpentCents,
      remainingCents,
      autoCents: autoByCategory.get(category.id) || 0,
      excessCents,
      overBudget: excessCents > 0,
      progress: budgetCents > 0 ? Math.max(salarySpentCents, 0) / budgetCents : 0,
    });
  }
  const budgetsTotalCents = sumCents(budgetRows.map((r) => r.budgetCents));

  const contributionRows = [];
  let effectiveContributionsCents = 0;
  for (const goal of state.goals) {
    const mode = goal.mode || 'manual';
    const plannedRawCents = mode === 'manual' || mode === 'fixed' ? (plan.contributions?.[goal.id] || 0) : 0;
    if (plannedRawCents <= 0) continue;
    const balance = goalBalance(state, goal.id);
    const capCents = Number.isSafeInteger(goal.capCents) ? goal.capCents : (goal.targetCents || 0);
    const missingCap = capCents > 0 ? Math.max(capCents - balance, 0) : null;
    const plannedEffectiveCents = missingCap === null ? plannedRawCents : Math.min(plannedRawCents, missingCap);
    effectiveContributionsCents += plannedEffectiveCents;
    const targetCents = goal.targetCents || 0;
    contributionRows.push({
      goalId: goal.id,
      name: goal.name,
      plannedRawCents,
      plannedEffectiveCents,
      balanceCents: balance,
      targetCents,
      missingCents: targetCents > 0 ? Math.max(targetCents - balance, 0) : null,
      reached: targetCents > 0 && balance >= targetCents,
      capReached: capCents > 0 && balance >= capCents,
    });
  }
  const plannedLeftoverCents = incomeTotalCents - budgetsTotalCents - effectiveContributionsCents;
  const leftoverGoal = allocations.rows.find((row) => row.mode === 'leftover') || null;
  const leftoverRoom = leftoverGoal
    ? (leftoverGoal.capCents > 0 ? Math.max(leftoverGoal.capCents - leftoverGoal.balanceCents, 0) : null)
    : null;
  const plannedEmergencyCents = leftoverGoal
    ? Math.min(Math.max(plannedLeftoverCents, 0), leftoverRoom === null ? Infinity : leftoverRoom)
    : 0;
  const plannedOverflowCents = leftoverGoal?.overflowGoalId
    ? Math.max(plannedLeftoverCents - plannedEmergencyCents, 0)
    : 0;

  let salarySpentTotalCents = 0;
  let reserveSpentTotalCents = 0;
  let reimbursableTotalCents = 0;
  for (const entry of entriesMonth) {
    if (entry.reimbursable) {
      reimbursableTotalCents += entry.amountCents;
    } else {
      const reserved = reservedAmount(entry);
      salarySpentTotalCents += entry.amountCents - reserved;
      reserveSpentTotalCents += reserved;
    }
  }
  const contributionsMadeCents = allocations.contributionsMadeCents;

  const entries = entriesMonth
    .map((entry) => {
      const category = categoriesById.get(entry.categoryId);
      const card = entry.cardId ? cardsById.get(entry.cardId) : null;
      const debtor = entry.debtorId ? debtorsById.get(entry.debtorId) : null;
      const reserved = reservedAmount(entry);
      return {
        ...entry,
        auto: entry.auto === true,
        categoryName: category ? category.name : 'Categoria removida',
        categoryColor: category ? categoryColor(category) : '#7b8580',
        categoryGroup: category ? category.group : '',
        cardName: card ? card.name : null,
        debtorName: debtor ? debtor.name : null,
        methodLabel: METHOD_LABELS[entry.method] || entry.method,
        reservedCents: reserved,
        salaryPartCents: entry.reimbursable ? 0 : entry.amountCents - reserved,
      };
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });

  const cardInvoices = state.cards
    .map((card) => {
      const cardEntries = entriesMonth.filter((e) => e.method === 'card' && e.cardId === card.id);
      const totalCents = cardEntries.reduce((acc, e) => acc + e.amountCents, 0);
      const reimbursableCents = cardEntries.filter((e) => e.reimbursable).reduce((acc, e) => acc + e.amountCents, 0);
      const domesticCents = totalCents - reimbursableCents;
      return {
        cardId: card.id,
        name: card.name,
        totalCents,
        domesticCents,
        reimbursableCents,
        entryCount: cardEntries.length,
      };
    })
    .filter((inv) => inv.entryCount > 0);

  return {
    month,
    incomes,
    incomeTotalCents,
    receivedIncomeTotalCents: allocations.receivedIncomeTotalCents,
    receivedIncomes: allocations.receivedIncomes,
    budgetRows,
    budgetsTotalCents,
    contributionRows,
    effectiveContributionsCents,
    plannedLeftoverCents,
    plannedEmergencyCents,
    plannedOverflowCents,
    realizedLeftoverCents: allocations.realizedLeftoverGeneratedCents,
    unallocatedCashCents: allocations.unallocatedCashCents,
    faltaCents: allocations.faltaCents,
    pendingEmergencyCents: allocations.pendingEmergencyCents,
    pendingOverflowCents: allocations.pendingOverflowCents,
    goalRows: allocations.rows,
    autoInstallmentsCents,
    autoRecurringCents,
    autoTotalCents,
    salarySpentTotalCents,
    reserveSpentTotalCents,
    domesticSpentTotalCents: salarySpentTotalCents + reserveSpentTotalCents,
    reimbursableTotalCents,
    contributionsMadeCents,
    destinationContributionsCents: allocations.destinationContributionsCents,
    nonDestinationContributionsCents: allocations.nonDestinationContributionsCents,
    withdrawalsMadeCents: allocations.withdrawalsMadeCents,
    nettedCents: allocations.nettedCents,
    nettedToDestinationCents: allocations.nettedToDestinationCents,
    nettedOverCents: allocations.nettedOverCents,
    blockedOverflowCents: allocations.blockedOverflowCents,
    planSourceMonth: resolved.sourceMonth,
    planInherited: resolved.inherited,
    entries,
    cardInvoices,
    goalsById: [...goalsById.values()],
  };
}

export function projectionRows(state, startMonth, count = 6) {
  return monthRange(startMonth, count).map((month) => {
    const m = computeMonth(state, month);
    return {
      month,
      incomeTotalCents: m.incomeTotalCents,
      budgetsTotalCents: m.budgetsTotalCents,
      effectiveContributionsCents: m.effectiveContributionsCents,
      plannedLeftoverCents: m.plannedLeftoverCents,
      installmentAutoCents: m.autoInstallmentsCents,
      recurringAutoCents: m.autoRecurringCents,
      autoTotalCents: m.autoTotalCents,
      domesticSpentTotalCents: m.domesticSpentTotalCents,
      salarySpentCents: m.salarySpentTotalCents,
      contributionsMadeCents: m.contributionsMadeCents,
    };
  });
}

export function receivableSummaries(state) {
  const entriesById = new Map(state.entries.map((e) => [e.id, e]));
  const debtorsById = new Map(state.debtors.map((d) => [d.id, d]));
  return state.receivables
    .map((r) => {
      const entry = entriesById.get(r.entryId);
      const debtor = debtorsById.get(r.debtorId);
      return {
        ...r,
        description: entry ? entry.description : 'Lançamento removido',
        date: entry ? entry.date : '',
        competenceMonth: entry ? entry.competenceMonth : '',
        debtorName: debtor ? debtor.name : 'Devedor removido',
        status: r.settled ? 'recebido' : 'aberto',
      };
    })
    .sort((a, b) => {
      if (a.settled !== b.settled) return a.settled ? 1 : -1;
      return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
    });
}

export function purchaseSummaries(state) {
  const cardsById = new Map(state.cards.map((c) => [c.id, c]));
  const categoriesById = new Map(state.categories.map((c) => [c.id, c]));
  return state.purchases.map((purchase) => {
    const linked = state.entries.filter((e) => e.purchaseId === purchase.id);
    const linkedNumbers = new Set(linked.map((e) => e.installmentNumber));
    const skippedNumbers = [...new Set(
      (Array.isArray(purchase.skippedInstallments) ? purchase.skippedInstallments : [])
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= purchase.installmentCount),
    )].sort((a, b) => a - b);
    const skippedSet = new Set(skippedNumbers);
    const forecastFrom = purchase.forecastFromMonth || purchase.firstInvoiceMonth;
    let paidCents = 0;
    let autoCount = 0;
    for (let n = 1; n <= purchase.installmentCount; n++) {
      if (linkedNumbers.has(n)) {
        paidCents += purchase.installmentAmounts[n - 1];
        continue;
      }
      if (skippedSet.has(n)) continue;
      const dueMonth = addMonths(purchase.firstInvoiceMonth, n - 1);
      if (dueMonth < forecastFrom) continue;
      autoCount++;
    }
    return {
      ...purchase,
      cardName: cardsById.get(purchase.cardId)?.name || 'Cartão removido',
      categoryName: categoriesById.get(purchase.categoryId)?.name || 'Categoria removida',
      categoryColor: categoriesById.has(purchase.categoryId) ? categoryColor(categoriesById.get(purchase.categoryId)) : '#7b8580',
      linkedCount: linked.length,
      linkedNumbers: [...linkedNumbers].sort((a, b) => a - b),
      linkedCents: paidCents,
      skippedNumbers,
      skippedCount: skippedNumbers.length,
      autoCount,
      consideredCount: linked.length + autoCount,
      remainingCount: autoCount,
    };
  });
}

export function recurringSummaries(state) {
  const cardsById = new Map(state.cards.map((c) => [c.id, c]));
  const categoriesById = new Map(state.categories.map((c) => [c.id, c]));
  return state.recurring.map((r) => ({
    ...r,
    cardName: r.cardId ? cardsById.get(r.cardId)?.name || 'Cartão removido' : null,
    categoryName: categoriesById.get(r.categoryId)?.name || 'Categoria removida',
    categoryColor: categoriesById.has(r.categoryId) ? categoryColor(categoriesById.get(r.categoryId)) : '#7b8580',
    methodLabel: METHOD_LABELS[r.method] || r.method,
  }));
}

export { goalSummaries, assetSummaries };
