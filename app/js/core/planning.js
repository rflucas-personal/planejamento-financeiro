// Planejamento mensal, categorias, cartões, regras, recorrências, compras,
// lançamentos e recebíveis. Todas as funções retornam um novo estado.
import {
  clone,
  normalizeText,
  normalizeDescriptionForMatch,
  PAYMENT_METHODS,
  categoryColor,
  nextCategoryColor,
  normalizeCategoryColor,
} from './model.js';
import { assertDate, assertMonth, isValidMonth, monthOfDate, addMonths, monthLabel } from './month.js';
import { assertInt, allocateProportional, formatBRL } from './money.js';
import { drawFromGoal } from './wealth.js';
import { hasExplicitPlan, materializePlan, resolvePlan } from './plan.js';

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

function requireText(value, label, max = 120) {
  if (typeof value !== 'string') throw new Error(`${label} é obrigatório.`);
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text) throw new Error(`${label} é obrigatório.`);
  if (text.length > max) throw new Error(`${label} deve ter no máximo ${max} caracteres.`);
  return text;
}

function optionalText(value, max = 200) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

function optionalDay(value, label) {
  if (value === undefined || value === null || value === '') return null;
  assertInt(value, label);
  if (value < 1 || value > 31) throw new Error(`${label} deve ficar entre 1 e 31.`);
  return value;
}

