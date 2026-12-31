// Tela Compromissos: previsões do mês, compras parceladas, recorrências e projeção.
import { METHOD_LABELS, categoryColor } from '../core/model.js';
import { formatDateShort, monthLabel, monthShortLabel, monthWithCapital, addMonths } from '../core/month.js';
import {
  computeMonth, projectionRows, purchaseSummaries, recurringSummaries,
} from '../core/selectors.js';
import {
  esc, formatBRL, chip, icon, pageHead, emptyState, sectionHead, monthNav, categoryTag,
} from './components.js';

function forecastTable(items, categoriesById) {
  const rows = items.map((item) => {
    const meta = item.kind === 'installment'
      ? `Parcela ${item.installmentNumber}/${item.installmentTotal} · ${item.cardName}`
      : `Recorrente · ${METHOD_LABELS[item.method] || item.method}${item.cardName ? ` · ${item.cardName}` : ''}`;
    const category = categoriesById.get(item.categoryId);
    return `<tr>
      <td data-label="Tipo">${chip('Estimado', 'neutral')}</td>
      <td data-label="Descrição">
        <div class="cell-main">
          <strong>${esc(item.description)}</strong>
          <div class="cell-notes"><span>${esc(meta)}</span></div>
        </div>
      </td>
      <td data-label="Categoria">${category ? categoryTag(category.name, categoryColor(category)) : 'Categoria removida'}</td>
      <td data-label="Valor" class="num">${esc(formatBRL(item.amountCents))}</td>
      <td class="cell-actions" data-label="Ações">
        <button type="button" class="btn btn-sm btn-primary" data-action="launch-forecast" data-source-id="${esc(item.sourceId)}">Lançar</button>
      </td>
    </tr>`;
  }).join('');
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr>
          <th scope="col">Tipo</th><th scope="col">Descrição</th><th scope="col">Categoria</th>
          <th scope="col" class="num">Valor</th><th scope="col"><span class="sr-only">Ações</span></th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="table-note">Estimado são parcelas e recorrências ainda não lançadas neste mês. Lançar cria o movimento real e baixa a previsão.</p>
  </div>`;
}

function purchaseRow(purchase) {
  const percent = Math.round((purchase.linkedCount / purchase.installmentCount) * 100);
  const linkedText = purchase.linkedNumbers.length
    ? purchase.linkedNumbers.join(', ')
    : 'nenhuma';
  return `<tr data-testid="purchase-card">
    <td data-label="Descrição">
      <div class="cell-main">
        <strong>${esc(purchase.description)}</strong>
        <div class="cell-notes"><span>${esc(purchase.cardName)} · primeira fatura ${esc(monthShortLabel(purchase.firstInvoiceMonth))}</span></div>
        <progress class="budget-progress" max="100" value="${percent}" aria-label="Parcelas lançadas de ${esc(purchase.description)}: ${purchase.linkedCount} de ${purchase.installmentCount}"></progress>
      </div>
    </td>
    <td data-label="Categoria">${categoryTag(purchase.categoryName, purchase.categoryColor)}</td>
    <td data-label="Parcelas">
      <div class="cell-main">
        <strong>${purchase.linkedCount} de ${purchase.installmentCount} lançadas</strong>
        <div class="cell-notes"><span>Números lançados: ${esc(linkedText)}</span></div>
      </div>
    </td>
    <td data-label="Valor total" class="num"><strong>${esc(formatBRL(purchase.totalCents))}</strong></td>
    <td data-label="Já lançado" class="num">${esc(formatBRL(purchase.linkedCents))}</td>
    <td class="cell-actions" data-label="Ações">
      <div class="row-actions">
        ${purchase.remainingCount > 0
          ? `<button type="button" class="btn btn-sm btn-primary" data-action="launch-purchase" data-id="${esc(purchase.id)}">Lançar próxima parcela</button>`
          : chip('Quitada', 'green')}
        <button type="button" class="btn btn-sm btn-danger-outline" data-action="ask-remove-purchase" data-id="${esc(purchase.id)}"${purchase.linkedCount > 0 ? ' disabled title="Exclua os lançamentos vinculados antes"' : ''}>Excluir compra</button>
      </div>
    </td>
  </tr>`;
}

function purchasesSection(purchases, grouped = false) {
  if (purchases.length === 0) {
    return emptyState({
      title: 'Nenhuma compra parcelada',
      text: 'Cadastre uma compra parcelada para gerar o cronograma das próximas faturas. As parcelas entram como previsão até serem lançadas ou importadas.',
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
          <th scope="col" class="num">Valor total</th><th scope="col" class="num">Já lançado</th>
          <th scope="col"><span class="sr-only">Ações</span></th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="table-note">${grouped ? 'Lista agrupada por categoria; cada parcela real baixa a previsão do mês correspondente.' : 'Lista única; cada parcela real baixa a previsão do mês correspondente.'}</p>
  </div>`;
}

