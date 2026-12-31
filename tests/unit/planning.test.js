import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx } from './helpers.js';
import { createEmptyState, validateStateDoc } from '../../app/js/core/model.js';
import {
  addIncome, removeIncome, setBudget, setContribution, addCard, addDebtor,
  addRule, addCategory, updateCategory, removeCategory, removeCard, addRecurring, setRecurringActive,
  removeRecurring, addPurchase, addEntry, updateEntry, removeEntry, settleReceivable, removePurchase, skipAutoOccurrence, matchRule,
  addReceivedIncome, updateReceivedIncome, removeReceivedIncome,
} from '../../app/js/core/planning.js';
import { addGoal, addAsset, contribute, goalBalance, goalSummaries } from '../../app/js/core/wealth.js';
import { computeMonth } from '../../app/js/core/selectors.js';

function withCardAndDebtor() {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = addCard(s, { name: 'Cartão Teste', closingDay: 28, dueDay: 5 }, ctx);
  s = addDebtor(s, { name: 'Devedor Teste' }, ctx);
  return { s, ctx, cardId: s.cards[0].id, debtorId: s.debtors[0].id };
}

test('plano do mês: receitas, orçamentos, aportes limitados à meta e sobra', () => {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = addIncome(s, { month: '2026-08', label: 'Salário', amountCents: 500000 }, ctx);
  s = addIncome(s, { month: '2026-08', label: 'Extra', amountCents: 50000 }, ctx);
  s = setBudget(s, { month: '2026-08', categoryId: 'cat-moradia', amountCents: 150000 }, ctx);
  s = setBudget(s, { month: '2026-08', categoryId: 'cat-mercado', amountCents: 80000 }, ctx);
  s = addGoal(s, { name: 'Reserva', targetCents: 100000 }, ctx);
  const goalId = s.goals[0].id;
  s = addAsset(s, { name: 'CDB', type: 'CDB', balanceCents: 0 }, ctx);
  const assetId = s.assets[0].id;
  s = contribute(s, { assetId, date: '2026-08-02', allocations: [{ goalId, amountCents: 40000 }] }, ctx);
  s = setContribution(s, { month: '2026-08', goalId, amountCents: 30000 }, ctx);

  let m = computeMonth(s, '2026-08');
  assert.equal(m.incomeTotalCents, 550000);
  assert.equal(m.budgetsTotalCents, 230000);
  assert.equal(m.effectiveContributionsCents, 30000);
  assert.equal(m.plannedLeftoverCents, 290000);
  assert.equal(m.contributionRows[0].plannedEffectiveCents, 30000);

  // Aporta o que faltava para a meta; o aporte planejado deixa de consumir a sobra.
  s = contribute(s, { assetId, date: '2026-08-03', allocations: [{ goalId, amountCents: 60000 }] }, ctx);
  m = computeMonth(s, '2026-08');
  assert.equal(goalBalance(s, goalId), 100000);
  assert.equal(m.effectiveContributionsCents, 0);
  assert.equal(m.plannedLeftoverCents, 320000);
  assert.equal(m.contributionRows[0].plannedRawCents, 30000);
  assert.equal(m.contributionRows[0].reached, true);
  assert.throws(
    () => contribute(s, { assetId, date: '2026-08-04', allocations: [{ goalId, amountCents: 1 }] }, ctx),
    /já foi atingida/,
  );

  // Zerar orçamento remove a chave; remover receita.
  s = setBudget(s, { month: '2026-08', categoryId: 'cat-mercado', amountCents: 0 }, ctx);
  s = removeIncome(s, { month: '2026-08', id: s.plans['2026-08'].incomes[0].id }, ctx);
  m = computeMonth(s, '2026-08');
  assert.equal(m.budgetsTotalCents, 150000);
  assert.equal(m.incomeTotalCents, 50000);
  assert.equal(s.plans['2026-08'].budgets['cat-mercado'], undefined);
  assert.throws(() => addIncome(s, { month: '2026-08', label: 'X', amountCents: 0 }, ctx), /maior que zero/);
  assert.throws(() => setBudget(s, { month: '2026-08', categoryId: 'nao-existe', amountCents: 10 }, ctx), /Categoria/);
});

