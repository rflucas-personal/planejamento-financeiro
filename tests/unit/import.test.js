import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx } from './helpers.js';
import { createEmptyState } from '../../app/js/core/model.js';
import { addCard, addDebtor, addRule, addPurchase, addRecurring, addEntry } from '../../app/js/core/planning.js';
import { previewImport, importCsv, parseCsv } from '../../app/js/core/import.js';
import { computeMonth, receivableSummaries } from '../../app/js/core/selectors.js';

function baseState() {
  const ctx = makeCtx();
  let s = createEmptyState(ctx.now());
  s = addCard(s, { name: 'Cartão Teste' }, ctx);
  s = addDebtor(s, { name: 'Devedor Teste' }, ctx);
  s = addRule(s, { pattern: 'mercado', categoryId: 'cat-mercado' }, ctx);
  s = addRule(s, { pattern: 'mercado bom', categoryId: 'cat-restaurantes' }, ctx);
  return { s, ctx, cardId: s.cards[0].id, debtorId: s.debtors[0].id };
}

test('parser CSV aceita BOM, aspas, vírgula, ponto e vírgula e datas', () => {
  const parsed = parseCsv('\uFEFFdata;descricao;valor_centavos\r\n2026-08-01;"Loja; Exemplo";-1234\r\n');
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.records[0].fields, ['data', 'descricao', 'valor_centavos']);
  assert.deepEqual(parsed.records[1].fields, ['2026-08-01', 'Loja; Exemplo', '-1234']);
  assert.equal(parsed.records[1].line, 2);
  const quoted = parseCsv('data,descricao,valor_centavos\n2026-08-01,"Loja ""Especial""",-100\n');
  assert.equal(quoted.records[1].fields[1], 'Loja "Especial"');
  assert.equal(parseCsv('').ok, false);
  assert.equal(parseCsv('data,descricao\n"sem fim,-10').ok, false);
  assert.equal(parseCsv('\uFEFF').ok, false);
});

