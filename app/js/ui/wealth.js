// Tela Reservas: objetivos, investimentos, posições virtuais e movimentações.
import { formatDateShort, monthShortLabel } from '../core/month.js';
import { computeMonth, goalSummaries, assetSummaries } from '../core/selectors.js';
import {
  esc, formatBRL, chip, icon, pageHead, emptyState, sectionHead, monthNav,
} from './components.js';

function describeEvent(event, state) {
  const asset = state.assets.find((a) => a.id === event.assetId);
  const assetName = asset ? asset.name : 'Investimento removido';
  const goalName = (id) => state.goals.find((g) => g.id === id)?.name || 'objetivo removido';
  if (event.type === 'contribution') {
    const parts = (event.allocations || []).map((a) => `${goalName(a.goalId)} ${formatBRL(a.amountCents)}`).join(' · ');
    return {
      title: `Aporte em ${assetName}`,
      detail: parts,
      amount: formatBRL(event.amountCents),
    };
  }
  if (event.type === 'valuation') {
    const sign = event.amountCents >= 0 ? '+' : '';
    return {
      title: `Saldo de ${assetName} atualizado`,
      detail: `${formatBRL(event.previousBalanceCents)} → ${formatBRL(event.newBalanceCents)} · rendimento proporcional distribuído`,
      amount: `${sign}${formatBRL(event.amountCents)}`,
    };
  }
  if (event.type === 'netting') {
    const from = goalName(event.fromGoalId);
    const to = goalName(event.toGoalId);
    return {
      title: `Compensação virtual em ${assetName}`,
      detail: `${from} → ${to} · sem resgate nem aporte real${event.note ? ` · ${event.note}` : ''}`,
      amount: formatBRL(event.amountCents),
    };
  }
  if (event.type === 'reallocation') {
    const from = event.fromGoalId ? goalName(event.fromGoalId) : 'Não alocado';
    const to = event.toGoalId ? goalName(event.toGoalId) : 'Não alocado';
    return {
      title: `Realocação virtual em ${assetName}`,
      detail: `${from} → ${to}${event.note ? ` · ${event.note}` : ''}`,
      amount: formatBRL(event.amountCents),
    };
  }
  if (event.type === 'withdrawal') {
    if (event.reason === 'reserve_spend') {
      return {
        title: `Reserva usada em gasto · ${goalName(event.goalId)}`,
        detail: `Retirada de ${assetName} para cobrir parte de um lançamento`,
        amount: formatBRL(event.amountCents),
      };
    }
    return {
      title: `Resgate · ${goalName(event.goalId)}`,
      detail: `${assetName}${event.note ? ` · ${event.note}` : ''}`,
      amount: formatBRL(event.amountCents),
    };
  }
  if (event.type === 'receivable_settlement') {
    const debtor = state.debtors.find((d) => d.id === event.debtorId);
    return {
      title: `Recebimento de ${debtor ? debtor.name : 'devedor'}`,
      detail: 'Baixa de valor a receber; não é receita',
      amount: formatBRL(event.amountCents),
    };
  }
  return { title: 'Movimentação', detail: '', amount: '' };
}

function eventsList(state) {
  if (state.events.length === 0) {
    return '<p class="muted">Nenhuma movimentação de reserva ainda.</p>';
  }
  const recent = [...state.events]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, 10);
  const overMonths = new Set();
  for (const month of new Set(recent.filter((event) => event.type === 'netting' && /^\d{4}-\d{2}$/.test(event.month || '')).map((event) => event.month))) {
    if (computeMonth(state, month).nettedOverCents > 0) overMonths.add(month);
  }
  const rows = recent.map((event) => {
    const info = describeEvent(event, state);
    if (event.type === 'netting' && overMonths.has(event.month)) {
      info.detail = `${info.detail} · acima do que o mês justifica`;
    }
    return `<tr>
      <td data-label="Data">${esc(formatDateShort(event.date))}</td>
      <td data-label="Movimentação">
        <div class="cell-main"><strong>${esc(info.title)}</strong>${info.detail ? `<div class="cell-notes"><span>${esc(info.detail)}</span></div>` : ''}</div>
      </td>
      <td data-label="Valor" class="num">${esc(info.amount)}</td>
    </tr>`;
  }).join('');
  return `<div class="card table-card">
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead><tr><th scope="col">Data</th><th scope="col">Movimentação</th><th scope="col" class="num">Valor</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </div>`;
}

