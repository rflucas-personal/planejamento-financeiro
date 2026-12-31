// Visões derivadas do estado. Somente leitura, sem relógio e sem efeitos.
import { METHOD_LABELS, categoryColor } from './model.js';
import { addMonths, dateInMonth, lastDayOfMonth, monthRange } from './month.js';
import { sumCents } from './money.js';
import { goalSummaries, assetSummaries, goalBalance } from './wealth.js';
import { resolvePlan } from './plan.js';
import { computeAllocations } from './allocations.js';

export function reservedAmount(entry) {
  if (!Array.isArray(entry.reserveUses)) return 0;
  return entry.reserveUses.reduce((acc, use) => acc + use.amountCents, 0);
}

/**
 * Previsões de um mês: parcelas de compras ainda não vinculadas e
 * recorrências ativas ainda não materializadas naquele mês.
 */
export function collectForecast(state, month) {
  const items = [];
  for (const purchase of state.purchases) {
    for (let n = 1; n <= purchase.installmentCount; n++) {
      const dueMonth = addMonths(purchase.firstInvoiceMonth, n - 1);
      if (dueMonth !== month) continue;
      if (month < (purchase.forecastFromMonth || purchase.firstInvoiceMonth)) continue;
      const linked = state.entries.some((e) => e.purchaseId === purchase.id && e.installmentNumber === n);
      if (linked) continue;
      const card = state.cards.find((c) => c.id === purchase.cardId);
      const day = Math.min(Math.max(1, card?.dueDay || lastDayOfMonth(month)), lastDayOfMonth(month));
      items.push({
        kind: 'installment',
        sourceId: `${purchase.id}:${n}`,
        purchaseId: purchase.id,
        installmentNumber: n,
        installmentTotal: purchase.installmentCount,
        description: `${purchase.description} (${n}/${purchase.installmentCount})`,
        amountCents: purchase.installmentAmounts[n - 1],
        categoryId: purchase.categoryId,
        cardId: purchase.cardId,
        cardName: card ? card.name : 'Cartão removido',
        method: 'card',
        date: dateInMonth(month, day),
      });
    }
  }
  for (const recurring of state.recurring) {
    if (!recurring.active) continue;
    if (month < recurring.startMonth) continue;
    if (recurring.endMonth && month > recurring.endMonth) continue;
    const linked = state.entries.some((e) => e.recurringId === recurring.id && e.competenceMonth === month);
    if (linked) continue;
    const card = state.cards.find((c) => c.id === recurring.cardId);
    const day = Math.min(Math.max(1, recurring.day || 1), lastDayOfMonth(month));
    items.push({
      kind: 'recurring',
      sourceId: recurring.id,
      recurringId: recurring.id,
      description: recurring.description,
      amountCents: recurring.amountCents,
      categoryId: recurring.categoryId,
      cardId: recurring.cardId || null,
      cardName: card ? card.name : null,
      method: recurring.method,
      date: dateInMonth(month, day),
    });
  }
  return items;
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

  const entriesMonth = state.entries.filter((e) => e.competenceMonth === month);
  const forecastItems = collectForecast(state, month);
  const forecastInstallmentsCents = sumCents(
    forecastItems.filter((i) => i.kind === 'installment').map((i) => i.amountCents),
  );
  const forecastRecurringCents = sumCents(
    forecastItems.filter((i) => i.kind === 'recurring').map((i) => i.amountCents),
  );
  const forecastTotalCents = forecastInstallmentsCents + forecastRecurringCents;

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
    const forecastForCategory = forecastItems.filter((i) => i.categoryId === category.id);
    const forecastCents = forecastForCategory.reduce((acc, i) => acc + i.amountCents, 0);
    if (budgetCents === 0 && salarySpentCents === 0 && reserveSpentCents === 0 && forecastCents === 0) continue;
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
      forecastCents,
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

  const projectedEntries = forecastItems
    .map((item) => {
      const category = categoriesById.get(item.categoryId);
      const card = item.cardId ? cardsById.get(item.cardId) : null;
      return {
        id: `forecast:${item.kind}:${item.sourceId}`,
        projected: true,
        date: item.date,
        competenceMonth: month,
        description: item.description,
        amountCents: item.amountCents,
        method: item.method,
        cardId: item.cardId || null,
        cardName: card ? card.name : (item.cardName || null),
        categoryId: item.categoryId,
        categoryName: category ? category.name : 'Categoria removida',
        categoryColor: category ? categoryColor(category) : '#7b8580',
        categoryGroup: category ? category.group : '',
        debtorName: null,
        methodLabel: METHOD_LABELS[item.method] || item.method,
        reservedCents: 0,
        salaryPartCents: 0,
        reimbursable: false,
        purchaseId: item.purchaseId || null,
        installmentNumber: item.installmentNumber || null,
        installmentTotal: item.installmentTotal || null,
        recurringId: item.recurringId || null,
        sourceId: item.sourceId,
        forecastKind: item.kind,
      };
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });

  const cardInvoices = state.cards
    .map((card) => {
      const cardEntries = entriesMonth.filter((e) => e.method === 'card' && e.cardId === card.id);
      const totalCents = cardEntries.reduce((acc, e) => acc + e.amountCents, 0);
      const reimbursableCents = cardEntries.filter((e) => e.reimbursable).reduce((acc, e) => acc + e.amountCents, 0);
      const domesticCents = totalCents - reimbursableCents;
      const forecastCents = forecastItems
        .filter((i) => i.cardId === card.id)
        .reduce((acc, i) => acc + i.amountCents, 0);
      return {
        cardId: card.id,
        name: card.name,
        totalCents,
        domesticCents,
        reimbursableCents,
        entryCount: cardEntries.length,
        forecastCents,
      };
    })
    .filter((inv) => inv.entryCount > 0 || inv.forecastCents > 0);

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
    forecastItems,
    forecastInstallmentsCents,
    forecastRecurringCents,
    forecastTotalCents,
    salarySpentTotalCents,
    reserveSpentTotalCents,
    domesticSpentTotalCents: salarySpentTotalCents + reserveSpentTotalCents,
    reimbursableTotalCents,
    contributionsMadeCents,
    destinationContributionsCents: allocations.destinationContributionsCents,
    nonDestinationContributionsCents: allocations.nonDestinationContributionsCents,
    withdrawalsMadeCents: allocations.withdrawalsMadeCents,
    planSourceMonth: resolved.sourceMonth,
    planInherited: resolved.inherited,
    entries,
    projectedEntries,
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
      forecastInstallmentsCents: m.forecastInstallmentsCents,
      forecastRecurringCents: m.forecastRecurringCents,
      forecastTotalCents: m.forecastTotalCents,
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
    let paidCents = 0;
    for (let n = 1; n <= purchase.installmentCount; n++) {
      if (linkedNumbers.has(n)) paidCents += purchase.installmentAmounts[n - 1];
    }
    return {
      ...purchase,
      cardName: cardsById.get(purchase.cardId)?.name || 'Cartão removido',
      categoryName: categoriesById.get(purchase.categoryId)?.name || 'Categoria removida',
      categoryColor: categoriesById.has(purchase.categoryId) ? categoryColor(categoriesById.get(purchase.categoryId)) : '#7b8580',
      linkedCount: linked.length,
      linkedNumbers: [...linkedNumbers].sort((a, b) => a - b),
      linkedCents: paidCents,
      remainingCount: purchase.installmentCount - linked.length,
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
