// Edição rápida de lançamento diretamente na linha da tabela.
import { METHOD_LABELS } from '../core/model.js';
import { formatAmountInput, parseAmountToCents } from '../core/money.js';
import { esc, categoryOptions, options, placeholderOption } from './components.js';

export function inlineEntryRow(entry, state, { showCompetence = false } = {}) {
  const method = entry.method === 'card' && entry.cardName
    ? `${entry.methodLabel || METHOD_LABELS[entry.method] || entry.method} · ${entry.cardName}`
    : (entry.methodLabel || METHOD_LABELS[entry.method] || entry.method);
  const debtorOptions = placeholderOption('Escolha o devedor')
    + options(state.debtors.map((debtor) => ({ value: debtor.id, label: debtor.name })), entry.debtorId || '');
  return `<tr class="inline-edit-row" data-inline-edit-id="${esc(entry.id)}">
    <td data-label="Data">
      <input type="date" class="inline-input" data-inline-field="date" value="${esc(entry.date)}" aria-label="Data do lançamento">
    </td>
    ${showCompetence ? `<td data-label="Competência">${esc(entry.competenceMonth)}</td>` : ''}
    <td data-label="Descrição">
      <div class="inline-stack">
        <input type="text" class="inline-input" data-inline-field="description" value="${esc(entry.description)}" aria-label="Descrição do lançamento" maxlength="140">
        <label class="check-inline">
          <input type="checkbox" data-inline-field="reimbursable"${entry.reimbursable ? ' checked' : ''}>
          <span>Reembolsável</span>
        </label>
        <select class="table-select inline-input" data-inline-field="debtorId" aria-label="Devedor"${entry.reimbursable ? '' : ' hidden'}>${debtorOptions}</select>
      </div>
    </td>
    <td data-label="Categoria">
      <select class="table-select inline-input" data-inline-field="categoryId" aria-label="Categoria do lançamento">${categoryOptions(state.categories, entry.categoryId)}</select>
    </td>
    <td data-label="Forma">${esc(method)}</td>
    <td data-label="Valor" class="num">
      <input type="text" inputmode="decimal" class="inline-input inline-amount" data-inline-field="amount" value="${esc(formatAmountInput(entry.amountCents))}" aria-label="Valor do lançamento">
    </td>
    <td class="cell-actions" data-label="Ações">
      <div class="row-actions">
        <button type="button" class="btn btn-sm btn-primary" data-action="save-inline-entry" data-id="${esc(entry.id)}">Salvar</button>
        <button type="button" class="btn btn-sm" data-action="cancel-inline-entry" data-id="${esc(entry.id)}">Cancelar</button>
        <button type="button" class="btn btn-sm btn-ghost" data-action="edit-entry" data-id="${esc(entry.id)}">Mais opções</button>
      </div>
    </td>
  </tr>`;
}

export function readInlineEntryParams(row, existing) {
  const field = (name) => row.querySelector(`[data-inline-field="${name}"]`);
  const dateEl = field('date');
  const descriptionEl = field('description');
  const categoryEl = field('categoryId');
  const amountEl = field('amount');
  const reimbursableEl = field('reimbursable');
  const debtorEl = field('debtorId');
  if (!(dateEl instanceof HTMLInputElement)
    || !(descriptionEl instanceof HTMLInputElement)
    || !(categoryEl instanceof HTMLSelectElement)
    || !(amountEl instanceof HTMLInputElement)) {
    throw new Error('Não foi possível ler a linha em edição. Recarregue a tela.');
  }
  const rawAmount = amountEl.value.trim();
  if (!rawAmount) throw new Error('Informe o valor do lançamento.');
  const amountCents = parseAmountToCents(rawAmount);
  if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 120,50 ou -45,00.');
  const reimbursable = reimbursableEl instanceof HTMLInputElement && reimbursableEl.checked;
  const debtorId = reimbursable && debtorEl instanceof HTMLSelectElement && debtorEl.value ? debtorEl.value : null;
  return {
    id: existing.id,
    date: dateEl.value,
    description: descriptionEl.value,
    amountCents,
    method: existing.method,
    cardId: existing.cardId,
    invoiceMonth: existing.method === 'card' ? existing.competenceMonth : undefined,
    categoryId: categoryEl.value,
    purchaseId: existing.purchaseId,
    installmentNumber: existing.installmentNumber,
    recurringId: existing.recurringId,
    reimbursable,
    debtorId,
    reserveUses: existing.reserveUses,
  };
}