function goalRuleText(mode) {
  if (mode === 'categories') return 'Orçamento vinculado: o que não for gasto vira aporte; excesso sai desta reserva.';
  if (mode === 'leftover') return 'Recebe toda a sobra do mês até o teto; depois o excedente transborda.';
  if (mode === 'fixed') return 'Aporte fixo mensal planejado. A meta é só progresso e não limita o saldo.';
  return 'Aportes planejados manualmente (legado). A meta limita o teto quando não há teto explícito.';
}

function goalsSection(goals, m) {
  if (goals.length === 0) {
    return emptyState({
      title: 'Nenhum objetivo criado',
      text: 'Reservas guardam dinheiro para uma finalidade. A meta é opcional; quando definida, os aportes param ao atingi-la. Reserva não é categoria nem orçamento.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-new-goal">${icon('plus', 16)} Criar objetivo</button>`,
    });
  }
  const rowsById = new Map((m?.goalRows || []).map((row) => [row.id, row]));
  const cards = goals.map((goal) => {
    const row = rowsById.get(goal.id);
    const capCents = Number.isSafeInteger(goal.capCents) ? goal.capCents : (goal.targetCents || 0);
    const targetCents = goal.targetCents || 0;
    const referenceCents = targetCents > 0 ? targetCents : capCents;
    const hasReference = referenceCents > 0;
    const percent = hasReference ? Math.min(Math.round((goal.balanceCents / referenceCents) * 100), 100) : 0;
    const capReached = capCents > 0 && goal.balanceCents >= capCents;
    const legacyMeta = goal.mode === 'manual' && capCents > 0 && targetCents === capCents;
    let planned;
    if (goal.mode === 'categories') {
      planned = `Orçamento vinculado no mês: ${formatBRL(row ? row.plannedBudgetCents : 0)} · Gasto real: ${formatBRL(row ? row.actualSpentCents : 0)}.`;
    } else if (goal.mode === 'leftover') {
      planned = `Sobra planejada do mês: ${formatBRL(m ? m.plannedEmergencyCents : 0)}.`;
    } else if (goal.plannedRawCents > 0) {
      planned = goal.plannedEffectiveCents < goal.plannedRawCents
        ? `Aporte planejado no mês: ${formatBRL(goal.plannedEffectiveCents)} (de ${formatBRL(goal.plannedRawCents)}, limitado ao teto).`
        : `Aporte planejado no mês: ${formatBRL(goal.plannedEffectiveCents)}.`;
    } else {
      planned = 'Sem aporte planejado neste mês.';
    }
    const pending = [];
    if (row) {
      if (row.pendingContributionCents > 0) pending.push(`Aporte pendente: ${formatBRL(row.pendingContributionCents)}.`);
      if (row.pendingOverflowContributionCents > 0) pending.push(`Transbordo pendente: ${formatBRL(row.pendingOverflowContributionCents)}.`);
      if (row.pendingWithdrawalCents > 0) pending.push(`Resgate pendente: ${formatBRL(row.pendingWithdrawalCents)}.`);
      if (row.uncoveredCents > 0) pending.push(`Descoberto: ${formatBRL(row.uncoveredCents)} (gasto do salário).`);
      if (row.confirmedContributionCents > 0) pending.push(`Confirmado no mês: ${formatBRL(row.confirmedContributionCents)}.`);
    }
    return `<article class="card goal-card" data-testid="goal-card">
      <div class="goal-card-head">
        <div>
          <h3>${esc(goal.name)}</h3>
          ${goal.note ? `<p class="help">${esc(goal.note)}</p>` : ''}
        </div>
        ${capReached && !legacyMeta ? chip('Teto atingido', 'amber') : goal.reached ? chip('Meta atingida', 'green') : ''}
      </div>
      <p class="goal-balance">${esc(formatBRL(goal.balanceCents))}</p>
      ${hasReference
        ? `<progress class="budget-progress" max="100" value="${percent}" aria-label="Progresso de ${esc(goal.name)}: ${percent}% de ${esc(formatBRL(referenceCents))}"></progress>
          <p class="help">${capReached && !legacyMeta
            ? `Teto de ${formatBRL(capCents)} atingido.${goal.overflowGoalId ? ' O excedente segue para o objetivo de transbordo.' : ''}`
            : (targetCents > 0 && goal.balanceCents >= targetCents
              ? `Meta de ${formatBRL(targetCents)} atingida.${capCents > 0 ? ' Novos aportes planejados ficam pausados.' : ' Continua recebendo.'}`
              : `Faltam ${formatBRL(Math.max(referenceCents - goal.balanceCents, 0))} para ${targetCents > 0 ? 'a meta' : 'o teto'} de ${formatBRL(referenceCents)}.`)}</p>`
        : '<p class="help">Sem meta ou teto definidos. Todo aporte é permitido.</p>'}
      <p class="help">${esc(goalRuleText(goal.mode))}</p>
      ${row && row.linkedCategories.length ? `<p class="help">Categorias: ${esc(row.linkedCategories.map((c) => c.name).join(', '))}.</p>` : ''}
      <p class="help">${esc(planned)}</p>
      ${pending.length ? `<p class="help">${esc(pending.join(' '))}</p>` : ''}
      <div class="card-actions">
        <button type="button" class="btn btn-sm btn-primary" data-action="open-contribute" data-goal-id="${esc(goal.id)}">Aportar</button>
        <button type="button" class="btn btn-sm" data-action="open-withdraw" data-goal-id="${esc(goal.id)}">Resgatar</button>
        <button type="button" class="btn btn-sm" data-action="edit-goal" data-id="${esc(goal.id)}">Editar</button>
        <button type="button" class="btn btn-sm btn-danger-outline" data-action="ask-remove-goal" data-id="${esc(goal.id)}">Excluir</button>
      </div>
    </article>`;
  }).join('');
  return `<div class="goal-grid">${cards}</div>`;
}