test('plano do mês é herdado pelos seguintes até um mês ser editado', () => {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = addIncome(s, { month: '2027-01', label: 'Salário', amountCents: 500000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-moradia', amountCents: 150000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 80000 }, ctx);
  s = addGoal(s, { name: 'Reserva', targetCents: 0 }, ctx);
  const goalId = s.goals[0].id;
  s = setContribution(s, { month: '2027-01', goalId, amountCents: 30000 }, ctx);

  // Fevereiro não tem plano próprio: herda integralmente janeiro.
  let feb = computeMonth(s, '2027-02');
  assert.equal(feb.incomeTotalCents, 500000);
  assert.equal(feb.budgetsTotalCents, 230000);
  assert.equal(feb.effectiveContributionsCents, 30000);
  assert.equal(feb.plannedLeftoverCents, 240000);
  assert.equal(feb.planSourceMonth, '2027-01');
  assert.equal(feb.planInherited, true);

  // Editar um orçamento em março materializa o plano herdado e o torna a nova base.
  s = setBudget(s, { month: '2027-03', categoryId: 'cat-mercado', amountCents: 120000 }, ctx);
  assert.ok(s.plans['2027-03']);
  assert.equal(s.plans['2027-03'].budgets['cat-moradia'], 150000);
  assert.equal(s.plans['2027-03'].budgets['cat-mercado'], 120000);
  assert.equal(s.plans['2027-03'].incomes.length, 1);
  assert.equal(s.plans['2027-03'].contributions[goalId], 30000);
  const mar = computeMonth(s, '2027-03');
  assert.equal(mar.planSourceMonth, '2027-03');
  assert.equal(mar.planInherited, false);
  assert.equal(mar.budgetsTotalCents, 270000);
  assert.equal(mar.effectiveContributionsCents, 30000);

  // Abril herda março.
  let apr = computeMonth(s, '2027-04');
  assert.equal(apr.planSourceMonth, '2027-03');
  assert.equal(apr.planInherited, true);
  assert.equal(apr.incomeTotalCents, 500000);
  assert.equal(apr.budgetsTotalCents, 270000);
  assert.equal(apr.effectiveContributionsCents, 30000);

  // Editar janeiro depois muda fevereiro, mas não março/abril, que já têm plano próprio.
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-moradia', amountCents: 200000 }, ctx);
  feb = computeMonth(s, '2027-02');
  assert.equal(feb.budgetsTotalCents, 280000);
  assert.equal(computeMonth(s, '2027-03').budgetsTotalCents, 270000);
  apr = computeMonth(s, '2027-04');
  assert.equal(apr.budgetsTotalCents, 270000);
});

test('editar ou remover itens herdados cria plano próprio sem tocar no mês de origem', () => {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = addIncome(s, { month: '2027-01', label: 'Salário', amountCents: 500000 }, ctx);
  s = addIncome(s, { month: '2027-01', label: 'Extra', amountCents: 50000 }, ctx);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 80000 }, ctx);
  s = addGoal(s, { name: 'Viagem', targetCents: 0 }, ctx);
  const goalId = s.goals[0].id;
  s = setContribution(s, { month: '2027-01', goalId, amountCents: 20000 }, ctx);
  const extraId = s.plans['2027-01'].incomes.find((i) => i.label === 'Extra').id;

  // Remover receita herdada em fevereiro cria o plano de fevereiro, sem mexer em janeiro.
  s = removeIncome(s, { month: '2027-02', id: extraId }, ctx);
  assert.equal(s.plans['2027-01'].incomes.length, 2);
  assert.equal(s.plans['2027-02'].incomes.length, 1);
  assert.equal(computeMonth(s, '2027-02').incomeTotalCents, 500000);
  assert.equal(computeMonth(s, '2027-03').planSourceMonth, '2027-02');

  // Zerar orçamento herdado em março; abril herda a remoção.
  s = setBudget(s, { month: '2027-03', categoryId: 'cat-mercado', amountCents: 0 }, ctx);
  assert.equal(computeMonth(s, '2027-03').budgetsTotalCents, 0);
  assert.equal(computeMonth(s, '2027-04').budgetsTotalCents, 0);
  assert.equal(computeMonth(s, '2027-01').budgetsTotalCents, 80000);

  // Zerar aporte herdado em abril; maio herda a remoção.
  s = setContribution(s, { month: '2027-04', goalId, amountCents: 0 }, ctx);
  assert.equal(computeMonth(s, '2027-04').effectiveContributionsCents, 0);
  assert.equal(computeMonth(s, '2027-05').effectiveContributionsCents, 0);
  assert.equal(goalSummaries(s, '2027-03')[0].plannedRawCents, 20000);
  assert.equal(goalSummaries(s, '2027-04')[0].plannedRawCents, 0);

  // Adicionar receita em maio mantém o restante herdado e passa a valer em junho.
  s = addIncome(s, { month: '2027-05', label: 'Bônus', amountCents: 10000 }, ctx);
  assert.equal(computeMonth(s, '2027-05').incomeTotalCents, 510000);
  assert.equal(computeMonth(s, '2027-06').incomeTotalCents, 510000);
});

test('zerar valor em mês sem plano anterior não cria plano próprio e não bloqueia herança futura', () => {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = setBudget(s, { month: '2027-02', categoryId: 'cat-mercado', amountCents: 0 }, ctx);
  assert.equal(s.plans['2027-02'], undefined);
  s = setBudget(s, { month: '2027-01', categoryId: 'cat-mercado', amountCents: 50000 }, ctx);
  assert.equal(computeMonth(s, '2027-02').budgetsTotalCents, 50000);
  assert.equal(computeMonth(s, '2027-02').planSourceMonth, '2027-01');
});

test('compra parcelada gera cronograma e as parcelas entram como gasto realizado automático', () => {
  let { s, ctx, cardId } = withCardAndDebtor();
  s = addPurchase(s, {
    description: 'Notebook Teste', totalCents: 100000, installmentCount: 3,
    firstInvoiceMonth: '2026-09', cardId, categoryId: 'cat-casa',
  }, ctx);
  const purchaseId = s.purchases[0].id;
  assert.deepEqual(s.purchases[0].installmentAmounts, [33334, 33333, 33333]);
  assert.equal(s.purchases[0].totalCents, 100000);
  let sep = computeMonth(s, '2026-09');
  assert.equal(sep.entries.length, 1);
  assert.equal(sep.entries[0].auto, true);
  assert.equal(sep.entries[0].amountCents, 33334);
  assert.equal(sep.salarySpentTotalCents, 33334);
  assert.equal(sep.autoTotalCents, 33334);
  assert.equal(computeMonth(s, '2026-10').entries[0].amountCents, 33333);
  assert.equal(computeMonth(s, '2026-11').entries[0].amountCents, 33333);
  assert.equal(computeMonth(s, '2026-12').entries.length, 0);
  assert.equal(computeMonth(s, '2026-08').entries.length, 0);

  // Excluir uma ocorrência automática tira só aquela parcela do realizado.
  s = skipAutoOccurrence(s, { kind: 'purchase', purchaseId, installmentNumber: 3 }, ctx);
  assert.equal(computeMonth(s, '2026-11').entries.length, 0);
  assert.equal(computeMonth(s, '2026-10').entries.length, 1);

  s = addEntry(s, {
    date: '2026-09-10', description: 'Notebook Teste', amountCents: 33333, method: 'card',
    cardId, invoiceMonth: '2026-10', categoryId: 'cat-casa',
    purchaseId, installmentNumber: 2,
  }, ctx);
  const oct = computeMonth(s, '2026-10');
  assert.equal(oct.entries.length, 1);
  assert.equal(oct.entries[0].auto, false);
  assert.equal(oct.entries[0].amountCents, 33333);
  assert.equal(sep.entries.length, 1);
  assert.equal(computeMonth(s, '2026-09').entries[0].auto, true);

  assert.throws(() => addEntry(s, {
    date: '2026-10-10', description: 'Notebook Teste', amountCents: 33333, method: 'card',
    cardId, invoiceMonth: '2026-10', categoryId: 'cat-casa', purchaseId, installmentNumber: 2,
  }, ctx), /já está vinculada/);
  assert.throws(() => addEntry(s, {
    date: '2026-09-10', description: 'Notebook Teste', amountCents: 33333, method: 'card',
    cardId, invoiceMonth: '2026-09', categoryId: 'cat-casa', purchaseId, installmentNumber: 3,
  }, ctx), /vence na fatura de novembro de 2026/);
  assert.throws(() => removePurchase(s, { id: purchaseId }, ctx), /parcelas lançadas/);
});

