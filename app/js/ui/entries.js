// Tela Lançamentos: todos os movimentos com filtro e valores a receber.
import { METHOD_LABELS, PAYMENT_METHODS, categoryColor, normalizeText } from '../core/model.js';
import { monthShortLabel, formatDateShort, monthRange } from '../core/month.js';
import { computeMonth, reservedAmount, receivableSummaries } from '../core/selectors.js';
import {
  esc, formatBRL, chip, icon, pageHead, emptyState, sectionHead, categoryTag,
} from './components.js';
import { inlineEntryRow } from './inline-entry.js';

function enrichEntries(state) {
  const categories = new Map(state.categories.map((c) => [c.id, c]));
  const cards = new Map(state.cards.map((c) => [c.id, c]));
  const debtors = new Map(state.debtors.map((d) => [d.id, d]));
  return state.entries
    .map((entry) => {
      const reservedCents = reservedAmount(entry);
      const category = categories.get(entry.categoryId);
      return {
        ...entry,
        categoryName: category?.name || 'Categoria removida',
        categoryColor: category ? categoryColor(category) : '#7b8580',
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

function entriesTable(entries, state, inlineEditId = null) {
  const rows = entries.map((entry) => {
    if (entry.projected) {
      const meta = entry.forecastKind === 'installment'
        ? `Parcela ${entry.installmentNumber}/${entry.installmentTotal} · ${entry.cardName || 'cartão'}`
        : `Recorrente · ${entry.methodLabel}${entry.cardName ? ` · ${entry.cardName}` : ''}`;
      return `<tr class="projected-row" data-testid="projected-entry">
        <td data-label="Data">${esc(formatDateShort(entry.date))}</td>
        <td data-label="Competência">${esc(monthShortLabel(entry.competenceMonth))}</td>
        <td data-label="Descrição">
          <div class="cell-main">
            <strong>${esc(entry.description)}</strong>
            <div class="cell-notes">${chip('Previsto', 'neutral')} <span>${esc(meta)}</span></div>
          </div>
        </td>
        <td data-label="Categoria">${categoryTag(entry.categoryName, entry.categoryColor)}</td>
        <td data-label="Forma">${esc(entry.methodLabel)}</td>
        <td data-label="Valor" class="num">${esc(formatBRL(entry.amountCents))}</td>
        <td class="cell-actions" data-label="Ações">
          <button type="button" class="btn btn-sm" data-action="launch-forecast" data-source-id="${esc(entry.sourceId)}" data-month="${esc(entry.competenceMonth)}">Lançar</button>
        </td>
      </tr>`;
    }
    if (inlineEditId === entry.id) return inlineEntryRow(entry, state, { showCompetence: true });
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
      <td data-label="Categoria">${categoryTag(entry.categoryName, entry.categoryColor)}</td>
      <td data-label="Forma">${esc(method)}</td>
      <td data-label="Valor" class="num${negative ? ' text-green-strong' : ''}">${esc(formatBRL(entry.amountCents))}</td>
      <td class="cell-actions" data-label="Ações">
        <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="start-inline-entry" data-id="${esc(entry.id)}" aria-label="Editar na tabela ${esc(entry.description)}" title="Editar na tabela">${icon('edit', 16)}</button>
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

function receivedIncomesSection(state, filter, query) {
  const list = (state.receivedIncomes || [])
    .filter((income) => {
      if (filter.month !== 'all' && income.date.slice(0, 7) !== filter.month) return false;
      if (!query) return true;
      return normalizeText(`${income.description} ${income.date}`).includes(query);
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (list.length === 0) return '';
  const rows = list.map((income) => `<tr>
    <td data-label="Data">${esc(formatDateShort(income.date))}</td>
    <td data-label="Descrição"><strong>${esc(income.description)}</strong></td>
    <td data-label="Tipo">${chip('Receita recebida', 'green')}</td>
    <td data-label="Valor" class="num">${esc(formatBRL(income.amountCents))}</td>
    <td class="cell-actions" data-label="Ações">
      <div class="row-actions">
        <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="edit-received-income" data-id="${esc(income.id)}" aria-label="Editar receita recebida ${esc(income.description)}" title="Editar receita recebida">${icon('edit', 16)}</button>
        <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-remove-received-income" data-id="${esc(income.id)}" aria-label="Remover receita recebida ${esc(income.description)}" title="Remover receita recebida">${icon('trash', 16)}</button>
      </div>
    </td>
  </tr>`).join('');
  const total = list.reduce((acc, income) => acc + income.amountCents, 0);
  return `<section class="section" aria-labelledby="received-incomes-title">
    ${sectionHead({
      id: 'received-incomes-title',
      title: 'Receitas recebidas',
      subtitle: 'Dinheiro que realmente entrou. Não é receita planejada; entra na sobra real e nas reservas.',
    })}
    <div class="card table-card">
      <div class="table-wrap">
        <table class="data-table responsive-table" data-testid="received-incomes-table">
          <thead><tr><th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Tipo</th><th scope="col" class="num">Valor</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="table-note">Total exibido: ${esc(formatBRL(total))}.</p>
    </div>
  </section>`;
}

function transferRows(state, filter) {
  const goalNames = new Map(state.goals.map((goal) => [goal.id, goal.name]));
  const assetNames = new Map(state.assets.map((asset) => [asset.id, asset.name]));
  return (state.events || [])
    .filter((event) => {
      if (event.type !== 'contribution' && event.type !== 'withdrawal') return false;
      if (filter.month !== 'all' && event.month !== filter.month) return false;
      return true;
    })
    .map((event) => {
      if (event.type === 'contribution') {
        const parts = (event.allocations || []).map((alloc) => `${goalNames.get(alloc.goalId) || 'Objetivo removido'} ${formatBRL(alloc.amountCents)}`).join(' · ');
        const kind = event.allocationKind === 'emergency' ? 'Emergência'
          : event.allocationKind === 'overflow' ? 'Transbordo'
            : 'Aporte';
        return {
          date: event.date,
          kind,
          description: `Aporte para ${assetNames.get(event.assetId) || 'investimento removido'}${event.source === 'month-confirmation' ? ' · confirmado no mês' : ''}`,
          detail: parts,
          amountCents: -event.amountCents,
          direction: 'saída',
        };
      }
      return {
        date: event.date,
        kind: event.reason === 'goal_overage' ? 'Resgate por orçamento' : event.reason === 'reserve_spend' ? 'Reserva usada' : 'Resgate',
        description: `Resgate de ${goalNames.get(event.goalId) || 'objetivo removido'}`,
        detail: assetNames.get(event.assetId) || 'investimento removido',
        amountCents: event.amountCents,
        direction: 'entrada',
      };
    });
}

function transfersSection(state, filter) {
  const list = transferRows(state, filter);
  if (list.length === 0) return '';
  const sorted = [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const rows = sorted.map((item) => `<tr>
    <td data-label="Data">${esc(formatDateShort(item.date))}</td>
    <td data-label="Descrição">
      <div class="cell-main">
        <strong>${esc(item.description)}</strong>
        ${item.detail ? `<div class="cell-notes"><span>${esc(item.detail)}</span></div>` : ''}
      </div>
    </td>
    <td data-label="Tipo">${chip(item.kind, item.direction === 'saída' ? 'blue' : 'amber')}<div class="cell-notes"><span>Transferência · não é despesa nem receita</span></div></td>
    <td data-label="Valor" class="num">${esc(formatBRL(item.amountCents))}</td>
  </tr>`).join('');
  return `<section class="section" aria-labelledby="transfers-title">
    ${sectionHead({
      id: 'transfers-title',
      title: 'Transferências de reservas',
      subtitle: 'Aportes e resgates confirmados. Entram no fluxo de caixa, mas ficam fora do orçamento e das receitas.',
    })}
    <div class="card table-card">
      <div class="table-wrap">
        <table class="data-table responsive-table" data-testid="transfers-table">
          <thead><tr><th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Tipo</th><th scope="col" class="num">Valor</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  </section>`;
}

export function renderEntries(state, ui) {
  const filter = {
    query: '',
    month: 'all',
    categoryId: 'all',
    cardId: 'all',
    method: 'all',
    reimbursable: 'all',
    direction: 'all',
    debtorId: 'all',
    ...(ui.entriesFilter || {}),
  };
  const all = enrichEntries(state);
  const projectedAll = filter.month !== 'all' ? computeMonth(state, filter.month).projectedEntries : [];
  const forecastMonths = monthRange(ui.month, 12).filter((month) => computeMonth(state, month).projectedEntries.length > 0);
  const months = [...new Set([...state.entries.map((e) => e.competenceMonth), ui.month, ...forecastMonths])].sort().reverse();
  const query = normalizeText(filter.query);
  const matchesFilters = (entry) => {
    if (filter.month !== 'all' && entry.competenceMonth !== filter.month) return false;
    if (filter.categoryId !== 'all' && entry.categoryId !== filter.categoryId) return false;
    if (filter.cardId !== 'all') {
      if (filter.cardId === 'none') {
        if (entry.cardId) return false;
      } else if (entry.cardId !== filter.cardId) return false;
    }
    if (filter.method !== 'all' && entry.method !== filter.method) return false;
    if (filter.reimbursable === 'yes' && !entry.reimbursable) return false;
    if (filter.reimbursable === 'no' && entry.reimbursable) return false;
    if (filter.direction === 'expense' && entry.amountCents <= 0) return false;
    if (filter.direction === 'credit' && entry.amountCents >= 0) return false;
    if (filter.debtorId !== 'all' && entry.debtorId !== filter.debtorId) return false;
    if (entry.projected && filter.debtorId !== 'all') return false;
    if (!query) return true;
    const haystack = normalizeText(`${entry.description} ${entry.categoryName} ${entry.debtorName || ''} ${entry.methodLabel} ${entry.cardName || ''}`);
    return haystack.includes(query);
  };
  const visible = [...all, ...projectedAll]
    .filter(matchesFilters)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (Boolean(a.projected) !== Boolean(b.projected)) return a.projected ? 1 : -1;
      return (a.createdAt || '') < (b.createdAt || '') ? 1 : -1;
    });

  const monthOptions = [`<option value="all"${filter.month === 'all' ? ' selected' : ''}>Todos os meses</option>`]
    .concat(months.map((m) => `<option value="${esc(m)}"${filter.month === m ? ' selected' : ''}>${esc(monthShortLabel(m))}</option>`))
    .join('');
  const categoryOptions = [`<option value="all"${filter.categoryId === 'all' ? ' selected' : ''}>Todas as categorias</option>`]
    .concat(state.categories.map((c) => `<option value="${esc(c.id)}"${filter.categoryId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`))
    .join('');
  const cardOptions = [
    `<option value="all"${filter.cardId === 'all' ? ' selected' : ''}>Todos os cartões</option>`,
    `<option value="none"${filter.cardId === 'none' ? ' selected' : ''}>Sem cartão</option>`,
  ].concat(state.cards.map((c) => `<option value="${esc(c.id)}"${filter.cardId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`))
    .join('');
  const methodOptions = [`<option value="all"${filter.method === 'all' ? ' selected' : ''}>Todas as formas</option>`]
    .concat(PAYMENT_METHODS.map((m) => `<option value="${esc(m)}"${filter.method === m ? ' selected' : ''}>${esc(METHOD_LABELS[m] || m)}</option>`))
    .join('');
  const reimbursableOptions = [
    ['all', 'Todos'],
    ['yes', 'Só reembolsáveis'],
    ['no', 'Só domésticos'],
  ].map(([value, label]) => `<option value="${value}"${filter.reimbursable === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const directionOptions = [
    ['all', 'Todos os tipos'],
    ['expense', 'Despesas'],
    ['credit', 'Estornos e créditos'],
  ].map(([value, label]) => `<option value="${value}"${filter.direction === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const debtorOptions = [`<option value="all"${filter.debtorId === 'all' ? ' selected' : ''}>Todos os devedores</option>`]
    .concat(state.debtors.map((d) => `<option value="${esc(d.id)}"${filter.debtorId === d.id ? ' selected' : ''}>${esc(d.name)}</option>`))
    .join('');

  const hasFilter = String(filter.query || '').trim() !== ''
    || ['month', 'categoryId', 'cardId', 'method', 'reimbursable', 'direction', 'debtorId'].some((key) => filter[key] !== 'all');

  const head = pageHead({
    eyebrow: 'Lançamentos',
    title: 'Lançamentos e reembolsáveis',
    subtitle: 'Todos os gastos e estornos com a competência de cada um. O cartão entra no mês da fatura; débito, PIX e dinheiro entram no mês da data.',
    actions: `<button type="button" class="btn btn-primary" data-action="open-entry">${icon('plus', 18)} Lançar despesa</button>`,
  });

  const filterForm = `<form id="entries-filter" class="card filter-card" aria-label="Filtrar lançamentos">
    <div class="field filter-query">
      <label for="entries-query">Buscar</label>
      <input id="entries-query" name="entries-query" type="search" value="${esc(filter.query)}" placeholder="Descrição, categoria, cartão ou devedor" autocomplete="off">
    </div>
    <div class="field">
      <label for="entries-month">Competência</label>
      <select id="entries-month" name="entries-month">${monthOptions}</select>
    </div>
    <div class="field">
      <label for="entries-category">Categoria</label>
      <select id="entries-category" name="entries-category">${categoryOptions}</select>
    </div>
    <div class="field">
      <label for="entries-card">Cartão</label>
      <select id="entries-card" name="entries-card">${cardOptions}</select>
    </div>
    <div class="field">
      <label for="entries-method">Forma de pagamento</label>
      <select id="entries-method" name="entries-method">${methodOptions}</select>
    </div>
    <div class="field">
      <label for="entries-reimbursable">Reembolsável</label>
      <select id="entries-reimbursable" name="entries-reimbursable">${reimbursableOptions}</select>
    </div>
    <div class="field">
      <label for="entries-direction">Tipo</label>
      <select id="entries-direction" name="entries-direction">${directionOptions}</select>
    </div>
    <div class="field">
      <label for="entries-debtor">Devedor</label>
      <select id="entries-debtor" name="entries-debtor">${debtorOptions}</select>
    </div>
    <div class="filter-actions">
      <button type="submit" class="btn">Filtrar</button>
      ${hasFilter ? '<button type="button" class="btn btn-ghost" data-action="clear-entry-filter">Limpar filtros</button>' : ''}
    </div>
  </form>`;

  let listHtml;
  if (all.length === 0 && projectedAll.length === 0) {
    listHtml = emptyState({
      title: 'Nenhum lançamento ainda',
      text: 'Lance uma despesa manualmente ou importe a fatura do cartão e os gastos em débito/PIX.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-entry">${icon('plus', 16)} Lançar despesa</button><a class="btn btn-sm" href="#/importar">Importar</a>`,
    });
  } else if (visible.length === 0) {
    listHtml = emptyState({
      title: 'Nenhum lançamento encontrado',
      text: 'Ajuste a busca ou os filtros para ver outros movimentos.',
      actions: '<button type="button" class="btn btn-sm" data-action="clear-entry-filter">Limpar filtros</button>',
    });
  } else {
    const totalCount = all.length + projectedAll.length;
    listHtml = `${entriesTable(visible, state, ui.inlineEditEntryId)}
      <p class="table-summary">Mostrando ${visible.length} de ${totalCount} lançamento(s).</p>`;
  }

  return `${head}
    ${receivablesSection(state)}
    <section class="section" aria-labelledby="all-entries-title">
      ${sectionHead({
        id: 'all-entries-title',
        title: 'Movimentos',
        subtitle: 'Filtre por competência, categoria, cartão, forma, reembolsável, tipo ou devedor.',
      })}
      ${filterForm}
      ${listHtml}
    </section>
    ${receivedIncomesSection(state, filter, query)}
    ${transfersSection(state, filter)}`;
}