function assetsSection(assets) {
  if (assets.length === 0) {
    return emptyState({
      title: 'Nenhum investimento cadastrado',
      text: 'Cadastre um investimento com o saldo atual. Você distribui esse saldo entre objetivos por posições virtuais; o dinheiro real não é movido por isso.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-new-asset">${icon('plus', 16)} Cadastrar investimento</button>`,
    });
  }
  const cards = assets.map((asset) => {
    const positions = asset.positions.length
      ? `<ul class="position-list">${asset.positions.map((p) => `<li><span>${esc(p.goalName)}</span><strong>${esc(formatBRL(p.amountCents))} <small>${Math.round(p.share * 100)}%</small></strong></li>`).join('')}</ul>`
      : '<p class="help">Nenhuma posição virtual: todo o saldo está não alocado.</p>';
    return `<article class="card asset-card" data-testid="asset-card">
      <div class="asset-head">
        <div>
          <h3>${esc(asset.name)}</h3>
          <p class="help">${esc(asset.type)}${asset.institution ? ` · ${esc(asset.institution)}` : ''}</p>
        </div>
        <strong class="asset-balance">${esc(formatBRL(asset.balanceCents))}</strong>
      </div>
      <dl class="asset-facts">
        <div><dt>Alocado a objetivos</dt><dd>${esc(formatBRL(asset.allocatedCents))}</dd></div>
        <div><dt>Não alocado</dt><dd>${esc(formatBRL(asset.unallocatedCents))}</dd></div>
      </dl>
      ${positions}
      <div class="card-actions">
        <button type="button" class="btn btn-sm" data-action="open-update-balance" data-asset-id="${esc(asset.id)}">Atualizar saldo</button>
        <button type="button" class="btn btn-sm btn-primary" data-action="open-contribute" data-asset-id="${esc(asset.id)}">Aportar</button>
        <button type="button" class="btn btn-sm" data-action="open-reallocate" data-asset-id="${esc(asset.id)}">Realocar</button>
        <button type="button" class="btn btn-sm" data-action="open-withdraw" data-asset-id="${esc(asset.id)}">Resgatar</button>
        <button type="button" class="btn btn-sm btn-danger-outline" data-action="ask-remove-asset" data-id="${esc(asset.id)}">Excluir</button>
      </div>
    </article>`;
  }).join('');
  return `<div class="card-grid">${cards}</div>`;
}