function touch(next, ctx) {
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

// ---------------------------------------------------------------- categorias

export function addCategory(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const name = requireText(params?.name, 'Nome da categoria', 60);
  const group = requireText(params?.group || 'Outros', 'Grupo', 60);
  if (state.categories.some((c) => normalizeText(c.name) === normalizeText(name))) {
    throw new Error('Já existe uma categoria com esse nome.');
  }
  const hasColorInput = params?.color !== undefined && params?.color !== null && String(params.color).trim() !== '';
  const color = hasColorInput ? normalizeCategoryColor(params.color) : nextCategoryColor(state.categories);
  if (!color) throw new Error('Cor inválida. Use o formato hexadecimal, por exemplo #1f5c4a.');
  const goalId = params?.goalId ? String(params.goalId) : null;
  if (goalId && !state.goals.some((g) => g.id === goalId)) throw new Error('Objetivo da categoria não encontrado.');
  const next = clone(state);
  next.categories.push({ id: ctx.newId('cat'), name, group, color, goalId });
  return touch(next, ctx);
}

export function updateCategory(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const category = next.categories.find((c) => c.id === params?.id);
  if (!category) throw new Error('Categoria não encontrada.');
  const name = requireText(params?.name, 'Nome da categoria', 60);
  const group = requireText(params?.group || 'Outros', 'Grupo', 60);
  if (next.categories.some((c) => c.id !== category.id && normalizeText(c.name) === normalizeText(name))) {
    throw new Error('Já existe uma categoria com esse nome.');
  }
  const hasColorInput = params?.color !== undefined && params?.color !== null && String(params.color).trim() !== '';
  const color = hasColorInput ? normalizeCategoryColor(params.color) : categoryColor(category, next.categories.indexOf(category));
  if (!color) throw new Error('Cor inválida. Use o formato hexadecimal, por exemplo #1f5c4a.');
  let goalId = category.goalId || null;
  if (params?.goalId !== undefined) {
    goalId = params.goalId ? String(params.goalId) : null;
    if (goalId && !next.goals.some((g) => g.id === goalId)) throw new Error('Objetivo da categoria não encontrado.');
  }
  category.name = name;
  category.group = group;
  category.color = color;
  category.goalId = goalId;
  return touch(next, ctx);
}

export function removeCategory(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const category = state.categories.find((c) => c.id === params?.id);
  if (!category) throw new Error('Categoria não encontrada.');
  if (state.categories.length <= 1) throw new Error('Mantenha ao menos uma categoria.');
  const inUse =
    state.entries.some((e) => e.categoryId === category.id) ||
    state.recurring.some((r) => r.categoryId === category.id) ||
    state.purchases.some((p) => p.categoryId === category.id) ||
    state.rules.some((r) => r.categoryId === category.id) ||
    Object.values(state.plans).some((p) => p.budgets && p.budgets[category.id] > 0);
  if (inUse) throw new Error('Esta categoria está em uso em lançamentos, compras, recorrências, regras ou orçamentos.');
  const next = clone(state);
  next.categories = next.categories.filter((c) => c.id !== category.id);
  return touch(next, ctx);
}

// ------------------------------------------------------------------- cartões

export function addCard(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const name = requireText(params?.name, 'Nome do cartão', 60);
  if (state.cards.some((c) => normalizeText(c.name) === normalizeText(name))) {
    throw new Error('Já existe um cartão com esse nome.');
  }
  const next = clone(state);
  next.cards.push({
    id: ctx.newId('card'),
    name,
    closingDay: optionalDay(params?.closingDay, 'Dia de fechamento'),
    dueDay: optionalDay(params?.dueDay, 'Dia de vencimento'),
    createdAt: ctx.now,
  });
  return touch(next, ctx);
}

export function removeCard(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const card = state.cards.find((c) => c.id === params?.id);
  if (!card) throw new Error('Cartão não encontrado.');
  const inUse =
    state.entries.some((e) => e.cardId === card.id) ||
    state.purchases.some((p) => p.cardId === card.id) ||
    state.recurring.some((r) => r.cardId === card.id) ||
    state.importBatches.some((b) => b.cardId === card.id);
  if (inUse) throw new Error('Este cartão está em uso em lançamentos, compras, recorrências ou importações.');
  const next = clone(state);
  next.cards = next.cards.filter((c) => c.id !== card.id);
  return touch(next, ctx);
}

// ----------------------------------------------------------------- devedores

export function addDebtor(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const name = requireText(params?.name, 'Nome do devedor', 80);
  if (state.debtors.some((d) => normalizeText(d.name) === normalizeText(name))) {
    throw new Error('Já existe um devedor com esse nome.');
  }
  const next = clone(state);
  next.debtors.push({ id: ctx.newId('debtor'), name, note: optionalText(params?.note, 160), createdAt: ctx.now });
  return touch(next, ctx);
}

export function removeDebtor(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const debtor = state.debtors.find((d) => d.id === params?.id);
  if (!debtor) throw new Error('Devedor não encontrado.');
  if (state.entries.some((e) => e.debtorId === debtor.id) || state.receivables.some((r) => r.debtorId === debtor.id)) {
    throw new Error('Este devedor tem lançamentos ou recebíveis vinculados.');
  }
  const next = clone(state);
  next.debtors = next.debtors.filter((d) => d.id !== debtor.id);
  return touch(next, ctx);
}

// -------------------------------------------------------------------- regras

export function addRule(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const pattern = requireText(params?.pattern, 'Padrão da regra', 80);
  const patternNormalized = normalizeText(pattern);
  if (!patternNormalized) throw new Error('O padrão da regra precisa ter letras ou números.');
  const category = state.categories.find((c) => c.id === params?.categoryId);
  if (!category) throw new Error('Escolha uma categoria para a regra.');
  if (state.rules.some((r) => r.patternNormalized === patternNormalized)) {
    throw new Error('Já existe uma regra com esse padrão.');
  }
  const next = clone(state);
  next.rules.push({
    id: ctx.newId('rule'),
    pattern,
    patternNormalized,
    categoryId: category.id,
    createdAt: ctx.now,
  });
  return touch(next, ctx);
}

export function removeRule(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  if (!state.rules.some((r) => r.id === params?.id)) throw new Error('Regra não encontrada.');
  const next = clone(state);
  next.rules = next.rules.filter((r) => r.id !== params?.id);
  return touch(next, ctx);
}

/** Regra vencedora: padrão mais longo contido na descrição; empate pela ordem de criação. */
export function matchRule(state, description) {
  const text = normalizeText(description);
  if (!text) return null;
  let winner = null;
  let winnerLength = -1;
  for (const rule of state.rules) {
    const pattern = rule.patternNormalized || normalizeText(rule.pattern);
    if (!pattern) continue;
    if (text.includes(pattern) && pattern.length > winnerLength) {
      winner = rule;
      winnerLength = pattern.length;
    }
  }
  return winner;
}

// ------------------------------------------------------------- plano do mês

export function addIncome(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const month = assertMonth(params?.month, 'Mês');
  const label = requireText(params?.label, 'Descrição da receita', 80);
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor da receita');
  if (amountCents <= 0) throw new Error('A receita planejada deve ser maior que zero.');
  const next = clone(state);
  const plan = materializePlan(next, month);
  plan.incomes.push({ id: ctx.newId('inc'), label, amountCents });
  return touch(next, ctx);
}

export function removeIncome(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const month = assertMonth(params?.month, 'Mês');
  const resolved = resolvePlan(state, month);
  if (!resolved.plan.incomes.some((i) => i.id === params?.id)) {
    throw new Error('Receita planejada não encontrada.');
  }
  const next = clone(state);
  const plan = materializePlan(next, month);
  plan.incomes = plan.incomes.filter((i) => i.id !== params.id);
  return touch(next, ctx);
}

export function setBudget(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const month = assertMonth(params?.month, 'Mês');
  const category = state.categories.find((c) => c.id === params?.categoryId);
  if (!category) throw new Error('Categoria não encontrada.');
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor do orçamento');
  if (amountCents < 0) throw new Error('O orçamento não pode ser negativo.');
  const next = clone(state);
  if (amountCents === 0) {
    const inheritedValue = resolvePlan(state, month).plan.budgets?.[category.id] || 0;
    if (hasExplicitPlan(next, month) || inheritedValue > 0) {
      const plan = materializePlan(next, month);
      delete plan.budgets[category.id];
    }
  } else {
    const plan = materializePlan(next, month);
    plan.budgets[category.id] = amountCents;
  }
  return touch(next, ctx);
}

export function setContribution(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const month = assertMonth(params?.month, 'Mês');
  const goal = state.goals.find((g) => g.id === params?.goalId);
  if (!goal) throw new Error('Objetivo não encontrado.');
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor do aporte planejado');
  if (amountCents < 0) throw new Error('O aporte planejado não pode ser negativo.');
  const next = clone(state);
  if (amountCents === 0) {
    const inheritedValue = resolvePlan(state, month).plan.contributions?.[goal.id] || 0;
    if (hasExplicitPlan(next, month) || inheritedValue > 0) {
      const plan = materializePlan(next, month);
      delete plan.contributions[goal.id];
    }
  } else {
    const plan = materializePlan(next, month);
    plan.contributions[goal.id] = amountCents;
  }
  return touch(next, ctx);
}

// -------------------------------------------------------------- recorrências

function buildRecurring(next, params, ctx, id = null, createdAt = null) {
  const description = requireText(params?.description, 'Descrição da recorrência', 100);
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor da recorrência');
  if (amountCents <= 0) throw new Error('O valor da recorrência deve ser maior que zero.');
  const category = next.categories.find((c) => c.id === params?.categoryId);
  if (!category) throw new Error('Escolha uma categoria para a recorrência.');
  const method = params?.method;
  if (!PAYMENT_METHODS.includes(method)) throw new Error('Forma de pagamento inválida.');
  let cardId = null;
  if (method === 'card') {
    if (!next.cards.some((c) => c.id === params?.cardId)) throw new Error('Escolha o cartão da recorrência.');
    cardId = params.cardId;
  }
  const day = params?.day;
  assertInt(day, 'Dia da recorrência');
  if (day < 1 || day > 31) throw new Error('O dia da recorrência deve ficar entre 1 e 31.');
  const startMonth = assertMonth(params?.startMonth, 'Mês de início');
  let endMonth = null;
  if (params?.endMonth) {
    endMonth = assertMonth(params.endMonth, 'Mês de término');
    if (endMonth < startMonth) throw new Error('O mês de término não pode ser anterior ao início.');
  }
  const active = params?.active !== false;
  return {
    id: id || ctx.newId('rec'),
    description,
    amountCents,
    categoryId: category.id,
    method,
    cardId,
    day,
    startMonth,
    endMonth,
    active,
    skippedMonths: [],
    createdAt: createdAt || ctx.now,
  };
}

export function addRecurring(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const recurring = buildRecurring(next, params, ctx);
  next.recurring.push(recurring);
  return touch(next, ctx);
}

export function updateRecurring(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const idx = next.recurring.findIndex((r) => r.id === params?.id);
  if (idx === -1) throw new Error('Recorrência não encontrada.');
  const existing = next.recurring[idx];
  const built = buildRecurring(next, { ...existing, ...params }, ctx, existing.id, existing.createdAt);
  built.skippedMonths = Array.isArray(existing.skippedMonths) ? [...existing.skippedMonths] : [];
  next.recurring[idx] = built;
  return touch(next, ctx);
}

export function setRecurringActive(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const recurring = next.recurring.find((r) => r.id === params?.id);
  if (!recurring) throw new Error('Recorrência não encontrada.');
  recurring.active = params?.active === true;
  return touch(next, ctx);
}

export function removeRecurring(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  if (!state.recurring.some((r) => r.id === params?.id)) throw new Error('Recorrência não encontrada.');
  const next = clone(state);
  next.recurring = next.recurring.filter((r) => r.id !== params.id);
  // Lançamentos passados permanecem; apenas deixam de apontar para um modelo removido.
  for (const entry of next.entries) {
    if (entry.recurringId === params.id) delete entry.recurringId;
  }
  return touch(next, ctx);
}

// ---------------------------------------------------------- compras parceladas

export function addPurchase(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const description = requireText(params?.description, 'Descrição da compra', 120);
  const card = next.cards.find((c) => c.id === params?.cardId);
  if (!card) throw new Error('Escolha o cartão da compra.');
  const category = next.categories.find((c) => c.id === params?.categoryId);
  if (!category) throw new Error('Escolha a categoria da compra.');
  const installmentCount = params?.installmentCount;
  assertInt(installmentCount, 'Número de parcelas');
  if (installmentCount < 2 || installmentCount > 60) throw new Error('A compra parcelada precisa ter entre 2 e 60 parcelas.');
  const firstInvoiceMonth = assertMonth(params?.firstInvoiceMonth, 'Mês da primeira fatura');
  const forecastFromMonth = params?.forecastFromMonth
    ? assertMonth(params.forecastFromMonth, 'Mês inicial da previsão')
    : firstInvoiceMonth;
  let installmentAmounts;
  if (Array.isArray(params?.installmentAmounts)) {
    if (params.installmentAmounts.length !== installmentCount) throw new Error('A quantidade de valores não bate com o número de parcelas.');
    installmentAmounts = params.installmentAmounts.map((v) => {
      assertInt(v, 'Valor da parcela');
      if (v <= 0) throw new Error('Cada parcela deve ter valor maior que zero.');
      return v;
    });
  } else {
    const totalCents = params?.totalCents;
    assertInt(totalCents, 'Valor total');
    if (totalCents <= 0) throw new Error('O valor total da compra deve ser maior que zero.');
    installmentAmounts = allocateProportional(totalCents, new Array(installmentCount).fill(1));
  }
  const totalCents = installmentAmounts.reduce((a, b) => a + b, 0);
  next.purchases.push({
    id: ctx.newId('purchase'),
    description,
    totalCents,
    installmentCount,
    installmentAmounts,
    firstInvoiceMonth,
    forecastFromMonth,
    cardId: card.id,
    categoryId: category.id,
    matchKey: normalizeDescriptionForMatch(description),
    skippedInstallments: [],
    createdAt: ctx.now,
  });
  return touch(next, ctx);
}

export function removePurchase(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const purchase = state.purchases.find((p) => p.id === params?.id);
  if (!purchase) throw new Error('Compra parcelada não encontrada.');
  if (state.entries.some((e) => e.purchaseId === purchase.id)) {
    throw new Error('Esta compra já tem parcelas lançadas. Exclua os lançamentos vinculados antes.');
  }
  const next = clone(state);
  next.purchases = next.purchases.filter((p) => p.id !== purchase.id);
  return touch(next, ctx);
}

export function skipAutoOccurrence(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const kind = params?.kind;
  const next = clone(state);
  if (kind === 'purchase') {
    const purchase = next.purchases.find((p) => p.id === params?.purchaseId);
    if (!purchase) throw new Error('Compra parcelada não encontrada.');
    const n = params?.installmentNumber;
    assertInt(n, 'Número da parcela');
    if (n < 1 || n > purchase.installmentCount) throw new Error('Número de parcela fora do cronograma da compra.');
    if (next.entries.some((e) => e.purchaseId === purchase.id && e.installmentNumber === n)) {
      throw new Error('Esta parcela já tem lançamento real vinculado. Exclua o lançamento em vez da ocorrência automática.');
    }
    const existing = Array.isArray(purchase.skippedInstallments) ? purchase.skippedInstallments : [];
    purchase.skippedInstallments = [...new Set([...existing, n])].sort((a, b) => a - b);
    return touch(next, ctx);
  }
  if (kind === 'recurring') {
    const recurring = next.recurring.find((r) => r.id === params?.recurringId);
    if (!recurring) throw new Error('Recorrência não encontrada.');
    const month = assertMonth(params?.month, 'Mês');
    if (next.entries.some((e) => e.recurringId === recurring.id && e.competenceMonth === month)) {
      throw new Error('Esta recorrência já tem lançamento real vinculado neste mês. Exclua o lançamento em vez da ocorrência automática.');
    }
    const existing = Array.isArray(recurring.skippedMonths) ? recurring.skippedMonths : [];
    recurring.skippedMonths = [...new Set([...existing, month])].sort();
    return touch(next, ctx);
  }
  throw new Error('Tipo de ocorrência automática inválido.');
}

// --------------------------------------------------------------- lançamentos

function validateEntryPayload(next, params, currentId) {
  const date = assertDate(params?.date, 'Data do lançamento');
  const description = requireText(params?.description, 'Descrição', 140);
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor do lançamento');
  if (amountCents === 0) throw new Error('O valor do lançamento não pode ser zero.');
  const method = params?.method;
  if (!PAYMENT_METHODS.includes(method)) throw new Error('Forma de pagamento inválida.');
  const category = next.categories.find((c) => c.id === params?.categoryId);
  if (!category) throw new Error('Escolha uma categoria.');
  let cardId = null;
  let competenceMonth;
  if (method === 'card') {
    if (!params?.cardId) throw new Error('Escolha o cartão do lançamento.');
    const card = next.cards.find((c) => c.id === params.cardId);
    if (!card) throw new Error('Cartão não encontrado.');
    cardId = card.id;
    if (!params?.invoiceMonth) throw new Error('Informe o mês de vencimento da fatura.');
    competenceMonth = assertMonth(params.invoiceMonth, 'Mês da fatura');
  } else {
    competenceMonth = monthOfDate(date);
  }

  let recurringId = null;
  if (params?.recurringId) {
    const recurring = next.recurring.find((r) => r.id === params.recurringId);
    if (!recurring) throw new Error('Recorrência não encontrada.');
    if (next.entries.some((e) => e.id !== currentId && e.recurringId === recurring.id && e.competenceMonth === competenceMonth)) {
      throw new Error(`Já existe um lançamento vinculado a "${recurring.description}" em ${monthLabel(competenceMonth)}.`);
    }
    recurringId = recurring.id;
  }

  let purchaseId = null;
  let installmentNumber = null;
  let installmentTotal = null;
  if (params?.purchaseId) {
    const purchase = next.purchases.find((p) => p.id === params.purchaseId);
    if (!purchase) throw new Error('Compra parcelada não encontrada.');
    if (method !== 'card' || cardId !== purchase.cardId) throw new Error('A parcela vinculada precisa ser lançada no cartão da compra.');
    if (params.installmentNumber === undefined || params.installmentNumber === null || params.installmentNumber === '') {
      throw new Error('Informe o número da parcela.');
    }
    const n = params.installmentNumber;
    assertInt(n, 'Número da parcela');
    if (n < 1 || n > purchase.installmentCount) throw new Error('Número de parcela fora do cronograma da compra.');
    const dueMonth = addMonths(purchase.firstInvoiceMonth, n - 1);
    if (dueMonth !== competenceMonth) {
      throw new Error(`A parcela ${n}/${purchase.installmentCount} vence na fatura de ${monthLabel(dueMonth)}.`);
    }
    if (next.entries.some((e) => e.id !== currentId && e.purchaseId === purchase.id && e.installmentNumber === n)) {
      throw new Error(`A parcela ${n}/${purchase.installmentCount} já está vinculada a outro lançamento.`);
    }
    purchaseId = purchase.id;
    installmentNumber = n;
    installmentTotal = purchase.installmentCount;
  } else if (params?.installmentNumber !== undefined && params?.installmentNumber !== null && params?.installmentNumber !== '') {
    throw new Error('Para vincular uma parcela, escolha a compra parcelada.');
  }

  const reimbursable = params?.reimbursable === true;
  let debtorId = null;
  if (reimbursable) {
    if (amountCents < 0) throw new Error('Estorno ou crédito não pode ser reembolsável.');
    if (!params?.debtorId) throw new Error('Escolha o devedor do valor reembolsável.');
    if (!next.debtors.some((d) => d.id === params.debtorId)) throw new Error('Devedor não encontrado.');
    if (Array.isArray(params?.reserveUses) && params.reserveUses.length > 0) {
      throw new Error('Lançamento reembolsável não pode usar reserva.');
    }
    debtorId = params.debtorId;
  }

  return {
    date,
    description,
    amountCents,
    method,
    cardId,
    competenceMonth,
    categoryId: category.id,
    recurringId,
    purchaseId,
    installmentNumber,
    installmentTotal,
    reimbursable,
    debtorId,
  };
}

function refundEntryReserveUses(next, entry, ctx) {
  if (!Array.isArray(entry.reserveUses) || entry.reserveUses.length === 0) return;
  const withdrawals = next.events.filter(
    (e) => e.type === 'withdrawal' && e.reason === 'reserve_spend' && e.entryId === entry.id,
  );
  for (const ev of withdrawals) {
    const asset = next.assets.find((a) => a.id === ev.assetId);
    if (!asset) throw new Error('Ativo da reserva não encontrado para estorno.');
    asset.balanceCents += ev.amountCents;
    asset.updatedAt = ctx.now;
    const pos = next.positions.find((p) => p.assetId === ev.assetId && p.goalId === ev.goalId);
    if (pos) pos.amountCents += ev.amountCents;
    else {
      next.positions.push({
        id: ctx.newId('pos'),
        assetId: ev.assetId,
        goalId: ev.goalId,
        amountCents: ev.amountCents,
      });
    }
  }
  next.events = next.events.filter(
    (e) => !(e.type === 'withdrawal' && e.reason === 'reserve_spend' && e.entryId === entry.id),
  );
}

function applyEntryReserveUses(next, entry, reserveUses, rawCtx) {
  // Uso de reserva: limitado ao valor do lançamento e ao saldo de cada objetivo.
  // O que não for coberto pela reserva fica como gasto do salário.
  if (entry.reimbursable || entry.amountCents <= 0 || !Array.isArray(reserveUses) || reserveUses.length === 0) {
    entry.reserveUses = [];
    return;
  }
  let remaining = entry.amountCents;
  const usedByGoal = new Map();
  for (const req of reserveUses) {
    if (!req || typeof req.goalId !== 'string') throw new Error('Objetivo da reserva inválido.');
    if (!next.goals.some((g) => g.id === req.goalId)) throw new Error('Objetivo da reserva não encontrado.');
    const requested = req.amountCents;
    assertInt(requested, 'Valor da reserva');
    if (requested <= 0) throw new Error('O valor da reserva deve ser maior que zero.');
    const availableForEntry = Math.min(requested, remaining);
    if (availableForEntry <= 0) continue;
    const drawn = drawFromGoal(next, req.goalId, availableForEntry, entry.date, rawCtx, {
      reason: 'reserve_spend',
      entryId: entry.id,
    });
    if (drawn > 0) {
      remaining -= drawn;
      usedByGoal.set(req.goalId, (usedByGoal.get(req.goalId) || 0) + drawn);
    }
  }
  entry.reserveUses = [...usedByGoal.entries()].map(([goalId, value]) => ({ goalId, amountCents: value }));
}

function syncReceivable(next, entry, ctx) {
  const existing = next.receivables.find((r) => r.entryId === entry.id) || null;
  if (existing?.settled) {
    const unchanged = entry.reimbursable && existing.debtorId === entry.debtorId && existing.amountCents === entry.amountCents;
    if (!unchanged) {
      throw new Error('Este reembolsável já foi recebido. Desfaça a baixa antes de alterar valor, devedor ou a marcação de reembolsável.');
    }
    return;
  }
  if (!entry.reimbursable) {
    next.receivables = next.receivables.filter((r) => r.entryId !== entry.id);
    return;
  }
  if (existing) {
    existing.debtorId = entry.debtorId;
    existing.amountCents = entry.amountCents;
    return;
  }
  next.receivables.push({
    id: ctx.newId('rec'),
    entryId: entry.id,
    debtorId: entry.debtorId,
    amountCents: entry.amountCents,
    createdAt: ctx.now,
    settled: false,
  });
}

export function addEntry(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const normalized = validateEntryPayload(next, params, null);
  const entry = {
    id: ctx.newId('entry'),
    date: normalized.date,
    competenceMonth: normalized.competenceMonth,
    description: normalized.description,
    amountCents: normalized.amountCents,
    method: normalized.method,
    cardId: normalized.cardId,
    categoryId: normalized.categoryId,
    source: params?.source === 'import' ? 'import' : 'manual',
    reimbursable: normalized.reimbursable,
    debtorId: normalized.debtorId,
    reserveUses: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  if (params?.batchId) entry.batchId = params.batchId;
  if (normalized.purchaseId) {
    entry.purchaseId = normalized.purchaseId;
    entry.installmentNumber = normalized.installmentNumber;
    entry.installmentTotal = normalized.installmentTotal;
  }
  if (normalized.recurringId) entry.recurringId = normalized.recurringId;
  applyEntryReserveUses(next, entry, params?.reserveUses, rawCtx);
  next.entries.push(entry);
  if (entry.purchaseId) {
    const purchase = next.purchases.find((p) => p.id === entry.purchaseId);
    if (purchase && purchase.categoryId !== entry.categoryId) {
      purchase.categoryId = entry.categoryId;
      for (const sibling of next.entries) {
        if (sibling.id !== entry.id && sibling.purchaseId === purchase.id) {
          sibling.categoryId = entry.categoryId;
          sibling.updatedAt = ctx.now;
        }
      }
    }
  }
  if (entry.recurringId) {
    const recurring = next.recurring.find((r) => r.id === entry.recurringId);
    if (recurring && recurring.categoryId !== entry.categoryId) {
      recurring.categoryId = entry.categoryId;
      for (const sibling of next.entries) {
        if (sibling.id !== entry.id && sibling.recurringId === recurring.id) {
          sibling.categoryId = entry.categoryId;
          sibling.updatedAt = ctx.now;
        }
      }
    }
  }
  syncReceivable(next, entry, ctx);
  return touch(next, ctx);
}

export function updateEntry(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const idx = state.entries.findIndex((e) => e.id === params?.id);
  if (idx === -1) throw new Error('Lançamento não encontrado.');
  const next = clone(state);
  const entry = next.entries[idx];
  const previousCategoryId = entry.categoryId;
  const previousPurchaseId = entry.purchaseId || null;
  const previousRecurringId = entry.recurringId || null;
  const normalized = validateEntryPayload(next, params, entry.id);
  const existingRec = next.receivables.find((r) => r.entryId === entry.id);
  if (existingRec?.settled) {
    const unchanged = normalized.reimbursable
      && existingRec.debtorId === normalized.debtorId
      && existingRec.amountCents === normalized.amountCents;
    if (!unchanged) {
      throw new Error('Este reembolsável já foi recebido. Desfaça a baixa antes de alterar valor, devedor ou a marcação de reembolsável.');
    }
  }
  refundEntryReserveUses(next, entry, ctx);
  entry.date = normalized.date;
  entry.competenceMonth = normalized.competenceMonth;
  entry.description = normalized.description;
  entry.amountCents = normalized.amountCents;
  entry.method = normalized.method;
  entry.cardId = normalized.cardId;
  entry.categoryId = normalized.categoryId;
  entry.reimbursable = normalized.reimbursable;
  entry.debtorId = normalized.debtorId;
  entry.reserveUses = [];
  if (normalized.purchaseId) {
    entry.purchaseId = normalized.purchaseId;
    entry.installmentNumber = normalized.installmentNumber;
    entry.installmentTotal = normalized.installmentTotal;
  } else {
    delete entry.purchaseId;
    delete entry.installmentNumber;
    delete entry.installmentTotal;
  }
  if (normalized.recurringId) entry.recurringId = normalized.recurringId;
  else delete entry.recurringId;
  entry.updatedAt = ctx.now;
  // Categoria de compra parcelada é única: alterar uma parcela propaga para a
  // compra e para todas as parcelas já lançadas (as futuras leem a compra).
  if (entry.purchaseId && entry.purchaseId === previousPurchaseId && entry.categoryId !== previousCategoryId) {
    const purchase = next.purchases.find((p) => p.id === entry.purchaseId);
    if (purchase) purchase.categoryId = entry.categoryId;
    for (const sibling of next.entries) {
      if (sibling.id !== entry.id && sibling.purchaseId === entry.purchaseId) {
        sibling.categoryId = entry.categoryId;
        sibling.updatedAt = ctx.now;
      }
    }
  }
  // Reclassificar uma ocorrência real de recorrência também atualiza o modelo
  // para que as ocorrências automáticas dos outros meses herdem a categoria.
  if (entry.recurringId && entry.recurringId === previousRecurringId && entry.categoryId !== previousCategoryId) {
    const recurring = next.recurring.find((r) => r.id === entry.recurringId);
    if (recurring) recurring.categoryId = entry.categoryId;
    for (const sibling of next.entries) {
      if (sibling.id !== entry.id && sibling.recurringId === entry.recurringId) {
        sibling.categoryId = entry.categoryId;
        sibling.updatedAt = ctx.now;
      }
    }
  }
  applyEntryReserveUses(next, entry, params?.reserveUses, rawCtx);
  syncReceivable(next, entry, ctx);
  return touch(next, ctx);
}

export function removeEntry(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const idx = state.entries.findIndex((e) => e.id === params?.id);
  if (idx === -1) throw new Error('Lançamento não encontrado.');
  const next = clone(state);
  const entry = next.entries[idx];
  const receivables = next.receivables.filter((r) => r.entryId === entry.id);
  if (receivables.some((r) => r.settled)) {
    throw new Error('Este reembolsável já foi recebido e não pode ser excluído.');
  }
  next.receivables = next.receivables.filter((r) => r.entryId !== entry.id);
  refundEntryReserveUses(next, entry, ctx);
  next.entries.splice(idx, 1);
  return touch(next, ctx);
}

export function settleReceivable(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const rec = next.receivables.find((r) => r.id === params?.id);
  if (!rec) throw new Error('Recebível não encontrado.');
  if (rec.settled) throw new Error('Este recebível já foi recebido.');
  const date = params?.date ? assertDate(params.date, 'Data do recebimento') : assertDate(ctx.now.slice(0, 10), 'Data do recebimento');
  rec.settled = true;
  rec.settledAt = ctx.now;
  rec.settledDate = date;
  next.events.push({
    id: ctx.newId('evt'),
    type: 'receivable_settlement',
    date,
    month: monthOfDate(date),
    receivableId: rec.id,
    entryId: rec.entryId,
    debtorId: rec.debtorId,
    amountCents: rec.amountCents,
    createdAt: ctx.now,
  });
  return touch(next, ctx);
}

// ------------------------------------------------------- receitas recebidas

function validateReceivedIncomeParams(params) {
  const date = assertDate(params?.date, 'Data da receita');
  const description = requireText(params?.description, 'Descrição da receita', 100);
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor da receita recebida');
  if (amountCents <= 0) throw new Error('O valor da receita recebida deve ser maior que zero.');
  return { date, description, amountCents };
}

export function addReceivedIncome(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const normalized = validateReceivedIncomeParams(params);
  next.receivedIncomes.push({
    id: ctx.newId('income'),
    ...normalized,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return touch(next, ctx);
}

export function updateReceivedIncome(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const idx = state.receivedIncomes.findIndex((income) => income.id === params?.id);
  if (idx === -1) throw new Error('Receita recebida não encontrada.');
  const next = clone(state);
  const normalized = validateReceivedIncomeParams(params);
  const income = next.receivedIncomes[idx];
  income.date = normalized.date;
  income.description = normalized.description;
  income.amountCents = normalized.amountCents;
  income.updatedAt = ctx.now;
  return touch(next, ctx);
}

export function removeReceivedIncome(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  if (!state.receivedIncomes.some((income) => income.id === params?.id)) {
    throw new Error('Receita recebida não encontrada.');
  }
  const next = clone(state);
  next.receivedIncomes = next.receivedIncomes.filter((income) => income.id !== params.id);
  return touch(next, ctx);
}

export { isValidMonth, formatBRL };