test('fatura de cartão: classificação por regra mais longa, parcelamento e sinal', () => {
  let { s, ctx, cardId } = baseState();
  const csv = [
    'data,descricao,valor_centavos,parcela,parcelas',
    '2026-07-03,Mercado Bom Exemplo,-10000,,',
    '12/07/2026,Loja Exemplo 02/06,-9990,2,6',
    '2026-07-08,Estorno Loja Exemplo,4500,,',
  ].join('\n');
  const preview = previewImport(s, {
    kind: 'card', text: csv, fileName: 'fatura-teste.csv', month: '2026-08', cardId,
  }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  assert.equal(preview.summary.newCount, 3);
  assert.equal(preview.summary.duplicateCount, 0);
  assert.equal(preview.summary.totalCents, 15490);
  assert.equal(preview.rows[0].status, 'new');
  const next = preview.nextState;
  assert.ok(next);
  assert.equal(next.entries.length, 3);
  assert.equal(next.purchases.length, 1);
  assert.equal(next.purchases[0].installmentCount, 6);
  assert.equal(next.purchases[0].firstInvoiceMonth, '2026-07');
  assert.equal(next.purchases[0].forecastFromMonth, '2026-09');
  assert.deepEqual(next.purchases[0].installmentAmounts, [9990, 9990, 9990, 9990, 9990, 9990]);
  const find = (desc) => next.entries.find((e) => e.description === desc);
  assert.equal(find('Mercado Bom Exemplo').categoryId, 'cat-restaurantes');
  assert.equal(find('Mercado Bom Exemplo').amountCents, 10000);
  assert.equal(find('Mercado Bom Exemplo').competenceMonth, '2026-08');
  assert.equal(find('Estorno Loja Exemplo').amountCents, -4500);
  const parcela = find('Loja Exemplo 02/06');
  assert.equal(parcela.purchaseId, next.purchases[0].id);
  assert.equal(parcela.installmentNumber, 2);
  assert.equal(parcela.installmentTotal, 6);
  assert.equal(parcela.amountCents, 9990);
  assert.equal(parcela.competenceMonth, '2026-08');
  assert.equal(next.importBatches.length, 1);
  assert.equal(next.importBatches[0].rowCount, 3);
  assert.equal(next.importBatches[0].totalCents, 15490);
  assert.equal(next.importBatches[0].fileName, 'fatura-teste.csv');
  assert.equal(next.importBatches[0].fingerprints.length, 3);

  // Parcela 2 já foi lançada; as parcelas automáticas começam na 3, em setembro.
  const sepAuto = computeMonth(next, '2026-09').entries;
  assert.equal(sepAuto.length, 1);
  assert.equal(sepAuto[0].auto, true);
  assert.equal(sepAuto[0].installmentNumber, 3);
  assert.equal(computeMonth(next, '2026-12').entries[0].installmentNumber, 6);
  assert.equal(computeMonth(next, '2027-01').entries.length, 0);
  const m = computeMonth(next, '2026-08');
  assert.equal(m.entries.length, 3);
  assert.equal(m.cardInvoices[0].totalCents, 15490);

  // Reimportar o mesmo arquivo não duplica nada.
  const again = previewImport(next, {
    kind: 'card', text: csv, month: '2026-08', cardId,
  }, ctx);
  assert.equal(again.ok, true);
  assert.equal(again.summary.newCount, 0);
  assert.equal(again.summary.duplicateCount, 3);
  assert.equal(again.rows.every((r) => r.status === 'duplicate'), true);
  assert.equal(again.nextState.entries.length, 3);
  assert.equal(again.nextState.importBatches.length, 1);
  const committed = importCsv(next, { kind: 'card', text: csv, month: '2026-08', cardId }, ctx);
  assert.equal(committed.state.entries.length, 3);
});

test('override de categoria e reembolsável é aplicado na pré-visualização', () => {
  let { s, ctx, cardId, debtorId } = baseState();
  const csv = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-02,Loja Qualquer,-5000,,\n';
  const preview = previewImport(s, {
    kind: 'card', text: csv, month: '2026-08', cardId,
    overrides: { 2: { categoryId: 'cat-lazer', reimbursable: true, debtorId } },
  }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  const next = preview.nextState;
  assert.equal(next.entries[0].categoryId, 'cat-lazer');
  assert.equal(next.entries[0].reimbursable, true);
  assert.equal(next.entries[0].debtorId, debtorId);
  assert.equal(next.receivables.length, 1);
  assert.equal(next.receivables[0].amountCents, 5000);
  assert.equal(computeMonth(next, '2026-08').salarySpentTotalCents, 0);
  assert.equal(computeMonth(next, '2026-08').reimbursableTotalCents, 5000);
  assert.equal(receivableSummaries(next)[0].debtorName, 'Devedor Teste');

  const bad = previewImport(s, {
    kind: 'card', text: csv, month: '2026-08', cardId,
    overrides: { 2: { reimbursable: true } },
  }, ctx);
  assert.equal(bad.ok, false);
  assert.equal(bad.rows[0].status, 'error');
  assert.match(bad.rows[0].reason, /devedor/i);
  assert.equal(bad.nextState, null);
});

test('linhas idênticas no mesmo arquivo recebem ordinais e não colidem', () => {
  let { s, ctx, cardId } = baseState();
  const csv = [
    'data,descricao,valor_centavos,parcela,parcelas',
    '2026-08-01,Café Exemplo,-1500,,',
    '2026-08-01,Café Exemplo,-1500,,',
  ].join('\n');
  const preview = previewImport(s, { kind: 'card', text: csv, month: '2026-08', cardId }, ctx);
  assert.equal(preview.ok, true);
  assert.equal(preview.summary.newCount, 2);
  assert.equal(preview.nextState.entries.length, 2);
  assert.notEqual(preview.nextState.entries[0].id, preview.nextState.entries[1].id);
  assert.equal(preview.nextState.importBatches[0].fingerprints.length, 2);
  assert.notEqual(preview.nextState.importBatches[0].fingerprints[0], preview.nextState.importBatches[0].fingerprints[1]);
  const again = previewImport(preview.nextState, { kind: 'card', text: csv, month: '2026-08', cardId }, ctx);
  assert.equal(again.summary.newCount, 0);
  assert.equal(again.summary.duplicateCount, 2);
});

test('importação de faturas seguintes vincula a parcela à compra existente', () => {
  let { s, ctx, cardId } = baseState();
  const csv1 = 'data,descricao,valor_centavos,parcela,parcelas\n2026-07-15,Loja Exemplo 02/04,-5000,2,4\n';
  const p1 = previewImport(s, { kind: 'card', text: csv1, month: '2026-08', cardId }, ctx);
  assert.equal(p1.ok, true);
  let state = p1.nextState;
  assert.equal(state.purchases.length, 1);
  assert.equal(state.purchases[0].firstInvoiceMonth, '2026-07');
  assert.equal(state.purchases[0].forecastFromMonth, '2026-09');
  assert.equal(computeMonth(state, '2026-07').entries.length, 0);
  assert.equal(computeMonth(state, '2026-08').entries.length, 1);
  assert.equal(computeMonth(state, '2026-08').entries[0].auto, false);
  assert.equal(computeMonth(state, '2026-09').entries[0].auto, true);
  assert.equal(computeMonth(state, '2026-09').entries[0].installmentNumber, 3);
  assert.equal(computeMonth(state, '2026-10').entries[0].installmentNumber, 4);

  const csv2 = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-15,Loja Exemplo 03/04,-5000,3,4\n';
  const p2 = previewImport(state, { kind: 'card', text: csv2, month: '2026-09', cardId }, ctx);
  assert.equal(p2.ok, true, p2.errors.join('; '));
  state = p2.nextState;
  assert.equal(state.purchases.length, 1);
  assert.equal(state.entries.length, 2);
  const second = state.entries.find((e) => e.installmentNumber === 3);
  assert.equal(second.purchaseId, state.purchases[0].id);
  assert.match(p2.rows[0].action, /Vincula à compra/);
  const sepEntries = computeMonth(state, '2026-09').entries;
  assert.equal(sepEntries.length, 1);
  assert.equal(sepEntries[0].auto, false);
  assert.equal(computeMonth(state, '2026-10').entries.length, 1);
  assert.equal(computeMonth(state, '2026-10').entries[0].auto, true);
  assert.equal(computeMonth(state, '2026-10').entries[0].installmentNumber, 4);

  const p2again = previewImport(state, { kind: 'card', text: csv2, month: '2026-09', cardId }, ctx);
  assert.equal(p2again.summary.duplicateCount, 1);
  assert.equal(p2again.summary.newCount, 0);
});

test('importação vincula parcela a uma compra manual existente', () => {
  let { s, ctx, cardId } = baseState();
  s = addPurchase(s, {
    description: 'Loja Manual', totalCents: 20000, installmentCount: 4,
    firstInvoiceMonth: '2026-07', cardId, categoryId: 'cat-casa',
  }, ctx);
  const manualId = s.purchases[0].id;
  const csv = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-15,Loja Manual 03/04,-5000,3,4\n';
  const preview = previewImport(s, { kind: 'card', text: csv, month: '2026-09', cardId }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  assert.equal(preview.nextState.purchases.length, 1);
  assert.equal(preview.nextState.entries[0].purchaseId, manualId);
  assert.equal(preview.nextState.entries[0].installmentNumber, 3);
  const sep = computeMonth(preview.nextState, '2026-09').entries;
  assert.equal(sep.length, 1);
  assert.equal(sep[0].auto, false);
  const oct = computeMonth(preview.nextState, '2026-10').entries;
  assert.equal(oct.length, 1);
  assert.equal(oct[0].auto, true);
});

test('débito/PIX/dinheiro usa o mês da data, regra ou categoria padrão e sinais', () => {
  let { s, ctx } = baseState();
  s = addRule(s, { pattern: 'padaria', categoryId: 'cat-restaurantes' }, ctx);
  const csv = [
    'data,descricao,valor_centavos,forma',
    '05/08/2026,Padaria Exemplo,-2450,pix',
    '2026-08-06,Táxi Exemplo,-3800,dinheiro',
    '2026-08-07,Devolução Exemplo,500,debito',
  ].join('\n');
  const preview = previewImport(s, {
    kind: 'cash', text: csv, defaultCategoryId: 'cat-outros',
  }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  assert.equal(preview.summary.newCount, 3);
  assert.equal(preview.summary.totalCents, 5750);
  const next = preview.nextState;
  const padaria = next.entries.find((e) => e.description === 'Padaria Exemplo');
  assert.equal(padaria.categoryId, 'cat-restaurantes');
  assert.equal(padaria.method, 'pix');
  assert.equal(padaria.competenceMonth, '2026-08');
  assert.equal(padaria.amountCents, 2450);
  const taxi = next.entries.find((e) => e.description === 'Táxi Exemplo');
  assert.equal(taxi.method, 'cash');
  assert.equal(taxi.categoryId, 'cat-outros');
  const devolucao = next.entries.find((e) => e.description === 'Devolução Exemplo');
  assert.equal(devolucao.method, 'debit');
  assert.equal(devolucao.amountCents, -500);
  assert.equal(next.purchases.length, 0);
  assert.equal(next.importBatches[0].kind, 'cash');
  assert.equal(next.importBatches[0].month, null);
  assert.equal(computeMonth(next, '2026-08').entries.length, 3);
  const again = previewImport(next, { kind: 'cash', text: csv, defaultCategoryId: 'cat-outros' }, ctx);
  assert.equal(again.summary.newCount, 0);
  assert.equal(again.summary.duplicateCount, 3);
});

test('erros de formato bloqueiam a importação inteira e são localizados por linha', () => {
  let { s, ctx, cardId } = baseState();
  const csv = [
    'data,descricao,valor_centavos,parcela,parcelas',
    '2026-08-01,Linha válida,-1000,,',
    '2026-13-40,Data inválida,-2000,,',
    '2026-08-03,Valor decimal,-12.50,,',
    '2026-08-04,Coluna faltando',
    '2026-08-05,Parcela sozinha,-3000,2,',
    '2026-08-06,Total parcelas inválido,-3000,1,99',
    '2026-08-07,Estorno parcelado,3000,1,4',
  ].join('\n');
  const preview = previewImport(s, { kind: 'card', text: csv, month: '2026-08', cardId }, ctx);
  assert.equal(preview.ok, false);
  assert.equal(preview.nextState, null);
  assert.equal(preview.summary.errorCount, 6);
  assert.equal(preview.rows.filter((r) => r.status === 'error').length, 6);
  assert.equal(preview.rows[1].status, 'error');
  assert.match(preview.rows[1].reason, /Data inválida/);
  assert.match(preview.rows[2].reason, /inteiros/);
  assert.match(preview.rows[3].reason, /Número de colunas/);
  assert.match(preview.rows[4].reason, /juntas/);
  assert.match(preview.rows[5].reason, /entre 1 e 60/);
  assert.match(preview.rows[6].reason, /não pode ter marcador/);
  assert.throws(() => importCsv(s, { kind: 'card', text: csv, month: '2026-08', cardId }, ctx), /impedem/);
});

test('cabeçalho, cartão, mês, forma e linha vazia são validados', () => {
  let { s, ctx, cardId } = baseState();
  const noHeader = previewImport(s, { kind: 'card', text: 'data,descricao\n2026-08-01,X\n', month: '2026-08', cardId }, ctx);
  assert.equal(noHeader.ok, false);
  assert.match(noHeader.errors[0], /obrigatórias/);
  const noCard = previewImport(s, { kind: 'card', text: 'data,descricao,valor_centavos\n2026-08-01,X,-100\n', month: '2026-08' }, ctx);
  assert.equal(noCard.ok, false);
  assert.match(noCard.errors[0], /cartão/);
  const noMonth = previewImport(s, { kind: 'card', text: 'data,descricao,valor_centavos\n2026-08-01,X,-100\n', cardId }, ctx);
  assert.equal(noMonth.ok, false);
  assert.match(noMonth.errors[0], /mês de vencimento/);
  const onlyHeader = previewImport(s, { kind: 'card', text: 'data,descricao,valor_centavos\n', month: '2026-08', cardId }, ctx);
  assert.equal(onlyHeader.ok, false);
  assert.match(onlyHeader.errors[0], /não tem lançamentos/);
  const emptyText = previewImport(s, { kind: 'card', text: '   ', month: '2026-08', cardId }, ctx);
  assert.equal(emptyText.ok, false);
  const badForm = previewImport(s, {
    kind: 'cash', text: 'data,descricao,valor_centavos,forma\n2026-08-01,X,-100,boleto\n',
  }, ctx);
  assert.equal(badForm.ok, false);
  assert.match(badForm.rows[0].reason, /Forma inválida/);
  const cashParcela = previewImport(s, {
    kind: 'cash', text: 'data,descricao,valor_centavos,forma,parcela,parcelas\n2026-08-01,X,-100,pix,1,3\n',
  }, ctx);
  assert.equal(cashParcela.ok, false);
  assert.match(cashParcela.rows[0].reason, /só se aplica a faturas de cartão/);
  const zero = previewImport(s, { kind: 'card', text: 'data,descricao,valor_centavos\n2026-08-01,X,0\n', month: '2026-08', cardId }, ctx);
  assert.equal(zero.ok, false);
  assert.match(zero.rows[0].reason, /zero/);
  const quotedComma = previewImport(s, {
    kind: 'card', text: 'data;descricao;valor_centavos\n2026-08-01;"Loja; Exemplo";-1000\n', month: '2026-08', cardId,
  }, ctx);
  assert.equal(quotedComma.ok, true);
  assert.equal(quotedComma.rows[0].description, 'Loja; Exemplo');
});

test('parcelas e recorrências automáticas entram como realizadas do mês', () => {
  let { s, ctx, cardId } = baseState();
  s = addPurchase(s, {
    description: 'Parcelado Exemplo', totalCents: 30000, installmentCount: 3,
    firstInvoiceMonth: '2026-09', cardId, categoryId: 'cat-casa',
  }, ctx);
  s = addRecurring(s, {
    description: 'Assinatura Exemplo', amountCents: 2990, categoryId: 'cat-lazer',
    method: 'card', cardId, day: 10, startMonth: '2026-09',
  }, ctx);
  const m = computeMonth(s, '2026-09');
  assert.equal(m.entries.length, 2);
  assert.equal(m.entries.every((entry) => entry.auto && entry.competenceMonth === '2026-09'), true);
  const purchaseEntry = m.entries.find((entry) => entry.autoKind === 'installment');
  assert.equal(purchaseEntry.description, 'Parcelado Exemplo (1/3)');
  assert.equal(purchaseEntry.categoryId, 'cat-casa');
  assert.equal(purchaseEntry.amountCents, 10000);
  assert.equal(purchaseEntry.installmentNumber, 1);
  assert.equal(purchaseEntry.installmentTotal, 3);
  const recurringEntry = m.entries.find((entry) => entry.autoKind === 'recurring');
  assert.equal(recurringEntry.description, 'Assinatura Exemplo');
  assert.equal(recurringEntry.categoryId, 'cat-lazer');
  assert.equal(recurringEntry.amountCents, 2990);
  assert.equal(recurringEntry.date, '2026-09-10');
  // Já entram no realizado e no orçamento consumido.
  assert.equal(m.salarySpentTotalCents, 12990);
  assert.equal(m.domesticSpentTotalCents, 12990);
  assert.equal(m.autoTotalCents, 12990);
});

test('importação futura reconhece parcela e recorrência existentes, mantém a categoria e não duplica', () => {
  let { s, ctx, cardId } = baseState();
  s = addPurchase(s, {
    description: 'Loja Parcelada', totalCents: 30000, installmentCount: 3,
    firstInvoiceMonth: '2026-08', cardId, categoryId: 'cat-casa',
  }, ctx);
  s = addRecurring(s, {
    description: 'Streaming Exemplo', amountCents: 2990, categoryId: 'cat-lazer',
    method: 'card', cardId, day: 10, startMonth: '2026-08',
  }, ctx);
  const csv = [
    'data,descricao,valor_centavos,parcela,parcelas',
    '2026-08-10,Streaming Exemplo,-2990,,',
    '2026-08-15,Loja Parcelada 02/03,-10000,2,3',
  ].join('\n');
  const preview = previewImport(s, {
    kind: 'card', text: csv, month: '2026-09', cardId, defaultCategoryId: 'cat-outros',
  }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  assert.equal(preview.summary.newCount, 2);
  const recRow = preview.rows.find((row) => row.description === 'Streaming Exemplo');
  assert.equal(recRow.status, 'new');
  assert.equal(recRow.categoryId, 'cat-lazer');
  assert.match(recRow.action, /Vincula à recorrência/);
  const parcRow = preview.rows.find((row) => row.description === 'Loja Parcelada 02/03');
  assert.equal(parcRow.status, 'new');
  assert.equal(parcRow.categoryId, 'cat-casa');
  assert.match(parcRow.action, /Vincula à compra/);

  const next = preview.nextState;
  assert.equal(next.purchases.length, 1);
  assert.equal(next.recurring.length, 1);
  const streamEntry = next.entries.find((entry) => entry.description === 'Streaming Exemplo');
  assert.equal(streamEntry.recurringId, next.recurring[0].id);
  assert.equal(streamEntry.categoryId, 'cat-lazer');
  const parcEntry = next.entries.find((entry) => entry.description === 'Loja Parcelada 02/03');
  assert.equal(parcEntry.purchaseId, next.purchases[0].id);
  assert.equal(parcEntry.installmentNumber, 2);
  assert.equal(parcEntry.categoryId, 'cat-casa');
  assert.equal(computeMonth(next, '2026-09').entries.some((entry) => entry.auto), false);
  const octoberInstallments = computeMonth(next, '2026-10').entries.filter((entry) => entry.auto && entry.autoKind === 'installment');
  assert.equal(octoberInstallments.length, 1);
  assert.equal(octoberInstallments[0].installmentNumber, 3);

  // Outro arquivo com a mesma movimentação em data diferente: duplicado identificado, sem criar nada.
  const csv2 = [
    'data,descricao,valor_centavos,parcela,parcelas',
    '2026-08-11,Streaming Exemplo,-2990,,',
    '2026-08-16,Loja Parcelada 02/03,-10000,2,3',
  ].join('\n');
  const again = previewImport(next, {
    kind: 'card', text: csv2, month: '2026-09', cardId, defaultCategoryId: 'cat-outros',
  }, ctx);
  assert.equal(again.ok, true, again.errors.join('; '));
  assert.equal(again.summary.newCount, 0);
  assert.equal(again.summary.duplicateCount, 2);
  assert.equal(again.rows.every((row) => row.status === 'duplicate' && /mesma movimentação/.test(row.reason)), true);
  assert.equal(again.rows.find((row) => row.description === 'Streaming Exemplo').categoryId, 'cat-lazer');
  assert.equal(again.rows.find((row) => row.description === 'Loja Parcelada 02/03').categoryId, 'cat-casa');
  assert.equal(again.nextState.entries.length, next.entries.length);
});

test('importação de débito/PIX reconhece recorrência existente e mantém a categoria', () => {
  let { s, ctx } = baseState();
  s = addRecurring(s, {
    description: 'Internet Exemplo', amountCents: 10000, categoryId: 'cat-casa',
    method: 'pix', day: 10, startMonth: '2026-08',
  }, ctx);
  const csv = 'data,descricao,valor_centavos,forma\n2026-08-10,Internet Exemplo,-10000,pix\n';
  const preview = previewImport(s, {
    kind: 'cash', text: csv, defaultCategoryId: 'cat-outros',
  }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  assert.equal(preview.summary.newCount, 1);
  const row = preview.rows[0];
  assert.equal(row.categoryId, 'cat-casa');
  assert.match(row.action, /Vincula à recorrência/);
  const next = preview.nextState;
  assert.equal(next.entries[0].recurringId, next.recurring[0].id);
  assert.equal(next.entries[0].categoryId, 'cat-casa');
  assert.equal(computeMonth(next, '2026-08').entries.some((entry) => entry.auto && entry.recurringId === next.recurring[0].id), false);
  const again = previewImport(next, { kind: 'cash', text: csv, defaultCategoryId: 'cat-outros' }, ctx);
  assert.equal(again.summary.newCount, 0);
  assert.equal(again.summary.duplicateCount, 1);
  assert.match(again.rows[0].reason, /mesma movimentação/);
  assert.equal(again.rows[0].categoryId, 'cat-casa');
});

test('mais de uma importação no mesmo mês não repete movimentações idênticas', () => {
  let { s, ctx, cardId } = baseState();
  const csv1 = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-05,Mercado Exemplo,-5000,,\n';
  const first = previewImport(s, { kind: 'card', text: csv1, month: '2026-08', cardId }, ctx);
  assert.equal(first.ok, true, first.errors.join('; '));
  let state = first.nextState;
  assert.equal(state.entries.length, 1);

  // Outro arquivo no mesmo mês, mesma data/valor/forma com descrição equivalente.
  const csv2 = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-05,Mercado Exemplo Ltda,-5000,,\n';
  const second = previewImport(state, { kind: 'card', text: csv2, month: '2026-08', cardId }, ctx);
  assert.equal(second.ok, true, second.errors.join('; '));
  assert.equal(second.summary.newCount, 0);
  assert.equal(second.summary.duplicateCount, 1);
  assert.equal(second.rows[0].status, 'duplicate');
  assert.match(second.rows[0].reason, /mesma movimentação/i);
  assert.equal(second.rows[0].categoryId, state.entries[0].categoryId);
  assert.equal(second.nextState.entries.length, 1);

  // Mesma movimentação em outro dia do mês continua sendo lançamento distinto.
  const csv3 = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-06,Mercado Exemplo,-5000,,\n';
  const third = previewImport(state, { kind: 'card', text: csv3, month: '2026-08', cardId }, ctx);
  assert.equal(third.summary.newCount, 1);

  // Débito/PIX: duas importações no mesmo mês também reconhecem a mesma movimentação.
  const cash1 = 'data,descricao,valor_centavos,forma\n2026-08-05,Padaria Exemplo,-2000,pix\n';
  const c1 = previewImport(s, { kind: 'cash', text: cash1, defaultCategoryId: 'cat-outros' }, ctx);
  assert.equal(c1.ok, true, c1.errors.join('; '));
  const c2 = previewImport(c1.nextState, { kind: 'cash', text: cash1, defaultCategoryId: 'cat-outros' }, ctx);
  assert.equal(c2.summary.newCount, 0);
  assert.equal(c2.summary.duplicateCount, 1);
  assert.equal(c2.rows[0].status, 'duplicate');
  assert.match(c2.rows[0].reason, /mesma movimentação/i);
  assert.equal(c2.rows[0].categoryId, c1.nextState.entries[0].categoryId);
});

test('override de categoria em parcela importada propaga para a compra e parcelas existentes', () => {
  let { s, ctx, cardId } = baseState();
  s = addPurchase(s, {
    description: 'Loja Parcelada', totalCents: 30000, installmentCount: 3,
    firstInvoiceMonth: '2026-08', cardId, categoryId: 'cat-casa',
  }, ctx);
  const purchaseId = s.purchases[0].id;
  s = addEntry(s, {
    date: '2026-08-10', description: 'Loja Parcelada (1/3)', amountCents: 10000, method: 'card',
    cardId, invoiceMonth: '2026-08', categoryId: 'cat-casa', purchaseId, installmentNumber: 1,
  }, ctx);
  const csv = 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-15,Loja Parcelada 02/03,-10000,2,3\n';
  const preview = previewImport(s, {
    kind: 'card', text: csv, month: '2026-09', cardId,
    overrides: { 2: { categoryId: 'cat-lazer' } },
  }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  const next = preview.nextState;
  assert.equal(next.purchases.find((p) => p.id === purchaseId).categoryId, 'cat-lazer');
  assert.equal(next.entries.find((e) => e.installmentNumber === 1).categoryId, 'cat-lazer');
  assert.equal(next.entries.find((e) => e.installmentNumber === 2).categoryId, 'cat-lazer');
  const october = computeMonth(next, '2026-10').entries.find((entry) => entry.auto && entry.autoKind === 'installment');
  assert.equal(october.categoryId, 'cat-lazer');
});

test('importação de mês seguinte atualiza o valor da recorrência mesmo quando o valor varia', () => {
  let { s, ctx, cardId } = baseState();
  s = addRecurring(s, {
    description: 'Luz (BMB*LIGHT)', amountCents: 84041, categoryId: 'cat-casa',
    method: 'card', cardId, day: 18, startMonth: '2027-01',
  }, ctx);
  s = addRecurring(s, {
    description: 'Personal trainer', amountCents: 29400, categoryId: 'cat-saude',
    method: 'card', cardId, day: 10, startMonth: '2027-01',
  }, ctx);
  s = addRecurring(s, {
    description: 'Faxina casa', amountCents: 336000, categoryId: 'cat-casa',
    method: 'pix', day: 5, startMonth: '2027-01',
  }, ctx);
  const personal = s.recurring.find((r) => r.description === 'Personal trainer');
  // Mês anterior importado e vinculado ensina a descrição real do personal trainer.
  s = addEntry(s, {
    date: '2027-01-10', description: 'INFPAY* AMANDA LAURA', amountCents: 29400, method: 'card',
    cardId, invoiceMonth: '2027-01', categoryId: 'cat-saude', recurringId: personal.id,
  }, ctx);
  assert.equal(computeMonth(s, '2027-02').entries.filter((e) => e.auto).length, 3);

  // Fatura de fevereiro com valores diferentes do modelo em ambos os cartões.
  const cardCsv = [
    'data,descricao,valor_centavos,parcela,parcelas',
    '2027-01-18,BMB*LIGHT,-95000,,',
    '2027-01-10,INFPAY* AMANDA LAURA,-31000,,',
  ].join('\n');
  const preview = previewImport(s, {
    kind: 'card', text: cardCsv, month: '2027-02', cardId,
  }, ctx);
  assert.equal(preview.ok, true, preview.errors.join('; '));
  assert.equal(preview.summary.newCount, 2);
  assert.equal(preview.rows.every((row) => /Vincula à recorrência/.test(row.action)), true);
  const next = preview.nextState;
  const feb = computeMonth(next, '2027-02');
  const luz = feb.entries.find((entry) => entry.description === 'BMB*LIGHT');
  const personalEntry = feb.entries.find((entry) => entry.description === 'INFPAY* AMANDA LAURA');
  assert.equal(luz.amountCents, 95000);
  assert.equal(luz.categoryId, 'cat-casa');
  assert.equal(luz.auto, false);
  assert.equal(personalEntry.amountCents, 31000);
  assert.equal(personalEntry.categoryId, 'cat-saude');
  assert.equal(personalEntry.auto, false);
  // Não sobra a ocorrência automática do mesmo modelo no mês importado.
  assert.equal(feb.entries.filter((entry) => entry.auto && entry.recurringId === personal.id).length, 0);
  assert.equal(feb.entries.filter((entry) => entry.auto && entry.description.startsWith('Luz')).length, 0);
  // Os meses seguintes continuam usando o valor base do modelo.
  const mar = computeMonth(next, '2027-03');
  assert.equal(mar.entries.find((entry) => entry.auto && entry.description.startsWith('Luz')).amountCents, 84041);
  assert.equal(mar.entries.find((entry) => entry.auto && entry.recurringId === personal.id).amountCents, 29400);

  // PIX de faxina com valor diferente também assume o mês.
  const cashCsv = 'data,descricao,valor_centavos,forma\n2027-02-05,Faxina,-350000,pix\n';
  const cash = previewImport(next, { kind: 'cash', text: cashCsv }, ctx);
  assert.equal(cash.ok, true, cash.errors.join('; '));
  assert.equal(cash.summary.newCount, 1);
  assert.match(cash.rows[0].action, /Vincula à recorrência/);
  const febCash = computeMonth(cash.nextState, '2027-02');
  const faxina = febCash.entries.find((entry) => entry.description === 'Faxina');
  assert.equal(faxina.amountCents, 350000);
  assert.equal(faxina.categoryId, 'cat-casa');
  assert.equal(faxina.auto, false);
  assert.equal(febCash.entries.filter((entry) => entry.auto && entry.description === 'Faxina casa').length, 0);
  assert.equal(computeMonth(cash.nextState, '2027-03').entries.find((entry) => entry.auto && entry.description === 'Faxina casa').amountCents, 336000);
});