function recurringSection(list) {
  if (list.length === 0) {
    return emptyState({
      title: 'Nenhuma despesa recorrente',
      text: 'Aluguel, energia, internet e assinaturas podem ser cadastrados uma vez. Enquanto ativos, eles ocupam o orçamento da categoria como previsão em cada mês.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-new-recurring">${icon('plus', 16)} Nova recorrência</button>`,
    });
  }
  const rows = list.map((r) => {
    const method = r.method === 'card' && r.cardName
      ? `${r.methodLabel} · ${r.cardName}`
      : r.methodLabel;
    const period = `${monthShortLabel(r.startMonth)} – ${r.endMonth ? monthShortLabel(r.endMonth) : 'sem fim'}`;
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
          ${r.active ? `<button type="button" class="btn btn-sm btn-primary" data-action="launch-recurring" data-id="${esc(r.id)}">Lançar</button>` : ''}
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
          <th scope="col" class="num">Previsto</th><th scope="col" class="num">Sobra planejada</th>
        </tr></thead>
        <tbody>${rows.map((p) => `<tr>
          <td data-label="Mês"><button type="button" class="link-btn" data-action="set-month" data-month="${esc(p.month)}">${esc(monthWithCapital(p.month))}</button></td>
          <td data-label="Parcelas" class="num">${esc(formatBRL(p.forecastInstallmentsCents))}</td>
          <td data-label="Recorrências" class="num">${esc(formatBRL(p.forecastRecurringCents))}</td>
          <td data-label="Previsto" class="num"><strong>${esc(formatBRL(p.forecastTotalCents))}</strong></td>
          <td data-label="Sobra planejada" class="num${p.plannedLeftoverCents < 0 ? ' text-red' : ''}">${p.incomeTotalCents === 0 && p.budgetsTotalCents === 0 ? '<span class="muted">sem plano</span>' : esc(formatBRL(p.plannedLeftoverCents))}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="table-note">Considera apenas o plano cadastrado em cada mês e os compromissos ainda não lançados. Meses sem receita ou orçamento aparecem como “sem plano”.</p>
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

  const head = pageHead({
    eyebrow: 'Compromissos',
    title: 'Compromissos e próximos meses',
    subtitle: `Compras parceladas e despesas recorrentes viram previsão em ${monthLabel(ui.month)} e nos meses seguintes, sem contar duas vezes o que já foi lançado.`,
    actions: `${monthNav(ui)}<button type="button" class="btn" data-action="open-new-purchase">${icon('plus', 18)} Nova compra</button>`,
  });

  return `${head}
    <section class="section" aria-labelledby="forecast-title">
      ${sectionHead({
        id: 'forecast-title',
        title: `Previstos em ${monthText}`,
        subtitle: m.forecastTotalCents > 0
          ? `${formatBRL(m.forecastTotalCents)} ainda não lançados: parcelas ${formatBRL(m.forecastInstallmentsCents)} · recorrências ${formatBRL(m.forecastRecurringCents)}.`
          : 'Nenhuma parcela ou recorrência pendente de lançamento neste mês.',
      })}
      ${m.forecastItems.length
        ? forecastTable(m.forecastItems, categoriesById)
        : emptyState({
          title: 'Nada previsto para este mês',
          text: `Nenhuma parcela ou recorrência ativa está pendente em ${monthText}. Você pode navegar para ${monthWithCapital(nextMonth)} ou cadastrar um novo compromisso.`,
        })}
    </section>

    <section class="section" aria-labelledby="purchases-title">
      ${sectionHead({
        id: 'purchases-title',
        title: 'Compras parceladas',
        subtitle: 'Um fato único com cronograma: a parcela real baixa a previsão daquele mês.',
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
        subtitle: 'Ocupam o teto da categoria enquanto ativas; não são um segundo orçamento.',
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