test('recorrência entra no realizado, some com lançamento real vinculado e respeita pausa, término e exclusão', () => {
  let { s, ctx } = withCardAndDebtor();
  s = addRecurring(s, {
    description: 'Aluguel Teste', amountCents: 150000, categoryId: 'cat-moradia',
    method: 'pix', day: 5, startMonth: '2026-09', endMonth: '2026-10',
  }, ctx);
  const recurringId = s.recurring[0].id;
  assert.equal(computeMonth(s, '2026-08').entries.length, 0);
  assert.equal(computeMonth(s, '2026-09').entries[0].recurringId, recurringId);
  assert.equal(computeMonth(s, '2026-09').entries[0].auto, true);
  assert.equal(computeMonth(s, '2026-10').entries.length, 1);
  assert.equal(computeMonth(s, '2026-11').entries.length, 0);

  s = addEntry(s, {
    date: '2026-09-05', description: 'Aluguel Teste', amountCents: 152000, method: 'pix',
    categoryId: 'cat-moradia', recurringId,
  }, ctx);
  assert.equal(computeMonth(s, '2026-09').entries.length, 1);
  assert.equal(computeMonth(s, '2026-09').entries[0].auto, false);
  assert.equal(computeMonth(s, '2026-09').entries[0].amountCents, 152000);
  assert.equal(computeMonth(s, '2026-10').entries.length, 1);
  assert.equal(computeMonth(s, '2026-10').entries[0].auto, true);
  assert.throws(() => addEntry(s, {
    date: '2026-09-06', description: 'Aluguel Teste', amountCents: 100, method: 'pix',
    categoryId: 'cat-moradia', recurringId,
  }, ctx), /Já existe um lançamento vinculado/);

  s = setRecurringActive(s, { id: recurringId, active: false }, ctx);
  assert.equal(computeMonth(s, '2026-10').entries.length, 0);
  s = setRecurringActive(s, { id: recurringId, active: true }, ctx);
  assert.equal(computeMonth(s, '2026-10').entries.length, 1);
  s = skipAutoOccurrence(s, { kind: 'recurring', recurringId, month: '2026-10' }, ctx);
  assert.equal(computeMonth(s, '2026-10').entries.length, 0);
  assert.equal(computeMonth(s, '2026-09').entries.length, 1);
  s = removeRecurring(s, { id: recurringId }, ctx);
  assert.equal(s.recurring.length, 0);
  assert.equal(s.entries[0].recurringId, undefined);
  assert.equal(computeMonth(s, '2026-10').entries.length, 0);
});

test('competência: cartão entra no mês da fatura; débito/PIX entram no mês da data', () => {
  let { s, ctx, cardId } = withCardAndDebtor();
  s = addEntry(s, {
    date: '2026-08-30', description: 'Compra cartão', amountCents: 10000, method: 'card',
    cardId, invoiceMonth: '2026-10', categoryId: 'cat-casa',
  }, ctx);
  s = addEntry(s, {
    date: '2026-08-30', description: 'Compra pix', amountCents: 2500, method: 'pix',
    categoryId: 'cat-mercado',
  }, ctx);
  assert.equal(computeMonth(s, '2026-08').entries.length, 1);
  assert.equal(computeMonth(s, '2026-08').entries[0].description, 'Compra pix');
  assert.equal(computeMonth(s, '2026-10').entries.length, 1);
  assert.equal(computeMonth(s, '2026-10').entries[0].description, 'Compra cartão');
  assert.equal(computeMonth(s, '2026-09').entries.length, 0);
  assert.throws(() => addEntry(s, {
    date: '2026-08-30', description: 'Sem fatura', amountCents: 10000, method: 'card',
    cardId, categoryId: 'cat-casa',
  }, ctx), /mês de vencimento/);
});

test('reserva usada em gasto: limite pelo saldo, restante pelo salário e estorno ao excluir', () => {
  let { s, ctx, cardId } = withCardAndDebtor();
  s = addGoal(s, { name: 'Gatas', targetCents: 0 }, ctx);
  const goalId = s.goals[0].id;
  s = addAsset(s, { name: 'CDB', type: 'CDB', balanceCents: 0 }, ctx);
  const assetId = s.assets[0].id;
  s = contribute(s, { assetId, date: '2026-08-01', allocations: [{ goalId, amountCents: 5000 }] }, ctx);
  s = setBudget(s, { month: '2026-08', categoryId: 'cat-gatas', amountCents: 10000 }, ctx);

  s = addEntry(s, {
    date: '2026-08-12', description: 'Consulta', amountCents: 16000, method: 'pix',
    categoryId: 'cat-gatas', reserveUses: [{ goalId, amountCents: 12000 }],
  }, ctx);
  const entry = s.entries[0];
  assert.deepEqual(entry.reserveUses, [{ goalId, amountCents: 5000 }]);
  assert.equal(goalBalance(s, goalId), 0);
  assert.equal(s.assets.find((a) => a.id === assetId).balanceCents, 0);
  assert.equal(s.positions.length, 0);
  let m = computeMonth(s, '2026-08');
  assert.equal(m.reserveSpentTotalCents, 5000);
  assert.equal(m.salarySpentTotalCents, 11000);
  assert.equal(m.budgetRows[0].salarySpentCents, 11000);
  assert.equal(m.budgetRows[0].reserveSpentCents, 5000);
  assert.equal(m.budgetRows[0].remainingCents, -1000);
  assert.equal(m.budgetRows[0].overBudget, true);
  assert.equal(m.budgetRows[0].excessCents, 1000);
  assert.equal(m.budgetRows[0].totalSpentCents, 16000);
  assert.equal(s.events.filter((e) => e.type === 'withdrawal' && e.reason === 'reserve_spend').length, 1);

  // Excluir o lançamento desfaz a retirada da reserva.
  s = removeEntry(s, { id: entry.id }, ctx);
  assert.equal(goalBalance(s, goalId), 5000);
  assert.equal(s.assets.find((a) => a.id === assetId).balanceCents, 5000);
  assert.equal(s.positions[0].amountCents, 5000);
  assert.equal(s.events.filter((e) => e.type === 'withdrawal').length, 0);
});

