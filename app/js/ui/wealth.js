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
  const rows = recent.map((event) => {
    const info = describeEvent(event, state);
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

function goalsSection(goals) {
  if (goals.length === 0) {
    return emptyState({
      title: 'Nenhum objetivo criado',
      text: 'Reservas guardam dinheiro para uma finalidade. A meta é opcional; quando definida, os aportes param ao atingi-la. Reserva não é categoria nem orçamento.',
      actions: `<button type="button" class="btn btn-primary btn-sm" data-action="open-new-goal">${icon('plus', 16)} Criar objetivo</button>`,
    });
  }
  const cards = goals.map((goal) => {
    const hasTarget = goal.targetCents > 0;
    const percent = hasTarget ? Math.min(Math.round((goal.balanceCents / goal.targetCents) * 100), 100) : 0;
    const planned = goal.plannedRawCents > 0
      ? (goal.plannedEffectiveCents < goal.plannedRawCents
        ? `Aporte planejado no mês: ${formatBRL(goal.plannedEffectiveCents)} (de ${formatBRL(goal.plannedRawCents)}, limitado à meta).`
        : `Aporte planejado no mês: ${formatBRL(goal.plannedEffectiveCents)}.`)
      : 'Sem aporte planejado neste mês.';
    return `<article class="card goal-card" data-testid="goal-card">
      <div class="goal-card-head">
        <div>
          <h3>${esc(goal.name)}</h3>
          ${goal.note ? `<p class="help">${esc(goal.note)}</p>` : ''}
        </div>
        ${goal.reached ? chip('Meta atingida', 'green') : ''}
      </div>
      <p class="goal-balance">${esc(formatBRL(goal.balanceCents))}</p>
      ${hasTarget
        ? `<progress class="budget-progress" max="100" value="${percent}" aria-label="Progresso de ${esc(goal.name)}: ${percent}% da meta de ${esc(formatBRL(goal.targetCents))}"></progress>
          <p class="help">${goal.reached
            ? `Meta de ${formatBRL(goal.targetCents)} atingida. Novos aportes planejados ficam pausados.`
            : `Faltam ${formatBRL(goal.missingCents)} para a meta de ${formatBRL(goal.targetCents)}.`}</p>`
        : '<p class="help">Sem meta definida. Todo aporte é permitido.</p>'}
      <p class="help">${esc(planned)}</p>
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
    actions: `${monthNav(ui)}<button type="button" class="btn btn-primary" data-action="open-contribute">${icon('plus', 18)} Aportar</button>`,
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
          <p class="summary-note">${monthShortLabel(ui.month)} · limitado ao que falta para cada meta</p>
          <button type="button" class="link-btn" data-action="open-contributions-plan">Planejar aportes</button>
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="goals-title">
      ${sectionHead({
        id: 'goals-title',
        title: 'Objetivos e reservas',
        subtitle: 'Cada objetivo tem um saldo virtual distribuído entre investimentos. A meta interrompe os aportes, mas não retira excedente automaticamente.',
        action: `<button type="button" class="btn btn-sm" data-action="open-new-goal">${icon('plus', 16)} Novo objetivo</button>`,
      })}
      ${goalsSection(goals)}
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
