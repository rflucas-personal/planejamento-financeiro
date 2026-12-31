// Ocorrências automáticas de compras parceladas e recorrências.
// São tratadas como gastos realizados do mês; excluir uma ocorrência grava
// uma exceção no modelo (parcela ou mês), sem apagar o compromisso.
import { addMonths, dateInMonth, lastDayOfMonth } from './month.js';

export function autoEntriesForMonth(state, month) {
  const entries = [];
  const cardsById = new Map((state.cards || []).map((card) => [card.id, card]));
  const actualEntries = state.entries || [];
  for (const purchase of state.purchases || []) {
    const forecastFrom = purchase.forecastFromMonth || purchase.firstInvoiceMonth;
    if (month < forecastFrom) continue;
    const skipped = new Set(Array.isArray(purchase.skippedInstallments) ? purchase.skippedInstallments : []);
    const card = cardsById.get(purchase.cardId);
    for (let n = 1; n <= purchase.installmentCount; n++) {
      const dueMonth = addMonths(purchase.firstInvoiceMonth, n - 1);
      if (dueMonth !== month) continue;
      if (skipped.has(n)) continue;
      if (actualEntries.some((entry) => entry.purchaseId === purchase.id && entry.installmentNumber === n)) continue;
      const day = Math.min(Math.max(1, card?.dueDay || lastDayOfMonth(month)), lastDayOfMonth(month));
      entries.push({
        id: `auto:purchase:${purchase.id}:${n}`,
        auto: true,
        autoKind: 'installment',
        date: dateInMonth(month, day),
        competenceMonth: month,
        description: `${purchase.description} (${n}/${purchase.installmentCount})`,
        amountCents: purchase.installmentAmounts[n - 1],
        method: 'card',
        cardId: purchase.cardId,
        categoryId: purchase.categoryId,
        purchaseId: purchase.id,
        installmentNumber: n,
        installmentTotal: purchase.installmentCount,
        recurringId: null,
        source: 'auto',
        reimbursable: false,
        debtorId: null,
        reserveUses: [],
        createdAt: `auto:${purchase.id}:${n}`,
        updatedAt: `auto:${purchase.id}:${n}`,
      });
    }
  }
  for (const recurring of state.recurring || []) {
    if (!recurring.active) continue;
    if (month < recurring.startMonth) continue;
    if (recurring.endMonth && month > recurring.endMonth) continue;
    if (Array.isArray(recurring.skippedMonths) && recurring.skippedMonths.includes(month)) continue;
    if (actualEntries.some((entry) => entry.recurringId === recurring.id && entry.competenceMonth === month)) continue;
    const day = Math.min(Math.max(1, recurring.day || 1), lastDayOfMonth(month));
    entries.push({
      id: `auto:recurring:${recurring.id}:${month}`,
      auto: true,
      autoKind: 'recurring',
      date: dateInMonth(month, day),
      competenceMonth: month,
      description: recurring.description,
      amountCents: recurring.amountCents,
      method: recurring.method,
      cardId: recurring.cardId || null,
      categoryId: recurring.categoryId,
      purchaseId: null,
      installmentNumber: null,
      installmentTotal: null,
      recurringId: recurring.id,
      source: 'auto',
      reimbursable: false,
      debtorId: null,
      reserveUses: [],
      createdAt: `auto:${recurring.id}:${month}`,
      updatedAt: `auto:${recurring.id}:${month}`,
    });
  }
  return entries;
}