test('reembolsável fica fora do orçamento, vira recebível e recebimento não é receita', () => {
  let { s, ctx, cardId, debtorId } = withCardAndDebtor();
  s = setBudget(s, { month: '2026-08', categoryId: 'cat-casa', amountCents: 30000 }, ctx);
  s = addIncome(s, { month: '2026-08', label: 'Salário', amountCents: 500000 }, ctx);
  s = addEntry(s, {
    date: '2026-08-04', description: 'Compra doméstica', amountCents: 20000, method: 'card',
    cardId, invoiceMonth: '2026-08', categoryId: 'cat-casa',
  }, ctx);
  s = addEntry(s, {
    date: '2026-08-05', description: 'Compra para terceiro', amountCents: 24000, method: 'card',
    cardId, invoiceMonth: '2026-08', categoryId: 'cat-casa', reimbursable: true, debtorId,
  }, ctx);
  assert.equal(s.receivables.length, 1);
  assert.equal(s.receivables[0].amountCents, 24000);
  assert.equal(s.receivables[0].settled, false);
  let m = computeMonth(s, '2026-08');
  assert.equal(m.salarySpentTotalCents, 20000);
  assert.equal(m.reimbursableTotalCents, 24000);
  assert.equal(m.budgetRows.find((r) => r.categoryId === 'cat-casa').salarySpentCents, 20000);
  assert.equal(m.incomeTotalCents, 500000);
  const invoice = m.cardInvoices.find((i) => i.cardId === cardId);
  assert.equal(invoice.totalCents, 44000);
  assert.equal(invoice.domesticCents, 20000);
  assert.equal(invoice.reimbursableCents, 24000);

  s = settleReceivable(s, { id: s.receivables[0].id, date: '2026-08-10' }, ctx);
  assert.equal(s.receivables[0].settled, true);
  m = computeMonth(s, '2026-08');
  assert.equal(m.incomeTotalCents, 500000);
  assert.equal(m.receivables, undefined);
  assert.equal(s.events.filter((e) => e.type === 'receivable_settlement').length, 1);
  assert.throws(() => removeEntry(s, { id: s.receivables[0].entryId }, ctx), /já foi recebido/);
  assert.throws(() => settleReceivable(s, { id: s.receivables[0].id }, ctx), /já foi recebido/);

  assert.throws(() => addEntry(s, {
    date: '2026-08-06', description: 'Sem devedor', amountCents: 1000, method: 'pix',
    categoryId: 'cat-casa', reimbursable: true,
  }, ctx), /devedor/);
  assert.throws(() => addEntry(s, {
    date: '2026-08-06', description: 'Crédito reembolsável', amountCents: -1000, method: 'pix',
    categoryId: 'cat-casa', reimbursable: true, debtorId,
  }, ctx), /não pode ser reembolsável/);
  assert.throws(() => addEntry(s, {
    date: '2026-08-06', description: 'Reembolsável com reserva', amountCents: 1000, method: 'pix',
    categoryId: 'cat-casa', reimbursable: true, debtorId, reserveUses: [{ goalId: 'x', amountCents: 500 }],
  }, ctx), /não pode usar reserva/);
});

test('excluir reembolsável em aberto remove o recebível e estorno reduz consumo', () => {
  let { s, ctx, cardId, debtorId } = withCardAndDebtor();
  s = addEntry(s, {
    date: '2026-08-04', description: 'Reembolsável', amountCents: 5000, method: 'card',
    cardId, invoiceMonth: '2026-08', categoryId: 'cat-casa', reimbursable: true, debtorId,
  }, ctx);
  assert.equal(s.receivables.length, 1);
  s = removeEntry(s, { id: s.entries[0].id }, ctx);
  assert.equal(s.receivables.length, 0);
  assert.equal(s.entries.length, 0);

  s = addEntry(s, {
    date: '2026-08-04', description: 'Compra', amountCents: 10000, method: 'pix', categoryId: 'cat-mercado',
  }, ctx);
  s = addEntry(s, {
    date: '2026-08-05', description: 'Estorno', amountCents: -2500, method: 'pix', categoryId: 'cat-mercado',
  }, ctx);
  const m = computeMonth(s, '2026-08');
  assert.equal(m.salarySpentTotalCents, 7500);
  assert.equal(m.budgetRows.find((r) => r.categoryId === 'cat-mercado').salarySpentCents, 7500);
});

