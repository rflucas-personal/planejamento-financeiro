// Dados sintéticos de demonstração. Nenhum dado real, nenhum nome de pessoa real.
import { createEmptyState } from './model.js';
import { addMonths, dateInMonth } from './month.js';
import {
  addCard, addDebtor, addRule, addIncome, setBudget, setContribution,
  addRecurring, addPurchase, addEntry, settleReceivable,
} from './planning.js';
import {
  addGoal, addAsset, contribute, reallocate, updateAssetBalance,
} from './wealth.js';

/**
 * Cria um cenário sintético completo em torno do mês informado.
 * @param {{newId: (prefix?: string) => string, now: () => string}} ctx
 * @param {string} month mês de referência AAAA-MM
 */
export function createDemoState(ctx, month) {
  const prevMonth = addMonths(month, -1);
  const nextMonth = addMonths(month, 1);
  let s = createEmptyState(ctx.now());

  s = addCard(s, { name: 'Cartão Casa', closingDay: 28, dueDay: 5 }, ctx);
  const cardId = s.cards[s.cards.length - 1].id;

  s = addDebtor(s, { name: 'Ateliê Bonjour Exemplo', note: 'Parceria sintética' }, ctx);
  const atelierId = s.debtors[s.debtors.length - 1].id;
  s = addDebtor(s, { name: 'Pessoa Exemplo', note: 'Compra para terceiro' }, ctx);
  const pessoaId = s.debtors[s.debtors.length - 1].id;

  s = addRule(s, { pattern: 'mercado', categoryId: 'cat-mercado' }, ctx);
  s = addRule(s, { pattern: 'feira', categoryId: 'cat-mercado' }, ctx);
  s = addRule(s, { pattern: 'farmacia', categoryId: 'cat-saude' }, ctx);
  s = addRule(s, { pattern: 'posto', categoryId: 'cat-transporte' }, ctx);
  s = addRule(s, { pattern: 'restaurante', categoryId: 'cat-restaurantes' }, ctx);

  s = addGoal(s, { name: 'Reserva de emergência', targetCents: 1000000, note: 'Seis meses de despesas' }, ctx);
  const goalEmergencia = s.goals[s.goals.length - 1].id;
  s = addGoal(s, { name: 'Viagem de férias', targetCents: 500000, note: 'Passagens e hospedagem' }, ctx);
  const goalViagem = s.goals[s.goals.length - 1].id;
  s = addGoal(s, { name: 'Cuidados com as gatas', targetCents: 80000, note: 'Consultas e vacinas' }, ctx);
  const goalGatas = s.goals[s.goals.length - 1].id;

  s = addAsset(s, { name: 'CDB Exemplo', type: 'CDB', institution: 'Banco Exemplo', balanceCents: 500000 }, ctx);
  const assetCdb = s.assets[s.assets.length - 1].id;
  s = contribute(s, {
    assetId: assetCdb,
    date: dateInMonth(prevMonth, 20),
    allocations: [
      { goalId: goalEmergencia, amountCents: 200000 },
      { goalId: goalViagem, amountCents: 100000 },
    ],
  }, ctx);
  s = reallocate(s, {
    assetId: assetCdb,
    fromGoalId: null,
    toGoalId: goalGatas,
    amountCents: 50000,
    date: dateInMonth(prevMonth, 21),
    note: 'Separação inicial para as gatas',
  }, ctx);

  // Compra parcelada já com a primeira parcela lançada e as demais previstas.
  s = addPurchase(s, {
    description: 'Notebook Exemplo',
    totalCents: 360000,
    installmentCount: 10,
    firstInvoiceMonth: month,
    cardId,
    categoryId: 'cat-casa',
  }, ctx);
  const purchaseNotebook = s.purchases[s.purchases.length - 1].id;
  s = addEntry(s, {
    date: dateInMonth(month, 5),
    description: 'Notebook Exemplo',
    amountCents: 36000,
    method: 'card',
    cardId,
    invoiceMonth: month,
    categoryId: 'cat-casa',
    purchaseId: purchaseNotebook,
    installmentNumber: 1,
  }, ctx);

  s = addPurchase(s, {
    description: 'Curso Exemplo',
    totalCents: 60000,
    installmentCount: 6,
    firstInvoiceMonth: nextMonth,
    cardId,
    categoryId: 'cat-educacao',
  }, ctx);

  s = addRecurring(s, {
    description: 'Aluguel Exemplo', amountCents: 180000, categoryId: 'cat-moradia',
    method: 'pix', day: 5, startMonth: month,
  }, ctx);
  s = addRecurring(s, {
    description: 'Energia Exemplo', amountCents: 28000, categoryId: 'cat-moradia',
    method: 'card', cardId, day: 10, startMonth: month,
  }, ctx);
  const recurringEnergia = s.recurring[s.recurring.length - 1].id;
  s = addRecurring(s, {
    description: 'Internet Exemplo', amountCents: 12000, categoryId: 'cat-moradia',
    method: 'card', cardId, day: 15, startMonth: month,
  }, ctx);
  s = addRecurring(s, {
    description: 'Academia Exemplo', amountCents: 11000, categoryId: 'cat-saude',
    method: 'debit', day: 20, startMonth: month, active: true,
  }, ctx);

  const budgets = {
    'cat-moradia': 230000,
    'cat-mercado': 90000,
    'cat-transporte': 30000,
    'cat-saude': 35000,
    'cat-educacao': 20000,
    'cat-lazer': 25000,
    'cat-casa': 30000,
    'cat-gatas': 20000,
    'cat-outros': 10000,
  };
  for (const planMonth of [month, nextMonth]) {
    s = addIncome(s, { month: planMonth, label: 'Salário Exemplo', amountCents: 820000 }, ctx);
    if (planMonth === month) s = addIncome(s, { month: planMonth, label: 'Extra Exemplo', amountCents: 40000 }, ctx);
    for (const [categoryId, amountCents] of Object.entries(budgets)) {
      s = setBudget(s, { month: planMonth, categoryId, amountCents }, ctx);
    }
    s = setContribution(s, { month: planMonth, goalId: goalEmergencia, amountCents: 100000 }, ctx);
    s = setContribution(s, { month: planMonth, goalId: goalViagem, amountCents: 50000 }, ctx);
    s = setContribution(s, { month: planMonth, goalId: goalGatas, amountCents: 15000 }, ctx);
  }

  // Aporte realizado no mês atual (entra como dinheiro novo no CDB).
  s = contribute(s, {
    assetId: assetCdb,
    date: dateInMonth(month, 6),
    allocations: [
      { goalId: goalEmergencia, amountCents: 100000 },
      { goalId: goalViagem, amountCents: 50000 },
    ],
  }, ctx);

  // Rendimento manual do mês: distribuído proporcionalmente às posições.
  s = updateAssetBalance(s, {
    assetId: assetCdb,
    newBalanceCents: 962000,
    date: dateInMonth(month, 20),
  }, ctx);

  s = addEntry(s, {
    date: dateInMonth(month, 8),
    description: 'Energia Exemplo',
    amountCents: 28500,
    method: 'card',
    cardId,
    invoiceMonth: month,
    categoryId: 'cat-moradia',
    recurringId: recurringEnergia,
  }, ctx);
  s = addEntry(s, {
    date: dateInMonth(month, 3),
    description: 'Mercado Exemplo',
    amountCents: 68450,
    method: 'card',
    cardId,
    invoiceMonth: month,
    categoryId: 'cat-mercado',
  }, ctx);
  s = addEntry(s, {
    date: dateInMonth(month, 7),
    description: 'Feira Exemplo',
    amountCents: 12300,
    method: 'pix',
    categoryId: 'cat-mercado',
  }, ctx);
  s = addEntry(s, {
    date: dateInMonth(month, 12),
    description: 'Consulta veterinária Exemplo',
    amountCents: 16000,
    method: 'pix',
    categoryId: 'cat-gatas',
    reserveUses: [{ goalId: goalGatas, amountCents: 12000 }],
  }, ctx);
  s = addEntry(s, {
    date: dateInMonth(month, 14),
    description: 'Restaurante Exemplo',
    amountCents: 14500,
    method: 'debit',
    categoryId: 'cat-restaurantes',
  }, ctx);
  s = addEntry(s, {
    date: dateInMonth(month, 9),
    description: 'Estorno Exemplo',
    amountCents: -4500,
    method: 'card',
    cardId,
    invoiceMonth: month,
    categoryId: 'cat-mercado',
  }, ctx);
  s = addEntry(s, {
    date: dateInMonth(month, 4),
    description: 'Compra para Ateliê Exemplo',
    amountCents: 24000,
    method: 'card',
    cardId,
    invoiceMonth: month,
    categoryId: 'cat-casa',
    reimbursable: true,
    debtorId: atelierId,
  }, ctx);
  s = addEntry(s, {
    date: dateInMonth(month, 15),
    description: 'Material para Pessoa Exemplo',
    amountCents: 8000,
    method: 'card',
    cardId,
    invoiceMonth: month,
    categoryId: 'cat-casa',
    reimbursable: true,
    debtorId: pessoaId,
  }, ctx);
  const openRec = s.receivables.find((r) => r.debtorId === pessoaId && !r.settled);
  if (openRec) {
    s = settleReceivable(s, { id: openRec.id, date: dateInMonth(month, 18) }, ctx);
  }

  return s;
}
