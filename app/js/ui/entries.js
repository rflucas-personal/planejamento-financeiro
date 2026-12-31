// Tela Lançamentos: todos os movimentos com filtro e valores a receber.
import { METHOD_LABELS, normalizeText } from '../core/model.js';
import { monthShortLabel, formatDateShort } from '../core/month.js';
import { reservedAmount, receivableSummaries } from '../core/selectors.js';
import {
  esc, formatBRL, chip, icon, pageHead, emptyState, sectionHead,
} from './components.js';

function enrichEntries(state) {
  const categories = new Map(state.categories.map((c) => [c.id, c]));
  const cards = new Map(state.cards.map((c) => [c.id, c]));
  const debtors = new Map(state.debtors.map((d) => [d.id, d]));
  return state.entries
    .map((entry) => {
      const reservedCents = reservedAmount(entry);
      return {
        ...entry,
        categoryName: categories.get(entry.categoryId)?.name || 'Categoria removida',
        cardName: entry.cardId ? cards.get(entry.cardId)?.name || 'Cartão removido' : null,
        debtorName: entry.debtorId ? debtors.get(entry.debtorId)?.name || 'Devedor removido' : null,
        methodLabel: METHOD_LABELS[entry.method] || entry.method,
        reservedCents,
        salaryPartCents: entry.reimbursable ? 0 : entry.amountCents - reservedCents,
      };
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
}

function entriesTable(entries) {
  const rows = entries.map((entry) => {
    const badges = [];
    if (entry.reimbursable) badges.push(chip('Reembolsável', 'terra'));
    if (entry.reservedCents > 0) badges.push(chip('Reserva', 'blue'));
    const meta = [];
    if (entry.purchaseId) meta.push(`Parcela ${entry.installmentNumber}/${entry.installmentTotal}`);
    if (entry.recurringId) meta.push('Recorrente');
    if (entry.reimbursable) meta.push(`Fora do orçamento · ${entry.debtorName}`);
    else if (entry.reservedCents > 0) {
      meta.push(`Salário ${formatBRL(entry.salaryPartCents)} · Reserva ${formatBRL(entry.reservedCents)}`);
    }
    const method = entry.method === 'card' && entry.cardName
      ? `${entry.methodLabel} · ${entry.cardName}`
      : entry.methodLabel;
    const negative = entry.amountCents < 0;
    return `<tr>
      <td data-label="Data">${esc(formatDateShort(entry.date))}</td>
      <td data-label="Competência">${esc(monthShortLabel(entry.competenceMonth))}</td>
      <td data-label="Descrição">
        <div class="cell-main">
          <strong>${esc(entry.description)}</strong>
          ${badges.length || meta.length ? `<div class="cell-notes">${badges.join(' ')} ${meta.length ? `<span>${esc(meta.join(' · '))}</span>` : ''}</div>` : ''}
        </div>
      </td>
      <td data-label="Categoria">${esc(entry.categoryName)}</td>
      <td data-label="Forma">${esc(method)}</td>
      <td data-label="Valor" class="num${negative ? ' text-green-strong' : ''}">${esc(formatBRL(entry.amountCents))}</td>
      <td class="cell-actions" data-label="Ações">
        <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="edit-entry" data-id="${esc(entry.id)}" aria-label="Editar lançamento ${esc(entry.description)}" title="Editar lançamento">${icon('edit', 16)}</button>
        <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-delete-entry" data-id="${esc(entry.id)}" aria-label="Excluir lançamento ${esc(entry.description)}" title="Excluir lançamento">${icon('trash', 16)}</button>
      </td>
    </tr>`;
  }).join('');
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr>
          <th scope="col">Data</th><th scope="col">Competência</th><th scope="col">Descrição</th>
          <th scope="col">Categoria</th><th scope="col">Forma</th><th scope="col" class="num">Valor</th>
          <th scope="col"><span class="sr-only">Ações</span></th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </div>`;
}

function receivablesSection(state) {
  const receivables = receivableSummaries(state);
  const open = receivables.filter((r) => !r.settled);
  const settled = receivables.filter((r) => r.settled);
  const openTotal = open.reduce((acc, r) => acc + r.amountCents, 0);
  const settledTotal = settled.reduce((acc, r) => acc + r.amountCents, 0);

  const head = sectionHead({
    id: 'receivables-title',
    title: 'Valores a receber',
    subtitle: 'Compras para o Ateliê ou para outras pessoas ficam fora do orçamento doméstico. O recebimento apenas baixa o valor a receber; não é receita.',
  });

  if (receivables.length === 0) {
    return `<section class="section" aria-labelledby="receivables-title">
      ${head}
      ${emptyState({
        title: 'Nenhum valor a receber',
        text: 'Ao lançar uma despesa, marque “Reembolsável” e escolha o devedor. Ela não entra no orçamento e aparece aqui até ser recebida.',
        actions: '<button type="button" class="btn btn-sm" data-action="open-entry">Lançar despesa reembolsável</button>',
      })}
    </section>`;
  }

  const rows = receivables.map((r) => {
    const openState = !r.settled;
    return `<tr>
      <td data-label="Devedor">${esc(r.debtorName)}</td>
      <td data-label="Descrição">
        <div class="cell-main">
          <strong>${esc(r.description)}</strong>
          <div class="cell-notes"><span>Gasto em ${esc(formatDateShort(r.date))} · competência ${esc(monthShortLabel(r.competenceMonth))}</span></div>
        </div>
      </td>
      <td data-label="Valor" class="num">${esc(formatBRL(r.amountCents))}</td>
      <td data-label="Situação">
        ${openState ? chip('Em aberto', 'amber') : chip('Recebido', 'green')}
        ${!openState && r.settledDate ? `<div class="cell-notes"><span>Recebido em ${esc(formatDateShort(r.settledDate))}</span></div>` : ''}
      </td>
      <td class="cell-actions" data-label="Ações">
        ${openState
          ? `<button type="button" class="btn btn-sm" data-action="settle-receivable" data-id="${esc(r.id)}">${icon('check', 16)} Marcar recebido</button>`
          : '<span class="muted">—</span>'}
      </td>
    </tr>`;
  }).join('');

  return `<section class="section" aria-labelledby="receivables-title" data-testid="receivables-section">
    ${head}
    <div class="stat-line">
      <span>Em aberto: <strong data-testid="receivables-open-total">${esc(formatBRL(openTotal))}</strong> (${open.length})</span>
      <span>Já recebido: <strong>${esc(formatBRL(settledTotal))}</strong> (${settled.length})</span>
    </div>
    <div class="card table-card">
      <div class="table-wrap">
        <table class="data-table responsive-table">
          <thead><tr>
            <th scope="col">Devedor</th><th scope="col">Descrição</th><th scope="col" class="num">Valor</th>
            <th scope="col">Situação</th><th scope="col"><span class="sr-only">Ações</span></th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="table-note">Recebimentos não entram como receita planejada nem como gasto do salário.</p>
    </div>
  </section>`;
}

export function renderEntries(state, ui) {
  const filter = ui.entriesFilter;
  const all = enrichEntries(state);
  const months = [...new Set(state.entries.map((e) => e.competenceMonth))].sort().reverse();
  const query = normalizeText(filter.query);
  const visible = all.filter((entry) => {
    if (filter.month !== 'all' && entry.competenceMonth !== filter.month) return false;
    if (!query) return true;
    const haystack = normalizeText(`${entry.description} ${entry.categoryName} ${entry.debtorName || ''} ${entry.methodLabel}`);
    return haystack.includes(query);
  });

  const monthOptions = [`<option value="all"${filter.month === 'all' ? ' selected' : ''}>Todos os meses</option>`]
    .concat(months.map((m) => `<option value="${esc(m)}"${filter.month === m ? ' selected' : ''}>${esc(monthShortLabel(m))}</option>`))
    .join('');

  const hasFilter = filter.month !== 'all' || String(filter.query || '').trim() !== '';

  const head = pageHead({
    eyebrow: 'Lançamentos',
    title: 'Lançamentos e reembolsáveis',
    subtitle: 'Todos os gastos e estornos com a competência de cada um. O cartão entra no mês da fatura; débito, PIX e dinheiro entram no mês da data.',
    actions: `<button type="button" class="btn btn-primary" data-action="open-entry">${icon('plus', 18)} Lançar despesa</button>`,
  });

  const filterForm = `<form id="entries-filter" class="card filter-card" aria-label="Filtrar lançamentos">
    <div class="field">
      <label for="entries-query">Buscar</label>
      <input id="entries-query" name="entries-query" type="search" value="${esc(filter.query)}" placeholder="Descrição, categoria ou devedor" autocomplete="off">
    </div>
    <div class="field">
      <label for="entries-month">Competência</label>
      <select id="entries-month" name="entries-month">${monthOptions}</select>
    </div>
    <div class="filter-actions">
      <button type="submit" class="btn">Filtrar</button>
      ${hasFilter ? '<button type="button" class="btn btn-ghost" data-action="clear-entry-filter">Limpar filtros</button>' : ''}
    </div>
  </form>`;

  let listHtml;
  if (all.length === 0) {
    listHtml = emptyState({
      title: 'Nenhum lançamento ainda',
      text: 'Lance uma despesa manualmente ou importe a fatura do cartão e os gastos em débito/PIX.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-entry">${icon('plus', 16)} Lançar despesa</button><a class="btn btn-sm" href="#/importar">Importar</a>`,
    });
  } else if (visible.length === 0) {
    listHtml = emptyState({
      title: 'Nenhum lançamento encontrado',
      text: 'Ajuste a busca ou o filtro de competência para ver outros movimentos.',
      actions: '<button type="button" class="btn btn-sm" data-action="clear-entry-filter">Limpar filtros</button>',
    });
  } else {
    listHtml = `${entriesTable(visible)}
      <p class="table-summary">Mostrando ${visible.length} de ${all.length} lançamento(s).</p>`;
  }

  return `${head}
    ${receivablesSection(state)}
    <section class="section" aria-labelledby="all-entries-title">
      ${sectionHead({
        id: 'all-entries-title',
        title: 'Movimentos',
        subtitle: 'Filtre por competência ou busque pela descrição.',
      })}
      ${filterForm}
      ${listHtml}
    </section>`;
}