test('editar lançamento corrige campos, competência e orçamento sem trocar a identidade', () => {
  let { s, ctx, cardId } = withCardAndDebtor();
  s = setBudget(s, { month: '2026-08', categoryId: 'cat-mercado', amountCents: 50000 }, ctx);
  s = addEntry(s, {
    date: '2026-08-10', description: 'Compra original', amountCents: 10000, method: 'pix',
    categoryId: 'cat-mercado', source: 'import', batchId: 'batch-teste',
  }, ctx);
  const id = s.entries[0].id;
  const createdAt = s.entries[0].createdAt;

  s = updateEntry(s, {
    id, date: '2026-08-12', description: 'Compra corrigida', amountCents: 12000,
    method: 'pix', categoryId: 'cat-casa',
  }, ctx);
  assert.equal(s.entries.length, 1);
  assert.equal(s.entries[0].id, id);
  assert.equal(s.entries[0].createdAt, createdAt);
  assert.equal(s.entries[0].source, 'import');
  assert.equal(s.entries[0].batchId, 'batch-teste');
  assert.equal(s.entries[0].description, 'Compra corrigida');
  assert.equal(s.entries[0].amountCents, 12000);
  assert.equal(s.entries[0].categoryId, 'cat-casa');
  assert.equal(computeMonth(s, '2026-08').budgetRows.find((r) => r.categoryId === 'cat-mercado').salarySpentCents, 0);
  assert.equal(computeMonth(s, '2026-08').budgetRows.find((r) => r.categoryId === 'cat-casa').salarySpentCents, 12000);

  // Trocar para cartão muda a competência para o mês da fatura; voltar para PIX limpa o cartão.
  s = updateEntry(s, {
    id, date: '2026-08-12', description: 'Compra corrigida', amountCents: 12000,
    method: 'card', cardId, invoiceMonth: '2026-09', categoryId: 'cat-casa',
  }, ctx);
  assert.equal(s.entries[0].competenceMonth, '2026-09');
  assert.equal(s.entries[0].cardId, cardId);
  assert.equal(computeMonth(s, '2026-08').entries.length, 0);
  assert.equal(computeMonth(s, '2026-09').entries.length, 1);
  s = updateEntry(s, {
    id, date: '2026-08-12', description: 'Compra corrigida', amountCents: 12000,
    method: 'pix', categoryId: 'cat-casa',
  }, ctx);
  assert.equal(s.entries[0].competenceMonth, '2026-08');
  assert.equal(s.entries[0].cardId, null);
  assert.throws(() => updateEntry(s, {
    id: 'nao-existe', date: '2026-08-12', description: 'X', amountCents: 100, method: 'pix', categoryId: 'cat-casa',
  }, ctx), /não encontrado/);
});

test('editar reembolsável sincroniza o recebível e protege recebível já recebido', () => {
  let { s, ctx, debtorId } = withCardAndDebtor();
  s = addEntry(s, {
    date: '2026-08-04', description: 'Para terceiro', amountCents: 24000, method: 'pix',
    categoryId: 'cat-casa', reimbursable: true, debtorId,
  }, ctx);
  const entryId = s.entries[0].id;
  const receivableId = s.receivables[0].id;

  // Alterar valor mantém o mesmo recebível em aberto, recalculado.
  s = updateEntry(s, {
    id: entryId, date: '2026-08-05', description: 'Para terceiro corrigido', amountCents: 30000,
    method: 'pix', categoryId: 'cat-casa', reimbursable: true, debtorId,
  }, ctx);
  assert.equal(s.receivables.length, 1);
  assert.equal(s.receivables[0].id, receivableId);
  assert.equal(s.receivables[0].amountCents, 30000);
  assert.equal(computeMonth(s, '2026-08').reimbursableTotalCents, 30000);

  // Desmarcar reembolsável remove o recebível em aberto e traz o gasto para o orçamento.
  s = updateEntry(s, {
    id: entryId, date: '2026-08-05', description: 'Para terceiro corrigido', amountCents: 30000,
    method: 'pix', categoryId: 'cat-casa', reimbursable: false,
  }, ctx);
  assert.equal(s.receivables.length, 0);
  assert.equal(computeMonth(s, '2026-08').salarySpentTotalCents, 30000);

  // Remarcar cria novo recebível em aberto; após baixa, só campos não financeiros podem mudar.
  s = updateEntry(s, {
    id: entryId, date: '2026-08-05', description: 'Para terceiro corrigido', amountCents: 30000,
    method: 'pix', categoryId: 'cat-casa', reimbursable: true, debtorId,
  }, ctx);
  assert.equal(s.receivables.length, 1);
  s = settleReceivable(s, { id: s.receivables[0].id, date: '2026-08-10' }, ctx);
  const settledId = s.receivables[0].id;
  s = updateEntry(s, {
    id: entryId, date: '2026-08-05', description: 'Reclassificado', amountCents: 30000,
    method: 'pix', categoryId: 'cat-outros', reimbursable: true, debtorId,
  }, ctx);
  assert.equal(s.receivables.length, 1);
  assert.equal(s.receivables[0].id, settledId);
  assert.equal(s.receivables[0].settled, true);

  const before = JSON.stringify(s.entries);
  assert.throws(() => updateEntry(s, {
    id: entryId, date: '2026-08-05', description: 'Reclassificado', amountCents: 31000,
    method: 'pix', categoryId: 'cat-outros', reimbursable: true, debtorId,
  }, ctx), /já foi recebido/);
  assert.throws(() => updateEntry(s, {
    id: entryId, date: '2026-08-05', description: 'Reclassificado', amountCents: 30000,
    method: 'pix', categoryId: 'cat-outros', reimbursable: false,
  }, ctx), /já foi recebido/);
  assert.equal(JSON.stringify(s.entries), before);
  assert.equal(s.receivables.length, 1);
  assert.equal(s.receivables[0].settled, true);
});

