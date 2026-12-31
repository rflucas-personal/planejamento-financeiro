// Tela Compromissos: ocorrências automáticas do mês, compras parceladas, recorrências e projeção.
import { METHOD_LABELS, categoryColor } from '../core/model.js';
import { formatDateShort, monthLabel, monthShortLabel, monthWithCapital, addMonths } from '../core/month.js';
import {
  computeMonth, projectionRows, purchaseSummaries, recurringSummaries,
} from '../core/selectors.js';
import {
  esc, formatBRL, chip, icon, pageHead, emptyState, sectionHead, monthNav, categoryTag,
} from './components.js';

function autoTable(entries, categoriesById) {
  const rows = entries.map((entry) => {
    const meta = entry.autoKind === 'installment'
      ? `Parcela ${entry.installmentNumber}/${entry.installmentTotal} · ${entry.cardName || 'cartão'}`
      : `Recorrente · ${entry.methodLabel}${entry.cardName ? ` · ${entry.cardName}` : ''}`;
    const category = categoriesById.get(entry.categoryId);
    return `<tr data-testid="auto-entry">
      <td data-label="Data">${esc(formatDateShort(entry.date))}</td>
      <td data-label="Descrição">
        <div class="cell-main">
          <strong>${esc(entry.description)}</strong>
          <div class="cell-notes">${chip('Automático', 'neutral')} <span>${esc(meta)}</span></div>
        </div>
      </td>
      <td data-label="Categoria">${category ? categoryTag(category.name, categoryColor(category)) : 'Categoria removida'}</td>
      <td data-label="Valor" class="num">${esc(formatBRL(entry.amountCents))}</td>
    </tr>`;
  }).join('');
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr>
          <th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Categoria</th>
          <th scope="col" class="num">Valor</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="table-note">Parcelas e recorrências automáticas já entram como gasto realizado no mês. Para mudar ou cancelar uma ocorrência, exclua-a na tela Mês ou Lançamentos.</p>
  </div>`;
}

function purchaseRow(purchase) {
  const percent = Math.round((purchase.consideredCount / purchase.installmentCount) * 100);
  const excluded = purchase.skippedNumbers.length
    ? ` · excluídas: ${purchase.skippedNumbers.join(', ')}`
    : '';
  return `<tr data-testid="purchase-card">
    <td data-label="Descrição">
      <div class="cell-main">
        <strong>${esc(purchase.description)}</strong>
        <div class="cell-notes"><span>${esc(purchase.cardName)} · primeira fatura ${esc(monthShortLabel(purchase.firstInvoiceMonth))}</span></div>
        <progress class="budget-progress" max="100" value="${percent}" aria-label="Parcelas lançadas de ${esc(purchase.description)}: ${purchase.consideredCount} de ${purchase.installmentCount}"></progress>
      </div>
    </td>
    <td data-label="Categoria">${categoryTag(purchase.categoryName, purchase.categoryColor)}</td>
    <td data-label="Parcelas">
      <div class="cell-main">
        <strong>${purchase.consideredCount} de ${purchase.installmentCount} lançadas</strong>
        <div class="cell-notes"><span>${purchase.autoCount} automática(s) · ${purchase.linkedCount} com lançamento real${esc(excluded)}</span></div>
      </div>
    </td>
    <td data-label="Valor total" class="num"><strong>${esc(formatBRL(purchase.totalCents))}</strong></td>
    <td data-label="Reais lançados" class="num">${esc(formatBRL(purchase.linkedCents))}</td>
    <td class="cell-actions" data-label="Ações">
      <div class="row-actions">
        <button type="button" class="btn btn-sm btn-danger-outline" data-action="ask-remove-purchase" data-id="${esc(purchase.id)}"${purchase.linkedCount > 0 ? ' disabled title="Exclua os lançamentos reais vinculados antes"' : ''}>Excluir compra</button>
      </div>
    </td>
  </tr>`;
}

function purchasesSection(purchases, grouped = false) {
  if (purchases.length === 0) {
    return emptyState({
      title: 'Nenhuma compra parcelada',
      text: 'Cadastre uma compra parcelada para gerar o cronograma das próximas faturas. As parcelas entram automaticamente como gasto realizado em cada mês.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-new-purchase">${icon('plus', 16)} Nova compra parcelada</button>`,
    });
  }
  let body = '';
  if (!grouped) {
    body = purchases.map(purchaseRow).join('');
  } else {
    const groups = new Map();
    for (const purchase of purchases) {
      if (!groups.has(purchase.categoryId)) groups.set(purchase.categoryId, []);
      groups.get(purchase.categoryId).push(purchase);
    }
    const ordered = [...groups.values()].sort((a, b) => a[0].categoryName.localeCompare(b[0].categoryName, 'pt-BR'));
    for (const items of ordered) {
      const first = items[0];
      const totalCents = items.reduce((acc, item) => acc + item.totalCents, 0);
      body += `<tr class="group-row"><td colspan="6"><div class="group-heading">${categoryTag(first.categoryName, first.categoryColor)}<span>${items.length} compra(s) · ${esc(formatBRL(totalCents))}</span></div></td></tr>`;
      body += items.map(purchaseRow).join('');
    }
  }
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table purchase-table" data-testid="purchase-table">
        <thead><tr>
          <th scope="col">Descrição</th><th scope="col">Categoria</th><th scope="col">Parcelas</th>
          <th scope="col" class="num">Valor total</th><th scope="col" class="num">Reais lançados</th>
          <th scope="col"><span class="sr-only">Ações</span></th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="table-note">${grouped ? 'Lista agrupada por categoria; todas as parcelas entram automaticamente no realizado de cada mês.' : 'Lista única; todas as parcelas entram automaticamente no realizado de cada mês.'}</p>
  </div>`;
}

function recurringSection(list) {
  if (list.length === 0) {
    return emptyState({
      title: 'Nenhuma despesa recorrente',
      text: 'Aluguel, energia, internet e assinaturas podem ser cadastrados uma vez. Enquanto ativos, eles entram automaticamente como gasto realizado e ocupam o orçamento da categoria em cada mês.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-new-recurring">${icon('plus', 16)} Nova recorrência</button>`,
    });
  }
  const rows = list.map((r) => {
    const method = r.method === 'card' && r.cardName
      ? `${r.methodLabel} · ${r.cardName}`
      : r.methodLabel;
    const skippedCount = Array.isArray(r.skippedMonths) ? r.skippedMonths.length : 0;
    const period = `${monthShortLabel(r.startMonth)} – ${r.endMonth ? monthShortLabel(r.endMonth) : 'sem fim'}${skippedCount ? ` · ${skippedCount} mês(es) excluído(s)` : ''}`;
    return `<tr>
      <td data-label="Descrição">
        <div class="cell-main">
          <strong>${esc(r.description)}</strong>
          <div class="cell-notes"><span>Todo dia ${r.day} · ${esc(period)}</span></div>
        </div>
      </td>
      <td data-label="Categoria">${categoryTag(r.categoryName, r.categoryColor)}</td>
      <td data-label="Forma">${esc(method)}</td>
      <td data-label="Valor" class="num">${esc(formatBRL(r.amountCents))}</td>
      <td data-label="Situação">${r.active ? chip('Ativa', 'green') : chip('Pausada', 'neutral')}</td>
      <td class="cell-actions" data-label="Ações">
        <div class="row-actions">
          <button type="button" class="btn btn-sm" data-action="edit-recurring" data-id="${esc(r.id)}">Editar</button>
          <button type="button" class="btn btn-sm" data-action="toggle-recurring" data-id="${esc(r.id)}">${r.active ? 'Pausar' : 'Retomar'}</button>
          <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-remove-recurring" data-id="${esc(r.id)}" aria-label="Excluir recorrência ${esc(r.description)}" title="Excluir recorrência">${icon('trash', 16)}</button>
        </div>
      </td>
    </tr>`;
  }).join('');
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr>
          <th scope="col">Descrição</th><th scope="col">Categoria</th><th scope="col">Forma</th>
          <th scope="col" class="num">Valor</th><th scope="col">Situação</th><th scope="col"><span class="sr-only">Ações</span></th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </div>`;
}

function projectionTable(rows) {
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr>
          <th scope="col">Mês</th><th scope="col" class="num">Parcelas</th><th scope="col" class="num">Recorrências</th>
          <th scope="col" class="num">Realizado</th><th scope="col" class="num">Sobra planejada</th>
        </tr></thead>
        <tbody>${rows.map((p) => `<tr>
          <td data-label="Mês"><button type="button" class="link-btn" data-action="set-month" data-month="${esc(p.month)}">${esc(monthWithCapital(p.month))}</button></td>
          <td data-label="Parcelas" class="num">${esc(formatBRL(p.installmentAutoCents))}</td>
          <td data-label="Recorrências" class="num">${esc(formatBRL(p.recurringAutoCents))}</td>
          <td data-label="Realizado" class="num"><strong>${esc(formatBRL(p.domesticSpentTotalCents))}</strong></td>
          <td data-label="Sobra planejada" class="num${p.plannedLeftoverCents < 0 ? ' text-red' : ''}">${p.incomeTotalCents === 0 && p.budgetsTotalCents === 0 ? '<span class="muted">sem plano</span>' : esc(formatBRL(p.plannedLeftoverCents))}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="table-note">Parcelas e recorrências automáticas já entram como gasto realizado em cada mês. Meses sem receita ou orçamento aparecem como “sem plano”.</p>
  </div>`;
}

export function renderCommitments(state, ui) {
  const monthText = monthWithCapital(ui.month);
  const m = computeMonth(state, ui.month);
  const categoriesById = new Map(state.categories.map((c) => [c.id, c]));
  const purchases = purchaseSummaries(state);
  const recurring = recurringSummaries(state);
  const projections = projectionRows(state, ui.month, 12);
  const nextMonth = addMonths(ui.month, 1);
  const groupPurchases = ui.purchaseGroupByCategory === true;
  const autoEntries = m.entries.filter((entry) => entry.auto);

  const head = pageHead({
    eyebrow: 'Compromissos',
    title: 'Compromissos e próximos meses',
    subtitle: `Compras parceladas e despesas recorrentes entram automaticamente como gasto realizado em ${monthLabel(ui.month)} e nos meses seguintes. Para mudar ou cancelar uma ocorrência, exclua-a no mês.`,
    actions: `${monthNav(ui)}<button type="button" class="btn" data-action="open-new-purchase">${icon('plus', 18)} Nova compra</button>`,
  });

  return `${head}
    <section class="section" aria-labelledby="auto-title">
      ${sectionHead({
        id: 'auto-title',
        title: `Automáticos em ${monthText}`,
        subtitle: m.autoTotalCents > 0
          ? `${formatBRL(m.autoTotalCents)} já considerados no realizado: parcelas ${formatBRL(m.autoInstallmentsCents)} · recorrências ${formatBRL(m.autoRecurringCents)}.`
          : `Nenhuma parcela ou recorrência automática em ${monthText}.`,
      })}
      ${autoEntries.length
        ? autoTable(autoEntries, categoriesById)
        : emptyState({
          title: 'Nada automático para este mês',
          text: `Nenhuma parcela ou recorrência ativa está sendo considerada em ${monthText}. Você pode navegar para ${monthWithCapital(nextMonth)} ou cadastrar um novo compromisso.`,
        })}
    </section>

    <section class="section" aria-labelledby="purchases-title">
      ${sectionHead({
        id: 'purchases-title',
        title: 'Compras parceladas',
        subtitle: 'Um fato único com cronograma: as parcelas entram automaticamente como gasto realizado em cada mês. Se uma parcela não aconteceu, exclua a ocorrência no mês.',
        action: `<div class="row-actions">
          <button type="button" class="btn btn-sm" data-action="toggle-purchase-group" aria-pressed="${groupPurchases}">${icon('list', 16)} ${groupPurchases ? 'Lista única' : 'Agrupar por categoria'}</button>
          <button type="button" class="btn btn-sm" data-action="open-new-purchase">${icon('plus', 16)} Nova compra parcelada</button>
        </div>`,
      })}
      ${purchasesSection(purchases, groupPurchases)}
    </section>

    <section class="section" aria-labelledby="recurring-title">
      ${sectionHead({
        id: 'recurring-title',
        title: 'Despesas recorrentes',
        subtitle: 'Ocupam o teto da categoria enquanto ativas e entram automaticamente no realizado de cada mês; não são um segundo orçamento.',
        action: `<button type="button" class="btn btn-sm" data-action="open-new-recurring">${icon('plus', 16)} Nova recorrência</button>`,
      })}
      ${recurringSection(recurring)}
    </section>

    <section class="section" aria-labelledby="projection-title">
      ${sectionHead({
        id: 'projection-title',
        title: 'Projeção dos próximos 12 meses',
        subtitle: 'Clique em um mês para levá-lo à tela Mês e a Compromissos.',
      })}
      ${projectionTable(projections)}
    </section>`;
}
