// Tela Mês: resumo, orçamentos, movimentos, faturas, próximos meses e reservas.
import {
  computeMonth, projectionRows, goalSummaries,
} from '../core/selectors.js';
import { addMonths, monthLabel, monthShortLabel } from '../core/month.js';
import { METHOD_LABELS, normalizeText } from '../core/model.js';
import {
  esc, formatBRL, formatDateShort, monthWithCapital, chip, icon,
  pageHead, emptyState, sectionHead, monthNav, categoryTag,
} from './components.js';
import { inlineEntryRow } from './inline-entry.js';

function progressBar({ label, value, max = 100, over = false, text = '' }) {
  const numeric = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  return `<progress class="budget-progress${over ? ' over' : ''}" max="${esc(max)}" value="${numeric}" aria-label="${esc(label)}${text ? `: ${esc(text)}` : ''}">${numeric}%</progress>`;
}

function budgetTable(rows) {
  const groups = new Map();
  for (const row of rows) {
    const group = row.goalName || 'Sem objetivo';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(row);
  }
  let body = '';
  for (const [group, groupRows] of groups) {
    body += `<tr class="group-row"><td colspan="5">${esc(group)}</td></tr>`;
    for (const row of groupRows) {
      const percent = row.budgetCents > 0
        ? Math.min(Math.round((Math.max(row.salarySpentCents, 0) / row.budgetCents) * 100), 100)
        : 0;
      const notes = [];
      if (row.overBudget) notes.push(`<span class="text-red">excedeu ${esc(formatBRL(row.excessCents))}</span>`);
      if (row.reserveSpentCents > 0) notes.push(`<span class="note-reserve">Reserva usou ${esc(formatBRL(row.reserveSpentCents))}</span>`);
      const progressText = row.budgetCents > 0
        ? `${percent}% consumido pelo salário`
        : 'sem orçamento definido';
      body += `<tr class="budget-row">
        <td data-label="Categoria">
          <div class="cell-main">
            <strong>${categoryTag(row.name, row.categoryColor)}</strong>
            ${progressBar({
              label: `Orçamento de ${row.name}`,
              value: row.budgetCents > 0 ? percent : 0,
              over: row.overBudget,
              text: progressText,
            })}
            ${notes.length ? `<div class="cell-notes">${notes.join(' ')}</div>` : ''}
          </div>
        </td>
        <td data-label="Orçado" class="num">${esc(formatBRL(row.budgetCents))}</td>
        <td data-label="Realizado (salário)" class="num">${esc(formatBRL(row.salarySpentCents))}</td>
        <td data-label="Restante" class="num">${row.remainingCents < 0
          ? `<span class="text-red">${esc(formatBRL(row.remainingCents))}</span>`
          : esc(formatBRL(row.remainingCents))}</td>
        <td data-label="Automático" class="num">${row.autoCents > 0 ? esc(formatBRL(row.autoCents)) : '—'}</td>
      </tr>`;
    }
  }
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table budget-table">
        <thead><tr>
          <th scope="col">Categoria</th>
          <th scope="col" class="num">Orçado</th>
          <th scope="col" class="num">Realizado</th>
          <th scope="col" class="num">Restante</th>
          <th scope="col" class="num">Automático</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="table-note">Realizado mostra a parte paga pelo salário, já incluindo parcelas e recorrências automáticas (coluna Automático). O que a reserva cobriu aparece como anotação e não consome o orçamento.</p>
  </div>`;
}

function goalModeLabel(row) {
  if (row.mode === 'categories') return 'Orçamento vinculado';
  if (row.mode === 'fixed') return 'Aporte fixo mensal';
  if (row.mode === 'leftover') return 'Recebe a sobra do mês';
  return 'Aportes manuais';
}

function allocationsTable(goalRows, m) {
  const rows = goalRows.map((row) => {
    const hasTarget = row.targetCents > 0;
    const percent = hasTarget ? Math.min(Math.round((row.balanceCents / row.targetCents) * 100), 100) : 0;
    const progress = hasTarget
      ? `${progressBar({ label: `Progresso de ${row.name}`, value: percent, text: `${percent}% da meta` })}<div class="cell-notes"><span>${percent}% de ${esc(formatBRL(row.targetCents))}</span></div>`
      : row.capCents > 0
        ? `<div class="cell-notes"><span>Teto ${esc(formatBRL(row.capCents))}</span></div>`
        : '<div class="cell-notes"><span>Sem teto</span></div>';
    let plannedCell = '—';
    let actualCell = '—';
    if (row.mode === 'categories') {
      plannedCell = `Orçamento ${esc(formatBRL(row.plannedBudgetCents))}`;
      actualCell = `Gasto ${esc(formatBRL(row.actualSpentCents))}`;
    } else if (row.mode === 'fixed' || row.mode === 'manual') {
      plannedCell = `Aporte ${esc(formatBRL(row.plannedContributionCents))}`;
      actualCell = `Confirmado ${esc(formatBRL(row.confirmedContributionCents))}`;
    } else if (row.mode === 'leftover') {
      plannedCell = `Sobra ${esc(formatBRL(m.plannedEmergencyCents))}`;
      actualCell = `Sobra gerada ${esc(formatBRL(m.realizedLeftoverCents))}`;
    }
    const pending = [];
    if (row.pendingContributionCents > 0) pending.push(`Aporte ${formatBRL(row.pendingContributionCents)}`);
    if (row.pendingOverflowContributionCents > 0) pending.push(`Transbordo ${formatBRL(row.pendingOverflowContributionCents)}`);
    if (row.pendingWithdrawalCents > 0) pending.push(`Resgate ${formatBRL(row.pendingWithdrawalCents)}`);
    if (row.nettedInCents > 0) pending.push(`Compensado ${formatBRL(row.nettedInCents)}`);
    if (row.nettedOutCents > 0) pending.push(`Compensado ${formatBRL(row.nettedOutCents)}`);
    if (row.nettedOverCents > 0) pending.push(`Acima do mês ${formatBRL(row.nettedOverCents)}`);
    if (row.uncoveredCents > 0) pending.push(`Descoberto ${formatBRL(row.uncoveredCents)}`);
    const pendingCell = pending.length
      ? pending.map((item) => `<span class="cell-note-line">${esc(item)}</span>`).join('')
      : '<span class="muted">—</span>';
    const badges = [];
    if (row.capReached && row.capCents > 0) badges.push(chip('Teto atingido', 'amber'));
    else if (row.reached) badges.push(chip('Meta atingida', 'green'));
    return `<tr data-testid="goal-row-${esc(row.id)}">
      <td data-label="Reserva">
        <div class="cell-main">
          <strong>${esc(row.name)}</strong>
          ${badges.length ? `<div>${badges.join(' ')}</div>` : ''}
          <div class="cell-notes"><span>${esc(goalModeLabel(row))}${row.linkedCategories.length ? ` · ${row.linkedCategories.length} categoria(s)` : ''}</span></div>
        </div>
      </td>
      <td data-label="Saldo" class="num">
        <div class="cell-main"><strong>${esc(formatBRL(row.balanceCents))}</strong>${progress}</div>
      </td>
      <td data-label="Planejado" class="num">${esc(plannedCell)}</td>
      <td data-label="Realizado" class="num">${esc(actualCell)}</td>
      <td data-label="Pendente">${pendingCell}</td>
    </tr>`;
  }).join('');
  return `<div class="card table-card" data-testid="allocations-section">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr>
          <th scope="col">Reserva</th><th scope="col" class="num">Saldo</th><th scope="col" class="num">Planejado</th>
          <th scope="col" class="num">Realizado</th><th scope="col">Pendente</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="table-note">Aportes são transferências: entram no fluxo de caixa, mas não são despesa nem receita. ${m.nettedCents > 0 ? `Compensado neste mês: ${esc(formatBRL(m.nettedCents))} em realocações virtuais, sem resgate nem aporte real. ` : ''}${m.nettedOverCents > 0 ? `Compensação acima do que este mês justifica: ${esc(formatBRL(m.nettedOverCents))}. Revise os lançamentos do mês; a compensação não é revertida automaticamente. ` : ''}${m.blockedOverflowCents > 0 ? `Transbordo sem espaço no objetivo de destino: ${esc(formatBRL(m.blockedOverflowCents))} ficam no caixa do mês. ` : ''}${m.faltaCents > 0 ? `Receita recebida insuficiente: falta ${esc(formatBRL(m.faltaCents))}.` : 'Sobra real após os compromissos segue para Emergência e, depois do teto, para Futura Casa.'}</p>
  </div>`;
}

function movementMatchesFilter(entry, filter) {
  if (filter.date && entry.date !== filter.date) return false;
  if (filter.categoryId !== 'all' && entry.categoryId !== filter.categoryId) return false;
  if (filter.form !== 'all') {
    if (filter.form.startsWith('card:')) {
      if (entry.method !== 'card' || entry.cardId !== filter.form.slice(5)) return false;
    } else if (entry.method !== filter.form) {
      return false;
    }
  }
  if (filter.kind === 'manual' && entry.auto) return false;
  if (filter.kind === 'auto' && !entry.auto) return false;
  if (filter.kind === 'credit' && !(entry.amountCents < 0)) return false;
  const query = normalizeText(filter.query);
  if (!query) return true;
  const haystack = normalizeText(`${entry.description} ${entry.categoryName || ''} ${entry.debtorName || ''} ${entry.methodLabel || ''} ${entry.cardName || ''}`);
  return haystack.includes(query);
}

function movementSortValue(entry, key) {
  if (key === 'date') return entry.date || '';
  if (key === 'description') return normalizeText(entry.description || '');
  if (key === 'category') return normalizeText(entry.categoryName || '');
  if (key === 'method') return normalizeText(`${entry.methodLabel || ''} ${entry.cardName || ''}`);
  if (key === 'amount') return entry.amountCents || 0;
  return '';
}

function sortMovements(entries, sort) {
  return [...entries].sort((a, b) => {
    const av = movementSortValue(a, sort.key);
    const bv = movementSortValue(b, sort.key);
    let cmp = 0;
    if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
    else if (typeof av === 'string' && typeof bv === 'string') cmp = av.localeCompare(bv, 'pt-BR');
    if (cmp === 0) {
      if (a.date !== b.date) cmp = a.date < b.date ? 1 : -1;
      else cmp = (a.id || '').localeCompare(b.id || '');
    }
    return sort.dir === 'asc' ? cmp : -cmp;
  });
}

function sortableHeader(label, key, sort, numeric = false) {
  const active = sort.key === key;
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  const indicator = active ? `<span class="sort-indicator" aria-hidden="true">${sort.dir === 'asc' ? '▲' : '▼'}</span>` : '';
  return `<th scope="col"${numeric ? ' class="num"' : ''} aria-sort="${ariaSort}"><button type="button" class="th-sort" data-action="sort-month-movements" data-sort="${key}" title="Ordenar por ${esc(label)}">${esc(label)} ${indicator}</button></th>`;
}

function movementFilterRow(state, filter, hasFilter) {
  const categoryOptions = `<option value="all"${filter.categoryId === 'all' ? ' selected' : ''}>Todas as categorias</option>`
    + state.categories.map((category) => `<option value="${esc(category.id)}"${filter.categoryId === category.id ? ' selected' : ''}>${esc(category.name)}</option>`).join('');
  const formOptions = [
    `<option value="all"${filter.form === 'all' ? ' selected' : ''}>Todas as formas</option>`,
    `<option value="card"${filter.form === 'card' ? ' selected' : ''}>Cartão (todos)</option>`,
    ...state.cards.map((card) => `<option value="card:${esc(card.id)}"${filter.form === `card:${card.id}` ? ' selected' : ''}>${esc(card.name)}</option>`),
    ...['debit', 'pix', 'cash'].map((method) => `<option value="${method}"${filter.form === method ? ' selected' : ''}>${esc(METHOD_LABELS[method])}</option>`),
  ].join('');
  const kindOptions = [
    ['all', 'Todos os tipos'],
    ['manual', 'Lançamentos manuais'],
    ['auto', 'Automáticos'],
    ['credit', 'Estornos e créditos'],
  ].map(([value, label]) => `<option value="${value}"${filter.kind === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
  return `<tr class="movement-filter-row">
    <th><input type="date" data-month-filter="date" value="${esc(filter.date)}" aria-label="Filtrar por data"></th>
    <th><input type="search" data-month-filter="query" value="${esc(filter.query)}" placeholder="Buscar descrição..." aria-label="Filtrar por descrição"></th>
    <th><select data-month-filter="categoryId" aria-label="Filtrar por categoria">${categoryOptions}</select></th>
    <th><select data-month-filter="form" aria-label="Filtrar por forma ou cartão">${formOptions}</select></th>
    <th><select data-month-filter="kind" aria-label="Filtrar por situação">${kindOptions}</select></th>
    <th><button type="button" class="btn btn-sm btn-ghost" data-action="clear-month-movement-filters"${hasFilter ? '' : ' hidden'}>Limpar</button></th>
  </tr>`;
}

function entriesTable(entries, state, inlineEditId = null, options = /** @type {{ filter?: any, sort?: any, totalCount?: number }} */ ({})) {
  const { filter, sort, totalCount = entries.length } = options;
  const rows = entries.map((entry) => {
    if (!entry.auto && inlineEditId === entry.id) return inlineEntryRow(entry, state);
    const badges = [];
    if (entry.auto) badges.push(chip('Automático', 'neutral'));
    if (entry.reimbursable) badges.push(chip('Reembolsável', 'terra'));
    if (entry.reservedCents > 0) badges.push(chip('Reserva', 'blue'));
    const meta = [];
    if (entry.purchaseId) meta.push(`Parcela ${entry.installmentNumber}/${entry.installmentTotal}`);
    if (entry.recurringId) meta.push('Recorrente');
    if (entry.reimbursable) meta.push('Fora do orçamento');
    else if (entry.reservedCents > 0) {
      meta.push(`Salário ${formatBRL(entry.salaryPartCents)} · Reserva ${formatBRL(entry.reservedCents)}`);
    }
    const negative = entry.amountCents < 0;
    const method = entry.method === 'card' && entry.cardName ? `${entry.methodLabel} · ${entry.cardName}` : entry.methodLabel;
    return `<tr${entry.auto ? ` class="auto-row" data-testid="auto-entry" data-auto-kind="${esc(entry.autoKind || '')}"` : ''}>
      <td data-label="Data">${esc(formatDateShort(entry.date))}</td>
      <td data-label="Descrição">
        <div class="cell-main">
          <strong>${esc(entry.description)}</strong>
          ${badges.length || meta.length ? `<div class="cell-notes">${badges.join(' ')} ${meta.length ? `<span>${esc(meta.join(' · '))}</span>` : ''}</div>` : ''}
          ${entry.competenceMonth ? `<span class="cell-date">Fatura de ${esc(monthShortLabel(entry.competenceMonth))}</span>` : ''}
        </div>
      </td>
      <td data-label="Categoria">${categoryTag(entry.categoryName, entry.categoryColor)}</td>
      <td data-label="Forma">${esc(method)}</td>
      <td data-label="Valor" class="num ${negative ? 'text-green-strong' : ''}">${esc(formatBRL(entry.amountCents))}</td>
      <td class="cell-actions" data-label="Ações">
        ${entry.auto
          ? `<button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-skip-auto-occurrence" data-kind="${esc(entry.autoKind)}" data-purchase-id="${esc(entry.purchaseId || '')}" data-installment-number="${esc(entry.installmentNumber || '')}" data-recurring-id="${esc(entry.recurringId || '')}" data-month="${esc(entry.competenceMonth)}" aria-label="Excluir ocorrência ${esc(entry.description)}" title="Excluir ocorrência">${icon('trash', 16)}</button>`
          : `<button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="start-inline-entry" data-id="${esc(entry.id)}" aria-label="Editar na tabela ${esc(entry.description)}" title="Editar na tabela">${icon('edit', 16)}</button>
             <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-delete-entry" data-id="${esc(entry.id)}" aria-label="Excluir lançamento ${esc(entry.description)}" title="Excluir lançamento">${icon('trash', 16)}</button>`}
      </td>
    </tr>`;
  }).join('');
  const useFilters = Boolean(filter && sort);
  const activeFilter = filter || { date: '', query: '', categoryId: 'all', form: 'all', kind: 'all' };
  const activeSort = sort || { key: 'date', dir: 'desc' };
  const hasFilter = String(activeFilter.date || '') !== ''
    || String(activeFilter.query || '').trim() !== ''
    || activeFilter.categoryId !== 'all'
    || activeFilter.form !== 'all'
    || activeFilter.kind !== 'all';
  const bodyRows = rows || `<tr><td colspan="6" class="muted">Nenhum movimento encontrado com estes filtros.</td></tr>`;
  const header = useFilters
    ? `<tr class="movement-head-row">
        ${sortableHeader('Data', 'date', activeSort)}
        ${sortableHeader('Descrição', 'description', activeSort)}
        ${sortableHeader('Categoria', 'category', activeSort)}
        ${sortableHeader('Forma', 'method', activeSort)}
        ${sortableHeader('Valor', 'amount', activeSort, true)}
        <th scope="col"><span class="sr-only">Ações</span></th>
      </tr>
      ${movementFilterRow(state, activeFilter, hasFilter)}`
    : `<tr>
        <th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Categoria</th>
        <th scope="col">Forma</th><th scope="col" class="num">Valor</th><th scope="col"><span class="sr-only">Ações</span></th>
      </tr>`;
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table month-movements-table">
        <thead>${header}</thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>
    ${useFilters ? `<p class="table-summary" data-testid="month-movements-summary">Mostrando ${entries.length} de ${totalCount} movimento(s).</p>` : ''}
  </div>`;
}

function invoiceCards(invoices) {
  return `<div class="invoice-grid">${invoices.map((inv) => `<article class="invoice-card">
    <div class="invoice-head">
      <div><p class="eyebrow">Fatura de ${esc(monthShortLabel(inv.month || ''))}</p><h3>${esc(inv.name)}</h3></div>
      <strong class="invoice-total">${esc(formatBRL(inv.totalCents))}</strong>
    </div>
    <dl class="invoice-split">
      <div><dt>Doméstico</dt><dd>${esc(formatBRL(inv.domesticCents))}</dd></div>
      <div><dt>Reembolsável</dt><dd>${esc(formatBRL(inv.reimbursableCents))}</dd></div>
    </dl>
    <p class="help">${inv.entryCount} lançamento(s) na fatura, incluindo parcelas e recorrências automáticas.</p>
  </article>`).join('')}</div>`;
}

function planOriginHtml(m) {
  let text;
  let inherited = 'false';
  if (!m.planSourceMonth) {
    text = 'Sem plano definido até este mês. Ao definir receitas, orçamentos ou aportes, este mês vira a base e os meses seguintes herdam o plano.';
  } else if (m.planInherited) {
    inherited = 'true';
    text = `Plano herdado de ${monthWithCapital(m.planSourceMonth)}. Ao editar este mês, ele passa a ter plano próprio e os meses seguintes herdam este novo plano.`;
  } else {
    text = `Plano próprio de ${monthWithCapital(m.month)}. Os meses seguintes herdam estes valores até você editar outro mês.`;
  }
  return `<p class="plan-origin" data-testid="plan-origin" data-inherited="${inherited}">${esc(text)}</p>`;
}

export function renderMonth(state, ui) {
  const m = computeMonth(state, ui.month);
  const monthText = monthWithCapital(ui.month);
  const negativeLeftover = m.plannedLeftoverCents < 0;
  const projections = projectionRows(state, addMonths(ui.month, 1), 6);
  const goals = goalSummaries(state, ui.month);

  const head = pageHead({
    eyebrow: 'Mês',
    title: monthText,
    subtitle: 'Decida o mês: quanto entra, quanto está comprometido, quanto cada área pode gastar e o que sobra.',
    actions: `${monthNav(ui)}<button type="button" class="btn btn-primary" data-action="open-entry">${icon('plus', 18)} Lançar despesa</button>`,
  });

  const budgetsAction = `<button type="button" class="btn btn-sm" data-action="open-budgets">Definir orçamentos</button>`;
  const budgetsHtml = m.budgetRows.length
    ? budgetTable(m.budgetRows)
    : emptyState({
      title: 'Nenhum orçamento definido neste mês',
      text: 'Defina um teto por categoria. Parcelas e recorrências automáticas entram no realizado e ocupam esse teto; não são um segundo orçamento.',
      actions: budgetsAction,
    });

  const allMovements = m.entries;
  const movementFilter = {
    date: '',
    query: '',
    categoryId: 'all',
    form: 'all',
    kind: 'all',
    ...(ui.monthMovementsFilter || {}),
  };
  const rawSort = ui.monthMovementsSort || {};
  const movementSort = {
    key: ['date', 'description', 'category', 'method', 'amount'].includes(rawSort.key) ? rawSort.key : 'date',
    dir: rawSort.dir === 'asc' ? 'asc' : 'desc',
  };
  const filteredMovements = sortMovements(allMovements.filter((entry) => movementMatchesFilter(entry, movementFilter)), movementSort);
  const entriesHtml = allMovements.length
    ? entriesTable(filteredMovements, state, ui.inlineEditEntryId, {
      filter: movementFilter,
      sort: movementSort,
      totalCount: allMovements.length,
    })
    : emptyState({
      title: 'Nenhum movimento neste mês',
      text: 'Lance uma despesa manualmente ou importe a fatura do cartão e os gastos em débito/PIX.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-entry">${icon('plus', 16)} Lançar despesa</button><a class="btn btn-sm" href="#/importar">Importar</a>`,
    });

  const autoNote = m.autoTotalCents > 0
    ? `Automáticos neste mês: ${formatBRL(m.autoTotalCents)} já incluídos no realizado (parcelas ${formatBRL(m.autoInstallmentsCents)} · recorrências ${formatBRL(m.autoRecurringCents)}).`
    : 'Nenhuma parcela ou recorrência automática neste mês.';

  const projectionHtml = `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr>
          <th scope="col">Mês</th><th scope="col" class="num">Parcelas</th><th scope="col" class="num">Recorrências</th>
          <th scope="col" class="num">Realizado</th><th scope="col" class="num">Sobra planejada</th>
        </tr></thead>
        <tbody>${projections.map((p) => `<tr>
          <td data-label="Mês"><button type="button" class="link-btn" data-action="set-month" data-month="${esc(p.month)}">${esc(monthWithCapital(p.month))}</button></td>
          <td data-label="Parcelas" class="num">${esc(formatBRL(p.installmentAutoCents))}</td>
          <td data-label="Recorrências" class="num">${esc(formatBRL(p.recurringAutoCents))}</td>
          <td data-label="Realizado" class="num"><strong>${esc(formatBRL(p.domesticSpentTotalCents))}</strong></td>
          <td data-label="Sobra planejada" class="num ${p.plannedLeftoverCents < 0 ? 'text-red' : ''}">${p.incomeTotalCents === 0 && p.budgetsTotalCents === 0 ? '<span class="muted">sem plano</span>' : esc(formatBRL(p.plannedLeftoverCents))}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="table-note">Parcelas e recorrências automáticas já entram como gasto realizado em cada mês.</p>
  </div>`;

  const goalsHtml = goals.length
    ? `<div class="goal-mini-grid">${goals.map((g) => {
      const target = g.targetCents > 0;
      const percent = target ? Math.min(Math.round((g.balanceCents / g.targetCents) * 100), 100) : 0;
      return `<article class="card goal-mini">
        <div class="goal-mini-head"><h3>${esc(g.name)}</h3>${g.reached ? chip('Meta atingida', 'green') : ''}</div>
        <p class="goal-balance">${esc(formatBRL(g.balanceCents))}</p>
        ${target ? `${progressBar({ label: `Progresso do objetivo ${g.name}`, value: percent, text: `${percent}% da meta` })}
          <p class="help">${g.reached ? 'Meta atingida. Novos aportes planejados ficam pausados.' : `Faltam ${formatBRL(g.missingCents)} para ${formatBRL(g.targetCents)}.`}</p>` : '<p class="help">Objetivo sem meta definida.</p>'}
        ${g.plannedEffectiveCents > 0 ? `<p class="help">Aporte planejado neste mês: ${esc(formatBRL(g.plannedEffectiveCents))}.</p>` : ''}
      </article>`;
    }).join('')}</div>`
    : emptyState({
      title: 'Nenhum objetivo criado',
      text: 'Reservas guardam dinheiro para uma finalidade. Elas não são categorias nem orçamento.',
      actions: '<button type="button" class="btn btn-sm" data-action="open-new-goal">Criar objetivo</button>',
    });

  const body = `
    ${head}
    ${planOriginHtml(m)}
    <section class="summary-band card" aria-label="Resumo do mês">
      <div class="summary-grid">
        <div class="summary-cell">
          <p class="summary-label">Receita planejada</p>
          <p class="summary-value">${esc(formatBRL(m.incomeTotalCents))}</p>
          <p class="summary-note">${m.incomes.length ? `${m.incomes.length} linha(s) de receita` : 'Nenhuma receita planejada'}</p>
          <p class="summary-realized-inline" data-testid="summary-received-income">Recebida: <strong>${esc(formatBRL(m.receivedIncomeTotalCents))}</strong></p>
          <div class="summary-links">
            <button type="button" class="link-btn" data-action="open-income">Gerenciar receitas</button>
            <button type="button" class="link-btn" data-action="open-received-incomes">Receitas recebidas</button>
          </div>
        </div>
        <div class="summary-cell">
          <p class="summary-label">Orçamentos</p>
          <p class="summary-value">${esc(formatBRL(m.budgetsTotalCents))}</p>
          <p class="summary-note">Teto total das categorias</p>
          <p class="summary-realized-inline" data-testid="summary-budgets-realized">Realizado: <strong>${esc(formatBRL(m.domesticSpentTotalCents))}</strong></p>
          <p class="summary-realized-inline" data-testid="summary-budgets-auto">Automáticos: <strong>${esc(formatBRL(m.autoTotalCents))}</strong></p>
          <button type="button" class="link-btn" data-action="open-budgets">Definir orçamentos</button>
        </div>
        <div class="summary-cell">
          <p class="summary-label">Aportes planejados</p>
          <p class="summary-value">${esc(formatBRL(m.effectiveContributionsCents))}</p>
          <p class="summary-note">${m.contributionRows.some((c) => c.plannedRawCents > c.plannedEffectiveCents) ? 'Limitado ao que falta para as metas' : 'Para objetivos e reservas'}</p>
          <p class="summary-realized-inline" data-testid="summary-contributions-realized">Realizado: <strong>${esc(formatBRL(m.contributionsMadeCents))}</strong></p>
          <button type="button" class="link-btn" data-action="open-contributions-plan">Planejar aportes</button>
        </div>
        <div class="summary-cell summary-leftover${negativeLeftover ? ' negative' : ''}">
          <p class="summary-label">${negativeLeftover ? 'Falta no mês' : 'Sobra planejada'}</p>
          <p class="summary-value">${esc(formatBRL(m.plannedLeftoverCents))}</p>
          <p class="summary-note">${negativeLeftover ? 'O plano gasta mais do que entra. Ajuste orçamentos ou aportes.' : 'Livre para decidir depois dos compromissos do plano.'}</p>
          <p class="summary-realized-inline" data-testid="summary-realized-leftover">Sobra realizada: <strong class="${m.realizedLeftoverCents < 0 ? 'text-red' : ''}">${esc(formatBRL(m.realizedLeftoverCents))}</strong></p>
          ${negativeLeftover ? chip('Falta', 'red') : ''}
        </div>
      </div>
      <div class="summary-realized" aria-label="Realizado no mês">
        <span class="realized-tag">Realizado</span>
        <span><strong>${esc(formatBRL(m.salarySpentTotalCents))}</strong> em gastos do salário</span>
        <span><strong>${esc(formatBRL(m.reserveSpentTotalCents))}</strong> usados de reservas</span>
        <span><strong>${esc(formatBRL(m.contributionsMadeCents))}</strong> aportados</span>
        ${m.reimbursableTotalCents > 0 ? `<span><strong>${esc(formatBRL(m.reimbursableTotalCents))}</strong> reembolsáveis (fora do orçamento)</span>` : ''}
      </div>
      <p class="summary-forecast">${esc(autoNote)}</p>
    </section>

    <section class="section" aria-labelledby="allocations-title">
      ${sectionHead({
        id: 'allocations-title',
        title: 'Reservas e alocações do mês',
        subtitle: 'Cada orçamento pertence a uma reserva. Aportes e transbordos são calculados pelo planejado e pelo realizado.',
        action: '<div class="row-actions"><button type="button" class="btn btn-sm btn-primary" data-action="open-month-strategy">Melhor estratégia</button><button type="button" class="btn btn-sm" data-action="confirm-month-movements">Confirmar movimentos do mês</button></div>',
      })}
      ${m.faltaCents > 0 ? `<p class="alert alert-error" role="alert" data-testid="month-shortfall">A receita recebida não cobre o plano deste mês: falta ${esc(formatBRL(m.faltaCents))}. A Emergência não recebe sobra enquanto houver falta.</p>` : ''}
      ${allocationsTable(m.goalRows, m)}
    </section>

    <section class="section" aria-labelledby="budgets-title">
      ${sectionHead({ id: 'budgets-title', title: 'Orçamentos', subtitle: 'Teto por categoria neste mês, com realizado do salário (incluindo parcelas e recorrências automáticas); agrupados por reserva.', action: budgetsAction })}
      ${budgetsHtml}
    </section>

    <section class="section" aria-labelledby="entries-title">
      ${sectionHead({
        id: 'entries-title',
        title: 'Movimentos do mês',
        subtitle: 'Lançamentos do mês, incluindo parcelas e recorrências automáticas. Exclua uma ocorrência automática se o gasto mudou ou não aconteceu.',
        action: `<button type="button" class="btn btn-sm" data-action="open-entry">${icon('plus', 16)} Novo lançamento</button>`,
      })}
      ${entriesHtml}
    </section>

    ${m.cardInvoices.length ? `<section class="section" aria-labelledby="invoices-title">
      ${sectionHead({ id: 'invoices-title', title: 'Faturas do mês', subtitle: 'Total da fatura separado entre parte doméstica e reembolsável.', action: '<a class="btn btn-sm" href="#/importar">Importar fatura</a>' })}
      ${invoiceCards(m.cardInvoices.map((inv) => ({ ...inv, month: ui.month })))}
    </section>` : ''}

    <section class="section" aria-labelledby="projection-title">
      ${sectionHead({
        id: 'projection-title',
        title: 'Próximos meses',
        subtitle: 'Parcelas e recorrências automáticas já consideradas como gasto realizado em cada mês.',
        action: '<a class="btn btn-sm" href="#/compromissos">Ver compromissos</a>',
      })}
      ${projectionHtml}
    </section>

    <section class="section" aria-labelledby="goals-title">
      ${sectionHead({
        id: 'goals-title',
        title: 'Reservas e objetivos',
        subtitle: 'Quanto cada objetivo tem hoje e quanto falta para a meta.',
        action: '<a class="btn btn-sm" href="#/reservas">Ver reservas e investimentos</a>',
      })}
      ${goalsHtml}
    </section>
  `;
  return body;
}

export { monthLabel };