test('editar lançamento com reserva devolve e reaplica a retirada sem duplicar eventos', () => {
  let { s, ctx, debtorId } = withCardAndDebtor();
  s = addGoal(s, { name: 'Gatas', targetCents: 0 }, ctx);
  const goalId = s.goals[0].id;
  s = addAsset(s, { name: 'CDB', type: 'CDB', balanceCents: 0 }, ctx);
  const assetId = s.assets[0].id;
  s = contribute(s, { assetId, date: '2026-08-01', allocations: [{ goalId, amountCents: 10000 }] }, ctx);
  s = addEntry(s, {
    date: '2026-08-12', description: 'Consulta', amountCents: 16000, method: 'pix',
    categoryId: 'cat-gatas', reserveUses: [{ goalId, amountCents: 6000 }],
  }, ctx);
  const id = s.entries[0].id;
  assert.equal(goalBalance(s, goalId), 4000);

  // Trocar o valor usado da reserva de 6.000 para 8.000.
  s = updateEntry(s, {
    id, date: '2026-08-12', description: 'Consulta', amountCents: 16000, method: 'pix',
    categoryId: 'cat-gatas', reserveUses: [{ goalId, amountCents: 8000 }],
  }, ctx);
  assert.equal(goalBalance(s, goalId), 2000);
  assert.equal(s.assets.find((a) => a.id === assetId).balanceCents, 2000);
  assert.equal(s.positions[0].amountCents, 2000);
  assert.deepEqual(s.entries[0].reserveUses, [{ goalId, amountCents: 8000 }]);
  assert.equal(s.events.filter((e) => e.type === 'withdrawal' && e.reason === 'reserve_spend').length, 1);

  // Remover o uso da reserva devolve tudo.
  s = updateEntry(s, {
    id, date: '2026-08-12', description: 'Consulta', amountCents: 16000, method: 'pix',
    categoryId: 'cat-gatas', reserveUses: [],
  }, ctx);
  assert.equal(goalBalance(s, goalId), 10000);
  assert.equal(s.assets.find((a) => a.id === assetId).balanceCents, 10000);
  assert.equal(s.entries[0].reserveUses.length, 0);
  assert.equal(s.events.filter((e) => e.type === 'withdrawal' && e.reason === 'reserve_spend').length, 0);
  assert.equal(computeMonth(s, '2026-08').salarySpentTotalCents, 16000);

  // Pedido de reserva maior que o lançamento fica limitado ao valor do lançamento.
  s = updateEntry(s, {
    id, date: '2026-08-12', description: 'Consulta', amountCents: 10000, method: 'pix',
    categoryId: 'cat-gatas', reserveUses: [{ goalId, amountCents: 15000 }],
  }, ctx);
  assert.deepEqual(s.entries[0].reserveUses, [{ goalId, amountCents: 10000 }]);
  assert.equal(goalBalance(s, goalId), 0);

  // Virar reembolsável devolve a reserva e não aceita reserva junto.
  assert.throws(() => updateEntry(s, {
    id, date: '2026-08-12', description: 'Consulta', amountCents: 10000, method: 'pix',
    categoryId: 'cat-gatas', reimbursable: true, debtorId, reserveUses: [{ goalId, amountCents: 1000 }],
  }, ctx), /não pode usar reserva/);
  s = updateEntry(s, {
    id, date: '2026-08-12', description: 'Consulta', amountCents: 10000, method: 'pix',
    categoryId: 'cat-gatas', reimbursable: true, debtorId, reserveUses: [],
  }, ctx);
  assert.equal(goalBalance(s, goalId), 10000);
  assert.equal(s.entries[0].reserveUses.length, 0);
  assert.equal(s.receivables[0].amountCents, 10000);
});

test('editar vínculo de parcela e recorrência ignora o próprio lançamento e impede duplicidade', () => {
  let { s, ctx, cardId } = withCardAndDebtor();
  s = addPurchase(s, {
    description: 'Notebook Teste', totalCents: 30000, installmentCount: 3,
    firstInvoiceMonth: '2026-08', cardId, categoryId: 'cat-casa',
  }, ctx);
  const purchaseId = s.purchases[0].id;
  s = addEntry(s, {
    date: '2026-08-10', description: 'Notebook Teste 1/3', amountCents: 10000, method: 'card',
    cardId, invoiceMonth: '2026-08', categoryId: 'cat-casa', purchaseId, installmentNumber: 1,
  }, ctx);
  const entryId = s.entries[0].id;

  // Editar mantendo o mesmo vínculo não conflita consigo mesmo.
  s = updateEntry(s, {
    id: entryId, date: '2026-08-11', description: 'Notebook Teste (1/3) corrigido', amountCents: 10000,
    method: 'card', cardId, invoiceMonth: '2026-08', categoryId: 'cat-casa', purchaseId, installmentNumber: 1,
  }, ctx);
  assert.equal(s.entries[0].purchaseId, purchaseId);
  assert.equal(s.entries[0].installmentNumber, 1);
  assert.equal(computeMonth(s, '2026-08').entries.some((e) => e.auto && e.purchaseId === purchaseId), false);

  // Outro lançamento ocupando a parcela 2 impede o vínculo duplicado.
  s = addEntry(s, {
    date: '2026-09-10', description: 'Notebook Teste 2/3', amountCents: 10000, method: 'card',
    cardId, invoiceMonth: '2026-09', categoryId: 'cat-casa', purchaseId, installmentNumber: 2,
  }, ctx);
  assert.throws(() => updateEntry(s, {
    id: entryId, date: '2026-08-11', description: 'Teste', amountCents: 10000,
    method: 'card', cardId, invoiceMonth: '2026-09', categoryId: 'cat-casa', purchaseId, installmentNumber: 2,
  }, ctx), /já está vinculada/);

  // Desvincular (PIX) limpa a parcela e faz a ocorrência automática 1/3 voltar.
  s = updateEntry(s, {
    id: entryId, date: '2026-08-11', description: 'Notebook avulso', amountCents: 10000,
    method: 'pix', categoryId: 'cat-casa',
  }, ctx);
  const unlinked = s.entries.find((e) => e.id === entryId);
  assert.equal(unlinked.purchaseId, undefined);
  assert.equal(unlinked.cardId, null);
  assert.equal(computeMonth(s, '2026-08').entries.some((e) => e.auto && e.installmentNumber === 1), true);

  // Recorrência: mesmo mês/registro não conflita consigo; outro mês já ocupado conflita.
  s = addRecurring(s, {
    description: 'Aluguel Teste', amountCents: 150000, categoryId: 'cat-moradia',
    method: 'pix', day: 5, startMonth: '2026-08',
  }, ctx);
  const recurringId = s.recurring[0].id;
  s = addEntry(s, {
    date: '2026-08-05', description: 'Aluguel Teste', amountCents: 150000, method: 'pix',
    categoryId: 'cat-moradia', recurringId,
  }, ctx);
  const augRecEntryId = s.entries.find((e) => e.recurringId === recurringId && e.competenceMonth === '2026-08').id;
  s = updateEntry(s, {
    id: augRecEntryId, date: '2026-08-06', description: 'Aluguel corrigido', amountCents: 150000,
    method: 'pix', categoryId: 'cat-moradia', recurringId,
  }, ctx);
  assert.equal(s.entries.find((e) => e.id === augRecEntryId).recurringId, recurringId);
  assert.equal(computeMonth(s, '2026-08').entries.some((e) => e.auto && e.recurringId === recurringId), false);
  s = addEntry(s, {
    date: '2026-09-05', description: 'Aluguel setembro', amountCents: 150000, method: 'pix',
    categoryId: 'cat-moradia', recurringId,
  }, ctx);
  const sepRecEntryId = s.entries.find((e) => e.recurringId === recurringId && e.competenceMonth === '2026-09').id;
  assert.throws(() => updateEntry(s, {
    id: augRecEntryId, date: '2026-09-06', description: 'Aluguel', amountCents: 150000,
    method: 'pix', categoryId: 'cat-moradia', recurringId,
  }, ctx), /Já existe um lançamento vinculado/);
  s = updateEntry(s, {
    id: sepRecEntryId, date: '2026-09-07', description: 'Aluguel setembro corrigido', amountCents: 155000,
    method: 'pix', categoryId: 'cat-moradia', recurringId,
  }, ctx);
  assert.equal(s.entries.find((e) => e.id === sepRecEntryId).amountCents, 155000);
  assert.equal(s.entries.filter((e) => e.recurringId === recurringId).length, 2);
});

