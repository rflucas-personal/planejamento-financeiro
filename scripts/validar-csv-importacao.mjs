#!/usr/bin/env node
// Valida um CSV canônico de importação usando o mesmo núcleo do app.
// Uso: node scripts/validar-csv-importacao.mjs <fatura|debitos> <arquivo.csv> [--mes=AAAA-MM]
// Não lê nem grava dados do app; serve para agentes e para conferência manual.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createEmptyState } from '../app/js/core/model.js';
import { addCard } from '../app/js/core/planning.js';
import { previewImport } from '../app/js/core/import.js';

const args = process.argv.slice(2);
const kindArg = args.find((a) => !a.startsWith('--'));
const fileArg = args.filter((a) => !a.startsWith('--'))[1];
const mesArg = args.find((a) => a.startsWith('--mes='));
const invoiceMonth = mesArg ? mesArg.slice('--mes='.length) : '2026-01';

if (!kindArg || !fileArg || !['fatura', 'debitos'].includes(kindArg)) {
  console.error('Uso: node scripts/validar-csv-importacao.mjs <fatura|debitos> <arquivo.csv> [--mes=AAAA-MM]');
  console.error('  fatura  → CSV de fatura de cartão (data, descricao, valor_centavos, parcela, parcelas)');
  console.error('  debitos → CSV de débito/PIX/dinheiro (data, descricao, valor_centavos, forma)');
  process.exit(2);
}

let text;
try {
  text = readFileSync(fileArg, 'utf8');
} catch (error) {
  console.error(`Não foi possível ler ${fileArg}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

let counter = 0;
const ctx = {
  newId: (prefix = 'id') => `${prefix}-validacao-${++counter}`,
  now: () => '2026-01-01T00:00:00.000Z',
};

let state = createEmptyState(ctx.now());
state = addCard(state, { name: 'Cartão de validação', closingDay: 1, dueDay: 1 }, ctx);
const cardId = state.cards[0].id;
const kind = kindArg === 'fatura' ? 'card' : 'cash';

const preview = previewImport(state, {
  kind,
  text,
  fileName: basename(fileArg),
  month: kind === 'card' ? invoiceMonth : undefined,
  cardId: kind === 'card' ? cardId : undefined,
  defaultCategoryId: 'cat-outros',
}, ctx);

const fmt = (cents) => {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}R$ ${(abs / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

if (!preview.ok && preview.rows.length === 0) {
  console.error(`✗ ${fileArg}: ${preview.errors.join(' ')}`);
  process.exit(1);
}

const newRows = preview.rows.filter((r) => r.status === 'new');
const errorRows = preview.rows.filter((r) => r.status === 'error');
const totalCanonicalCents = newRows.reduce((sum, r) => sum - r.amountCents, 0);

console.log(`Tipo: ${kindArg} · Arquivo: ${basename(fileArg)}${kind === 'card' ? ` · Mês da fatura: ${invoiceMonth}` : ''}`);
console.log(`Linhas de dados: ${preview.rows.length} · Válidas: ${newRows.length} · Com erro: ${errorRows.length}`);
for (const row of preview.rows) {
  const status = row.status === 'new' ? 'ok' : 'ERRO';
  const parcela = row.installmentNumber ? ` · parcela ${row.installmentNumber}/${row.installmentTotal}` : '';
  const valor = row.amountCents === null ? '?' : fmt(-row.amountCents);
  const detalhe = row.status === 'error' ? ` — ${row.reason}` : '';
  console.log(`  [${status}] linha ${row.line}: ${row.date || '?'} · ${row.description || '(sem descrição)'} · ${valor}${parcela}${detalhe}`);
}
console.log(`Soma canônica (sinal de despesa): ${totalCanonicalCents} centavos = ${fmt(totalCanonicalCents)}`);
if (errorRows.length > 0 || preview.errors.length > 0) {
  if (preview.errors.length > 0) console.error(`✗ Erros gerais: ${preview.errors.join(' ')}`);
  console.error(`✗ ${errorRows.length} linha(s) com erro. Corrija antes de importar.`);
  process.exit(1);
}
console.log('✓ CSV válido para importação no app.');