export function renderWealth(state, ui) {
  const goals = goalSummaries(state, ui.month);
  const assets = assetSummaries(state, ui.month);
  const m = computeMonth(state, ui.month);
  const totalAssets = assets.reduce((acc, a) => acc + a.balanceCents, 0);
  const totalAllocated = assets.reduce((acc, a) => acc + a.allocatedCents, 0);
  const totalUnallocated = assets.reduce((acc, a) => acc + a.unallocatedCents, 0);

  const head = pageHead({
    eyebrow: 'Reservas',
    title: 'Reservas e investimentos',
    subtitle: 'Objetivos ficam separados do orçamento. O saldo dos investimentos é atualizado manualmente; rendimento e realocação entre posições são proporcionais e virtuais.',
    actions: `<div class="row-actions">${monthNav(ui)}<button type="button" class="btn btn-sm" data-action="open-month-strategy">Melhor estratégia</button><button type="button" class="btn btn-sm" data-action="confirm-month-movements">Confirmar movimentos</button><button type="button" class="btn btn-primary" data-action="open-contribute">${icon('plus', 18)} Aportar</button></div>`,
  });

  return `${head}
    <section class="summary-band card" aria-label="Resumo de reservas e investimentos">
      <div class="summary-grid summary-grid-4">
        <div class="summary-cell">
          <p class="summary-label">Total investido</p>
          <p class="summary-value">${esc(formatBRL(totalAssets))}</p>
          <p class="summary-note">Saldo atual dos investimentos</p>
        </div>
        <div class="summary-cell">
          <p class="summary-label">Alocado a objetivos</p>
          <p class="summary-value">${esc(formatBRL(totalAllocated))}</p>
          <p class="summary-note">Soma das posições virtuais</p>
        </div>
        <div class="summary-cell">
          <p class="summary-label">Não alocado</p>
          <p class="summary-value">${esc(formatBRL(totalUnallocated))}</p>
          <p class="summary-note">Saldo ainda sem objetivo</p>
        </div>
        <div class="summary-cell">
          <p class="summary-label">Aportes planejados</p>
          <p class="summary-value">${esc(formatBRL(m.effectiveContributionsCents))}</p>
          <p class="summary-note">${monthShortLabel(ui.month)} · limitado ao teto de cada objetivo</p>
          <button type="button" class="link-btn" data-action="open-contributions-plan">Planejar aportes</button>
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="goals-title">
      ${sectionHead({
        id: 'goals-title',
        title: 'Objetivos e reservas',
        subtitle: 'Cada objetivo tem um saldo virtual distribuído entre investimentos e pode receber orçamentos vinculados ou a sobra do mês.',
        action: `<button type="button" class="btn btn-sm" data-action="open-new-goal">${icon('plus', 16)} Novo objetivo</button>`,
      })}
      ${goalsSection(goals, m)}
    </section>

    <section class="section" aria-labelledby="assets-title">
      ${sectionHead({
        id: 'assets-title',
        title: 'Investimentos',
        subtitle: 'O saldo é atualizado manualmente. Rendimento é distribuído na proporção das posições; realocar só move rótulos virtuais.',
        action: `<button type="button" class="btn btn-sm" data-action="open-new-asset">${icon('plus', 16)} Novo investimento</button>`,
      })}
      ${assetsSection(assets)}
    </section>

    <section class="section" aria-labelledby="events-title">
      ${sectionHead({
        id: 'events-title',
        title: 'Movimentações recentes',
        subtitle: 'Últimos aportes, atualizações de saldo, realocações, resgates e usos de reserva.',
      })}
      ${eventsList(state)}
    </section>`;
}