test('totais do mês separam planejado, realizado e sobra realizada', () => {
  let { s, ctx, debtorId } = withCardAndDebtor();
  s = addIncome(s, { month: '2026-08', label: 'Salário', amountCents: 500000 }, ctx);
  s = addReceivedIncome(s, { date: '2026-08-05', description: 'Salário recebido', amountCents: 500000 }, ctx);
  s = setBudget(s, { month: '2026-08', categoryId: 'cat-mercado', amountCents: 200000 }, ctx);
  s = addEntry(s, {
    date: '2026-08-10', description: 'Mercado 1', amountCents: 30000, method: 'pix', categoryId: 'cat-mercado',
  }, ctx);
  s = addEntry(s, {
    date: '2026-08-11', description: 'Mercado 2', amountCents: 20000, method: 'pix', categoryId: 'cat-mercado',
  }, ctx);
  s = addEntry(s, {
    date: '2026-08-12', description: 'Para terceiro', amountCents: 7000, method: 'pix',
    categoryId: 'cat-mercado', reimbursable: true, debtorId,
  }, ctx);
  const m = computeMonth(s, '2026-08');
  assert.equal(m.budgetsTotalCents, 200000);
  assert.equal(m.salarySpentTotalCents, 50000);
  assert.equal(m.domesticSpentTotalCents, 50000);
  assert.equal(m.reimbursableTotalCents, 7000);
  assert.equal(m.plannedLeftoverCents, 300000);
  assert.equal(m.receivedIncomeTotalCents, 500000);
  assert.equal(m.realizedLeftoverCents, 450000);
});

test('receitas recebidas: adicionar, editar e remover', () => {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = addReceivedIncome(s, { date: '2026-08-05', description: 'Salário', amountCents: 500000 }, ctx);
  const id = s.receivedIncomes[0].id;
  assert.equal(s.receivedIncomes[0].amountCents, 500000);
  assert.equal(computeMonth(s, '2026-08').receivedIncomeTotalCents, 500000);
  s = updateReceivedIncome(s, { id, date: '2026-08-06', description: 'Salário corrigido', amountCents: 520000 }, ctx);
  assert.equal(s.receivedIncomes[0].description, 'Salário corrigido');
  assert.equal(computeMonth(s, '2026-08').receivedIncomeTotalCents, 520000);
  assert.equal(computeMonth(s, '2026-09').receivedIncomeTotalCents, 0);
  assert.throws(() => addReceivedIncome(s, { date: '2026-08-05', description: 'Zero', amountCents: 0 }, ctx), /maior que zero/);
  s = removeReceivedIncome(s, { id }, ctx);
  assert.equal(s.receivedIncomes.length, 0);
  assert.throws(() => removeReceivedIncome(s, { id }, ctx), /não encontrada/);
});

test('categorias têm cor: padrão, nova automática, edição e documento antigo completa', () => {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  assert.ok(s.categories.every((c) => /^#[0-9a-f]{6}$/.test(c.color)));
  assert.equal(new Set(s.categories.map((c) => c.color)).size, s.categories.length);

  s = addCategory(s, { name: 'Nova', group: 'Teste' }, ctx);
  const added = s.categories.find((c) => c.name === 'Nova');
  assert.match(added.color, /^#[0-9a-f]{6}$/);
  assert.equal(s.categories.filter((c) => c.color === added.color).length, 1);

  s = updateCategory(s, { id: added.id, name: 'Nova 2', group: 'Teste', color: '#123456' }, ctx);
  assert.equal(s.categories.find((c) => c.id === added.id).color, '#123456');
  assert.throws(() => addCategory(s, { name: 'Cor ruim', group: 'Teste', color: 'azul' }, ctx), /Cor inválida/);
  assert.throws(() => updateCategory(s, { id: added.id, name: 'Nova 2', group: 'Teste', color: '#12' }, ctx), /Cor inválida/);

  // Documento legado sem cor recebe cores distintas na validação, sem mudar ids.
  const legacy = createEmptyState(ctx.now());
  legacy.categories = legacy.categories.map(({ color, ...rest }) => rest);
  const checked = validateStateDoc(legacy);
  assert.equal(checked.ok, true);
  assert.ok(checked.state.categories.every((c) => /^#[0-9a-f]{6}$/.test(c.color)));
  assert.equal(new Set(checked.state.categories.map((c) => c.color)).size, checked.state.categories.length);
  assert.deepEqual(checked.state.categories.map((c) => c.id), legacy.categories.map((c) => c.id));
});

test('editar categoria de uma parcela propaga para a compra e todas as parcelas lançadas', () => {
  let { s, ctx, cardId } = withCardAndDebtor();
  s = addPurchase(s, {
    description: 'Parcelado Teste', totalCents: 30000, installmentCount: 3,
    firstInvoiceMonth: '2026-08', cardId, categoryId: 'cat-casa',
  }, ctx);
  const purchaseId = s.purchases[0].id;
  s = addEntry(s, {
    date: '2026-08-10', description: 'Parcelado Teste (1/3)', amountCents: 10000, method: 'card',
    cardId, invoiceMonth: '2026-08', categoryId: 'cat-casa', purchaseId, installmentNumber: 1,
  }, ctx);
  s = addEntry(s, {
    date: '2026-09-10', description: 'Parcelado Teste (2/3)', amountCents: 10000, method: 'card',
    cardId, invoiceMonth: '2026-09', categoryId: 'cat-casa', purchaseId, installmentNumber: 2,
  }, ctx);
  s = addEntry(s, {
    date: '2026-08-11', description: 'Avulso', amountCents: 1000, method: 'pix', categoryId: 'cat-casa',
  }, ctx);
  const first = s.entries.find((e) => e.installmentNumber === 1);
  const second = s.entries.find((e) => e.installmentNumber === 2);
  const avulso = s.entries.find((e) => e.description === 'Avulso');

  s = updateEntry(s, {
    id: first.id, date: first.date, description: first.description, amountCents: first.amountCents,
    method: 'card', cardId, invoiceMonth: '2026-08', categoryId: 'cat-lazer',
    purchaseId, installmentNumber: 1,
  }, ctx);
  assert.equal(s.purchases.find((p) => p.id === purchaseId).categoryId, 'cat-lazer');
  assert.equal(s.entries.find((e) => e.id === first.id).categoryId, 'cat-lazer');
  assert.equal(s.entries.find((e) => e.id === second.id).categoryId, 'cat-lazer');
  assert.equal(s.entries.find((e) => e.id === avulso.id).categoryId, 'cat-casa');
  const october = computeMonth(s, '2026-10').entries.find((entry) => entry.auto && entry.installmentNumber === 3);
  assert.equal(october.categoryId, 'cat-lazer');

  // Editar um lançamento avulso não altera a compra parcelada.
  s = updateEntry(s, {
    id: avulso.id, date: '2026-08-11', description: 'Avulso', amountCents: 1000,
    method: 'pix', categoryId: 'cat-outros',
  }, ctx);
  assert.equal(s.purchases.find((p) => p.id === purchaseId).categoryId, 'cat-lazer');
  assert.equal(s.entries.find((e) => e.id === second.id).categoryId, 'cat-lazer');
  assert.equal(s.entries.find((e) => e.id === avulso.id).categoryId, 'cat-outros');
});

test('regras: padrão mais longo vence e empate fica com a regra mais antiga', () => {
  let { s, ctx } = withCardAndDebtor();
  s = addRule(s, { pattern: 'mercado', categoryId: 'cat-mercado' }, ctx);
  s = addRule(s, { pattern: 'mercado bom', categoryId: 'cat-restaurantes' }, ctx);
  s = addRule(s, { pattern: 'bom exemplo', categoryId: 'cat-lazer' }, ctx);
  s = addRule(s, { pattern: 'exemplo', categoryId: 'cat-casa' }, ctx);
  assert.equal(s.rules.length, 4);
  // "mercado bom" e "bom exemplo" têm o mesmo comprimento; a regra mais antiga vence.
  assert.equal(matchRule(s, 'Mercado Bom Exemplo').categoryId, 'cat-restaurantes');
  assert.equal(matchRule(s, 'Outro Estabelecimento Exemplo').categoryId, 'cat-casa');
  assert.equal(matchRule(s, 'Sem correspondência'), null);
  assert.throws(() => addRule(s, { pattern: 'mercado', categoryId: 'cat-casa' }, ctx), /já existe/i);
});

test('categorias, cartões e regras protegem vínculos', () => {
  let { s, ctx, cardId } = withCardAndDebtor();
  s = addCategory(s, { name: 'Pet', group: 'Gatas' }, ctx);
  assert.equal(s.categories.some((c) => c.name === 'Pet'), true);
  assert.throws(() => addCategory(s, { name: 'pet', group: 'X' }, ctx), /já existe/i);
  const catOutros = s.categories.find((c) => c.id === 'cat-outros').id;
  s = addRule(s, { pattern: 'pet', categoryId: catOutros }, ctx);
  assert.throws(() => removeCategory(s, { id: 'cat-outros' }, ctx), /em uso/);
  assert.throws(() => addCard(s, { name: 'Cartão Teste' }, ctx), /já existe/i);
  s = addEntry(s, {
    date: '2026-08-01', description: 'Compra', amountCents: 100, method: 'card', cardId,
    invoiceMonth: '2026-08', categoryId: 'cat-outros',
  }, ctx);
  assert.throws(() => removeCard(s, { id: cardId }, ctx), /em uso/);
  assert.throws(() => addEntry(s, { date: '2026-08-01', description: 'X', amountCents: 100, method: 'pix', categoryId: 'nao' }, ctx), /categoria/i);
});
