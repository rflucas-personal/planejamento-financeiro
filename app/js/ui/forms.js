// Diálogos de criação/edição. A UI só coleta dados e chama comandos do núcleo;
// mensagens de erro vindas do núcleo são mostradas no próprio diálogo.
import {
  PAYMENT_METHODS, METHOD_LABELS, ASSET_TYPES, categoryColor, nextCategoryColor,
} from '../core/model.js';
import {
  addIncome, removeIncome, setBudget, setContribution, addPurchase, addEntry, updateEntry,
  addRecurring, updateRecurring, addCategory, updateCategory, addCard, addDebtor,
  addRule, settleReceivable, addReceivedIncome, updateReceivedIncome, removeReceivedIncome,
} from '../core/planning.js';
import {
  addGoal, updateGoal, addAsset, contribute, reallocate, updateAssetBalance, withdrawReserve,
} from '../core/wealth.js';
import { confirmMonthMovements, planMonthStrategy, applyMonthStrategy } from '../core/allocations.js';
import {
  createEncryptedBackup, markBackupDone, validateBackupPassword,
} from '../core/backup.js';
import {
  addMonths, isValidMonth, monthDiff, monthLabel, monthWithCapital, formatDateShort,
  localDateFromInstant, localMonthFromInstant,
} from '../core/month.js';
import { formatBRL, parseAmountToCents, formatAmountInput } from '../core/money.js';
import { planFor, resolvePlan } from '../core/plan.js';
import { receivableSummaries, goalSummaries, computeMonth } from '../core/selectors.js';
import {
  esc, icon, fieldText, fieldSelect, fieldTextarea, fieldCheckbox, options,
  categoryOptions, placeholderOption,
} from './components.js';

function localToday(app) {
  return localDateFromInstant(app.ctx.now());
}

function localCurrentMonth(app) {
  return localMonthFromInstant(app.ctx.now());
}

function clampDay(month, day) {
  const [year, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return Math.min(Math.max(1, day), last);
}

function dateInMonthWithDay(month, day) {
  return `${month}-${String(clampDay(month, day)).padStart(2, '0')}`;
}

function defaultDateForMonth(app, month) {
  const today = localToday(app);
  if (month === today.slice(0, 7)) return today;
  return dateInMonthWithDay(month, Number(today.slice(8, 10)));
}

function moneyValue(cents) {
  return typeof cents === 'number' ? formatAmountInput(cents) : '';
}

export function confirmAction(app, { title, message, confirmLabel = 'Confirmar', danger = false, onConfirm }) {
  app.openDialog({
    title,
    body: `<p class="confirm-text">${esc(message)}</p>`,
    submitLabel: confirmLabel,
    cancelLabel: 'Cancelar',
    danger,
    onSubmit: async () => { await onConfirm(); },
  });
}

// ------------------------------------------------------------------ plano do mês

function planDialogNote(state, month) {
  const resolved = resolvePlan(state, month);
  if (!resolved.sourceMonth) {
    return `Sem plano definido até ${monthWithCapital(month)}. A primeira edição cria um plano próprio para este mês e os meses seguintes herdam.`;
  }
  if (resolved.inherited) {
    return `Valores herdados de ${monthWithCapital(resolved.sourceMonth)}. Ao editar, este mês passa a ter plano próprio e os meses seguintes herdam este novo plano.`;
  }
  return `Plano próprio de ${monthWithCapital(month)}. Os meses seguintes herdam estes valores até você editar outro mês.`;
}

export function openIncomeDialog(app) {
  const ui = app.ui;
  app.openDialog({
    title: `Receitas de ${monthWithCapital(ui.month)}`,
    cancelLabel: 'Fechar',
    submitLabel: 'Adicionar receita',
    body: () => {
      const plan = planFor(app.state, ui.month);
      const list = plan.incomes.length
        ? plan.incomes.map((income) => `<li class="manage-row">
            <span>${esc(income.label)}</span>
            <div class="row-actions">
              <strong>${esc(formatBRL(income.amountCents))}</strong>
              <button type="button" class="btn btn-icon btn-ghost btn-sm" data-dialog-action="remove-income" data-id="${esc(income.id)}" aria-label="Remover receita ${esc(income.label)}" title="Remover receita">${icon('trash', 16)}</button>
            </div>
          </li>`).join('')
        : '<li class="muted">Nenhuma receita planejada neste mês.</li>';
      return `<p class="field-hint" data-testid="plan-dialog-origin">${esc(planDialogNote(app.state, ui.month))}</p>
        <ul class="manage-list" data-testid="income-list">${list}</ul>
        <div class="inline-form-grid">
          ${fieldText('income-label', 'Nova receita', { placeholder: 'Ex.: Salário', autofocus: true, required: true })}
          ${fieldText('income-amount', 'Valor', { placeholder: '0,00', attrs: 'inputmode="decimal"', required: true })}
        </div>
        <p class="field-hint">A receita planejada alimenta a sobra do mês. Recebimentos de reembolsáveis não entram aqui.</p>`;
    },
    onAction: (action, el) => {
      if (action !== 'remove-income') return undefined;
      app.commit(removeIncome(app.state, { month: app.ui.month, id: el.dataset.id }, app.ctx), 'Receita removida.');
      return 'refresh';
    },
    onSubmit: (values) => {
      const label = String(values.get('income-label') || '');
      const raw = String(values.get('income-amount') || '').trim();
      if (!raw) throw new Error('Informe o valor da receita.');
      const amountCents = parseAmountToCents(raw);
      if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 2.500,00.');
      app.commit(addIncome(app.state, { month: app.ui.month, label, amountCents }, app.ctx), 'Receita adicionada.');
      return 'keep';
    },
  });
}

export function openBudgetsDialog(app) {
  const ui = app.ui;
  app.openDialog({
    title: `Orçamentos de ${monthWithCapital(ui.month)}`,
    description: `${planDialogNote(app.state, ui.month)} Deixe vazio para não definir orçamento. O teto é total da categoria; parcelas e recorrências automáticas entram no realizado e consomem esse teto, não somam por cima.`,
    submitLabel: 'Salvar orçamentos',
    body: () => {
      const budgets = planFor(app.state, ui.month).budgets || {};
      const rows = app.state.categories.map((category) => `<div class="budget-field">
          <label for="budget-${esc(category.id)}">
            <span>${esc(category.name)}</span>
            <small>${esc(category.group)}</small>
          </label>
          <input id="budget-${esc(category.id)}" name="budget-${esc(category.id)}" type="text" inputmode="decimal" placeholder="0,00" value="${esc(budgets[category.id] ? moneyValue(budgets[category.id]) : '')}">
        </div>`).join('');
      return `<div class="budget-grid">${rows}</div>`;
    },
    onSubmit: (values) => {
      let next = app.state;
      let changed = false;
      for (const category of app.state.categories) {
        const raw = String(values.get(`budget-${category.id}`) ?? '').trim();
        let amountCents = 0;
        if (raw !== '') {
          const parsed = parseAmountToCents(raw);
          if (parsed === null) throw new Error(`Orçamento de ${category.name} inválido. Use, por exemplo, 750,00.`);
          if (parsed < 0) throw new Error(`O orçamento de ${category.name} não pode ser negativo.`);
          amountCents = parsed;
        }
        const current = planFor(app.state, app.ui.month).budgets?.[category.id] || 0;
        if (amountCents !== current) {
          next = setBudget(next, { month: app.ui.month, categoryId: category.id, amountCents }, app.ctx);
          changed = true;
        }
      }
      if (changed) app.commit(next, 'Orçamentos salvos.');
      else app.toast('Nenhuma alteração nos orçamentos.', 'info');
    },
  });
}

export function openContributionsPlanDialog(app) {
  const ui = app.ui;
  const goals = goalSummaries(app.state, ui.month).filter((goal) => goal.mode === 'fixed' || goal.mode === 'manual');
  if (goals.length === 0) {
    app.openDialog({
      title: 'Planejar aportes',
      cancelLabel: 'Fechar',
      submitLabel: null,
      body: '<p>Nenhum objetivo de aporte fixo ou manual cadastrado. Objetivos vinculados a orçamentos e a Emergência são calculados automaticamente pelo mês.</p>',
    });
    return;
  }
  app.openDialog({
    title: `Aportes planejados de ${monthWithCapital(ui.month)}`,
    description: `${planDialogNote(app.state, ui.month)} O aporte planejado vale para objetivos de aporte fixo/manual. Objetivos vinculados a orçamentos e a Emergência são calculados automaticamente.`,
    submitLabel: 'Salvar aportes',
    body: () => {
      const plan = planFor(app.state, ui.month).contributions || {};
      const rows = goals.map((goal) => {
        const summary = goalSummaries(app.state, ui.month).find((g) => g.id === goal.id);
        const atCap = Boolean(summary && summary.capReached && goal.capCents > 0);
        const hint = atCap
          ? 'Teto atingido — novos aportes ficam pausados.'
          : goal.targetCents > 0
            ? `Meta: ${formatBRL(goal.targetCents)} (progresso; não limita aportes).`
            : 'Sem meta definida.';
        return `<div class="budget-field">
          <label for="plan-${esc(goal.id)}">
            <span>${esc(goal.name)}</span>
            <small>${esc(hint)}</small>
          </label>
          <input id="plan-${esc(goal.id)}" name="plan-${esc(goal.id)}" type="text" inputmode="decimal" placeholder="0,00" value="${esc(plan[goal.id] ? moneyValue(plan[goal.id]) : '')}"${atCap ? ' disabled' : ''}>
        </div>`;
      }).join('');
      return `<div class="budget-grid single-column">${rows}</div>`;
    },
    onSubmit: (values) => {
      let next = app.state;
      let changed = false;
      for (const goal of goals) {
        const raw = String(values.get(`plan-${goal.id}`) ?? '').trim();
        let amountCents = 0;
        if (raw !== '') {
          const parsed = parseAmountToCents(raw);
          if (parsed === null) throw new Error(`Valor inválido para ${goal.name}. Use, por exemplo, 300,00.`);
          if (parsed < 0) throw new Error(`O aporte planejado para ${goal.name} não pode ser negativo.`);
          amountCents = parsed;
        }
        const current = planFor(app.state, app.ui.month).contributions?.[goal.id] || 0;
        if (amountCents !== current) {
          next = setContribution(next, { month: app.ui.month, goalId: goal.id, amountCents }, app.ctx);
          changed = true;
        }
      }
      if (changed) app.commit(next, 'Aportes planejados salvos.');
      else app.toast('Nenhuma alteração nos aportes planejados.', 'info');
    },
  });
}

export function openReceivedIncomeDialog(app, editId = null) {
  const ui = app.ui;
  const editing = editId ? app.state.receivedIncomes.find((income) => income.id === editId) : null;
  if (editId && !editing) {
    app.toast('Receita recebida não encontrada.', 'error');
    return;
  }
  if (editing) {
    app.openDialog({
      title: 'Editar receita recebida',
      submitLabel: 'Salvar receita',
      body: `<div class="form-grid">
          ${fieldText('received-income-date', 'Data do recebimento', { value: editing.date, type: 'date', required: true })}
          ${fieldText('received-income-description', 'Descrição', { value: editing.description, required: true, autofocus: true, placeholder: 'Ex.: Salário' })}
          ${fieldText('received-income-amount', 'Valor recebido', { value: moneyValue(editing.amountCents), required: true, attrs: 'inputmode="decimal"', placeholder: '0,00' })}
        </div>`,
      onSubmit: (values) => {
        const date = String(values.get('received-income-date') || '');
        const description = String(values.get('received-income-description') || '');
        const raw = String(values.get('received-income-amount') || '').trim();
        const amountCents = parseAmountToCents(raw);
        if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 2.500,00.');
        const next = updateReceivedIncome(app.state, { id: editing.id, date, description, amountCents }, app.ctx);
        app.commit(next, 'Receita recebida atualizada.');
      },
    });
    return;
  }
  app.openDialog({
    title: `Receitas recebidas de ${monthWithCapital(ui.month)}`,
    cancelLabel: 'Fechar',
    submitLabel: 'Adicionar receita recebida',
    body: () => {
      const incomes = app.state.receivedIncomes
        .filter((income) => income.date.slice(0, 7) === ui.month)
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      const list = incomes.length
        ? incomes.map((income) => `<li class="manage-row">
            <span><strong>${esc(income.description)}</strong><span class="muted"> · ${esc(formatDateShort(income.date))}</span></span>
            <div class="row-actions">
              <strong>${esc(formatBRL(income.amountCents))}</strong>
              <button type="button" class="btn btn-icon btn-ghost btn-sm" data-dialog-action="edit-received-income" data-id="${esc(income.id)}" aria-label="Editar receita recebida ${esc(income.description)}" title="Editar receita recebida">${icon('edit', 16)}</button>
              <button type="button" class="btn btn-icon btn-ghost btn-sm" data-dialog-action="remove-received-income" data-id="${esc(income.id)}" aria-label="Remover receita recebida ${esc(income.description)}" title="Remover receita recebida">${icon('trash', 16)}</button>
            </div>
          </li>`).join('')
        : '<li class="muted">Nenhuma receita recebida neste mês.</li>';
      return `<p class="field-hint">A receita recebida é o dinheiro que realmente entrou no mês. Ela é usada na sobra real, na Emergência e no transbordo para Futura Casa.</p>
        <ul class="manage-list" data-testid="received-income-list">${list}</ul>
        <div class="inline-form-grid">
          ${fieldText('received-income-date', 'Data do recebimento', { value: defaultDateForMonth(app, ui.month), type: 'date', required: true })}
          ${fieldText('received-income-description', 'Descrição', { placeholder: 'Ex.: Salário', required: true, autofocus: true })}
          ${fieldText('received-income-amount', 'Valor recebido', { placeholder: '0,00', required: true, attrs: 'inputmode="decimal"' })}
        </div>`;
    },
    onAction: (action, el) => {
      if (action === 'remove-received-income') {
        app.commit(removeReceivedIncome(app.state, { id: el.dataset.id }, app.ctx), 'Receita recebida removida.');
        return 'refresh';
      }
      if (action === 'edit-received-income') {
        openReceivedIncomeDialog(app, el.dataset.id);
        return undefined;
      }
      return undefined;
    },
    onSubmit: (values) => {
      const date = String(values.get('received-income-date') || '');
      const description = String(values.get('received-income-description') || '');
      const raw = String(values.get('received-income-amount') || '').trim();
      if (!raw) throw new Error('Informe o valor recebido.');
      const amountCents = parseAmountToCents(raw);
      if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 2.500,00.');
      app.commit(addReceivedIncome(app.state, { date, description, amountCents }, app.ctx), 'Receita recebida adicionada.');
      return 'keep';
    },
  });
}

export function openConfirmMonthDialog(app) {
  const ui = app.ui;
  const month = ui.month;
  const m = computeMonth(app.state, month);
  const hasPending = m.goalRows.some((row) => row.pendingContributionCents > 0
    || row.pendingWithdrawalCents > 0
    || row.pendingOverflowContributionCents > 0);
  if (!hasPending) {
    app.openDialog({
      title: `Confirmar movimentos de ${monthWithCapital(month)}`,
      cancelLabel: 'Fechar',
      submitLabel: null,
      body: '<p>Nenhum movimento de reserva pendente neste mês. O que já foi confirmado aparece no realizado.</p>',
    });
    return;
  }
  const hasAssets = app.state.assets.length > 0;
  const assetOptions = hasAssets
    ? options(app.state.assets.map((asset) => ({ value: asset.id, label: `${asset.name} · ${formatBRL(asset.balanceCents)}` })), app.state.assets[0].id)
    : '';
  const fields = [];
  for (const row of m.goalRows) {
    if (row.pendingContributionCents > 0) {
      const label = row.mode === 'leftover' ? `${row.name} · sobra do mês` : `${row.name} · aporte`;
      fields.push(fieldText(`confirm-contrib-${row.id}`, label, {
        value: moneyValue(row.pendingContributionCents),
        attrs: 'inputmode="decimal"',
        hint: row.mode === 'leftover' ? 'Sobra real do mês, limitada ao teto.' : 'Pode alterar o valor antes de confirmar.',
      }));
    }
    if (row.pendingOverflowContributionCents > 0) {
      fields.push(fieldText(`confirm-overflow-${row.id}`, `${row.name} · transbordo da Emergência`, {
        value: moneyValue(row.pendingOverflowContributionCents),
        attrs: 'inputmode="decimal"',
        hint: 'Excedente da Emergência após atingir o teto.',
      }));
    }
    if (row.pendingWithdrawalCents > 0) {
      fields.push(fieldText(`confirm-withdraw-${row.id}`, `${row.name} · resgate devido`, {
        value: moneyValue(row.pendingWithdrawalCents),
        attrs: 'inputmode="decimal"',
        hint: row.uncoveredCents > 0 ? `Saldo insuficiente: ${formatBRL(row.uncoveredCents)} fica como gasto do salário.` : 'Sai do saldo do objetivo.',
      }));
    }
  }
  const alert = m.faltaCents > 0
    ? `<p class="alert alert-error" role="alert">A receita recebida não cobre o plano deste mês: falta ${esc(formatBRL(m.faltaCents))}. A Emergência não recebe sobra enquanto houver falta.</p>`
    : '';
  const nettedNote = m.nettedCents > 0
    ? `<p class="field-hint" data-testid="confirm-netted">Compensação virtual já aplicada neste mês: ${esc(formatBRL(m.nettedCents))}. Ela não entra nos valores abaixo.</p>`
    : '';
  const assetField = hasAssets
    ? fieldSelect('confirm-asset', 'Investimento de destino dos aportes', assetOptions, { required: true, hint: 'Os aportes entram como transferência, não como despesa.' })
    : '<p class="field-hint span-2">Nenhum investimento cadastrado. Você pode confirmar apenas resgates; para aportes, cadastre um investimento em Reservas.</p>';
  app.openDialog({
    title: `Confirmar movimentos de ${monthWithCapital(month)}`,
    description: 'Revise e altere os valores dos aportes e resgates do mês. Aportes são transferências para as reservas e não entram como despesa.',
    submitLabel: 'Confirmar movimentos',
    body: `<div class="form-grid">
        ${assetField}
        ${fields.join('')}
      </div>
      ${alert}
      ${nettedNote}`,
    onSubmit: (values) => {
      const assetId = String(values.get('confirm-asset') || '');
      const parseOptional = (key) => {
        const raw = String(values.get(key) ?? '').trim();
        if (raw === '') return 0;
        const parsed = parseAmountToCents(raw);
        if (parsed === null) throw new Error('Valor inválido. Use, por exemplo, 300,00.');
        if (parsed < 0) throw new Error('O valor não pode ser negativo.');
        return parsed;
      };
      const contributions = [];
      const withdrawals = [];
      for (const goal of app.state.goals) {
        const contrib = parseOptional(`confirm-contrib-${goal.id}`);
        if (contrib > 0) {
          if (!assetId) throw new Error('Cadastre um investimento em Reservas antes de confirmar aportes.');
          contributions.push({
            goalId: goal.id,
            assetId,
            amountCents: contrib,
            allocationKind: goal.mode === 'leftover' ? 'emergency' : 'plan',
          });
        }
        const overflow = parseOptional(`confirm-overflow-${goal.id}`);
        if (overflow > 0) {
          if (!assetId) throw new Error('Cadastre um investimento em Reservas antes de confirmar aportes.');
          contributions.push({
            goalId: goal.id,
            assetId,
            amountCents: overflow,
            allocationKind: 'overflow',
          });
        }
        const withdraw = parseOptional(`confirm-withdraw-${goal.id}`);
        if (withdraw > 0) withdrawals.push({ goalId: goal.id, amountCents: withdraw });
      }
      if (contributions.length === 0 && withdrawals.length === 0) {
        throw new Error('Informe pelo menos um aporte ou resgate para confirmar.');
      }
      const next = confirmMonthMovements(app.state, { month, contributions, withdrawals }, app.ctx);
      app.commit(next, 'Movimentos do mês confirmados.');
    },
  });
}

function pickStrategyAssetId(state, moves) {
  if (moves.length > 0) {
    const biggest = [...moves].sort((a, b) => b.amountCents - a.amountCents)[0];
    if (biggest && biggest.assetId) return biggest.assetId;
  }
  const byBalance = [...state.assets].sort((a, b) => b.balanceCents - a.balanceCents)[0];
  return byBalance ? byBalance.id : '';
}

export function openMonthStrategyDialog(app) {
  const month = app.ui.month;
  const m = computeMonth(app.state, month);
  const strategy = planMonthStrategy(app.state, month);
  const { moves, residualContributions, residualWithdrawals, totals, hasPending } = strategy;
  const overAlert = m.nettedOverCents > 0
    ? `<p class="alert alert-error" role="alert" data-testid="strategy-over">Há ${esc(formatBRL(m.nettedOverCents))} de compensação acima do que este mês justifica. A compensação não é revertida automaticamente: revise os lançamentos do mês antes de aplicar de novo.</p>`
    : '';
  const faltaAlert = m.faltaCents > 0
    ? `<p class="alert alert-error" role="alert" data-testid="strategy-shortfall">A receita recebida não cobre o plano deste mês: falta ${esc(formatBRL(m.faltaCents))}. A Emergência não recebe sobra enquanto houver falta.</p>`
    : '';
  const alerts = `${overAlert}${faltaAlert}`;
  if (!hasPending) {
    app.openDialog({
      title: `Melhor estratégia de ${monthWithCapital(month)}`,
      cancelLabel: 'Fechar',
      submitLabel: null,
      body: `${alerts}<p>Nenhum movimento de reserva pendente neste mês. O que já foi confirmado aparece no realizado.</p>`,
    });
    return;
  }
  const hasResidualContributions = residualContributions.length > 0;
  const hasResiduals = hasResidualContributions || residualWithdrawals.length > 0;
  const hasAssets = app.state.assets.length > 0;
  const assetOptions = hasAssets
    ? options(app.state.assets.map((asset) => ({ value: asset.id, label: `${asset.name} · ${formatBRL(asset.balanceCents)}` })), pickStrategyAssetId(app.state, moves))
    : '';
  const kindLabel = (kind) => {
    if (kind === 'emergency') return 'Emergência · sobra do mês';
    if (kind === 'overflow') return 'Transbordo · excedente da Emergência';
    return 'Aporte planejado';
  };
  const movesHtml = moves.length
    ? `<div class="strategy-block">
        <h3>Compensação virtual</h3>
        <p class="field-hint">Move só a alocação entre reservas dentro do mesmo investimento. O saldo do investimento não muda e não há resgate nem aporte real nessa parte.</p>
        <ul class="manage-list" data-testid="strategy-moves">
          ${moves.map((move) => `<li class="manage-row">
            <div>
              <strong>${esc(move.fromGoalName)} → ${esc(move.toGoalName)}</strong>
              <p class="help">${esc(move.assetName)} · realocação virtual</p>
            </div>
            <strong>${esc(formatBRL(move.amountCents))}</strong>
          </li>`).join('')}
        </ul>
      </div>`
    : '<p class="field-hint" data-testid="strategy-no-moves">Não há resgates e aportes dos dois lados para compensar neste mês. Os movimentos abaixo continuam como aportes ou resgates reais.</p>';
  const residualRows = [
    ...residualContributions.map((item) => `<li class="manage-row" data-testid="strategy-residual-contribution">
      <div><strong>${esc(item.goalName)}</strong><p class="help">${esc(kindLabel(item.allocationKind))} · real</p></div>
      <strong>${esc(formatBRL(item.amountCents))}</strong>
    </li>`),
    ...residualWithdrawals.map((item) => `<li class="manage-row" data-testid="strategy-residual-withdrawal">
      <div><strong>${esc(item.goalName)}</strong><p class="help">Resgate real</p></div>
      <strong>${esc(formatBRL(item.amountCents))}</strong>
    </li>`),
  ];
  const assetField = !hasResidualContributions
    ? ''
    : hasAssets
      ? fieldSelect('strategy-asset', 'Investimento de destino dos aportes restantes', assetOptions, {
        required: true,
        dataField: 'strategy-asset',
        hint: 'Só os aportes reais restantes entram neste investimento; a compensação fica onde o dinheiro já está.',
      })
      : '<p class="field-hint" data-testid="strategy-no-assets">Nenhum investimento cadastrado. Cadastre um investimento em Reservas para confirmar os aportes restantes.</p>';
  const residualHtml = residualRows.length
    ? `<div class="strategy-block">
        <h3>Movimentações reais restantes</h3>
        <ul class="manage-list" data-testid="strategy-residuals">${residualRows.join('')}</ul>
        ${assetField}
      </div>`
    : '';
  const uncoveredRows = m.goalRows.filter((row) => row.uncoveredCents > 0);
  const uncoveredHtml = uncoveredRows.length
    ? `<div class="strategy-block" data-testid="strategy-uncovered">
        <h3>Fora das reservas</h3>
        <p class="field-hint">O saldo da reserva não cobre todo o excesso do mês. O restante é gasto do salário e não entra nesta estratégia.</p>
        <ul class="manage-list">
          ${uncoveredRows.map((row) => `<li class="manage-row">
            <div><strong>${esc(row.name)}</strong><p class="help">Descoberto</p></div>
            <strong>${esc(formatBRL(row.uncoveredCents))}</strong>
          </li>`).join('')}
        </ul>
      </div>`
    : '';
  const blockedHtml = m.blockedOverflowCents > 0
    ? `<p class="field-hint" data-testid="strategy-blocked">O objetivo de destino do transbordo não tem espaço: ${esc(formatBRL(m.blockedOverflowCents))} ficam no caixa do mês.</p>`
    : '';
  const onlyNettingField = moves.length > 0 && hasResiduals
    ? fieldCheckbox('strategy-only-netting', 'Aplicar só a compensação virtual', {
      hint: 'Move as alocações entre reservas e deixa os aportes e resgates reais pendentes para confirmar depois.',
    })
    : '';
  const noteField = fieldText('strategy-note', 'Nota (opcional)', {
    attrs: 'maxlength="160"',
    hint: 'Fica registrada no histórico das movimentações deste mês.',
  });
  const summary = moves.length
    ? `Há ${formatBRL(totals.pendingWithdrawalsCents)} de resgates e ${formatBRL(totals.pendingContributionsCents)} de aportes previstos. É possível compensar ${formatBRL(totals.nettedCents)} sem movimentar dinheiro.`
    : totals.pendingWithdrawalsCents > 0 && totals.pendingContributionsCents > 0
      ? `Há ${formatBRL(totals.pendingContributionsCents)} de aportes e ${formatBRL(totals.pendingWithdrawalsCents)} de resgates previstos, mas não há como compensar entre eles neste mês.`
      : totals.pendingContributionsCents > 0
        ? `Há ${formatBRL(totals.pendingContributionsCents)} de aportes previstos neste mês.`
        : `Há ${formatBRL(totals.pendingWithdrawalsCents)} de resgates previstos neste mês.`;
  const body = `${alerts}<div class="strategy-summary" data-testid="strategy-summary">
      <p>${esc(summary)}</p>
      ${moves.length ? `<p class="field-hint">Aporte real restante: <strong>${esc(formatBRL(totals.residualContributionsCents))}</strong> · Resgate real restante: <strong>${esc(formatBRL(totals.residualWithdrawalsCents))}</strong></p>` : ''}
    </div>
    ${movesHtml}
    ${residualHtml}
    ${uncoveredHtml}
    ${blockedHtml}
    <div class="form-grid">${onlyNettingField}${noteField}</div>
    <p class="field-hint strategy-note">Compensação não é resgate nem aporte: não movimenta dinheiro e não entra nos totais reais do mês. O app não calcula IOF nem impostos.</p>`;
  app.openDialog({
    title: `Melhor estratégia de ${monthWithCapital(month)}`,
    description: 'Calculada com o estado atual das reservas, posições e pendências do mês. Para ajustar valores antes de confirmar, use “Confirmar movimentos do mês”.',
    submitLabel: moves.length ? 'Aplicar estratégia' : 'Confirmar movimentos',
    cancelLabel: 'Cancelar',
    body,
    onMount: (dialog) => {
      const form = dialog.querySelector('#dialog-form');
      if (!form) return;
      const only = form.querySelector('#strategy-only-netting');
      const assetWrapper = form.querySelector('[data-field="strategy-asset"]');
      if (!(only instanceof HTMLInputElement) || !(assetWrapper instanceof HTMLElement)) return;
      const sync = () => { assetWrapper.hidden = only.checked; };
      only.addEventListener('change', sync);
      sync();
    },
    onSubmit: (values) => {
      const assetId = String(values.get('strategy-asset') || '');
      const onlyNetting = values.get('strategy-only-netting') === 'on';
      const note = String(values.get('strategy-note') || '');
      const next = applyMonthStrategy(app.state, { month, assetId: assetId || undefined, onlyNetting, note }, app.ctx);
      const message = onlyNetting
        ? `Compensação aplicada: ${formatBRL(totals.nettedCents)} sem movimentar dinheiro.`
        : moves.length
          ? `Estratégia aplicada: ${formatBRL(totals.nettedCents)} compensados sem movimentar dinheiro.`
          : 'Movimentos do mês confirmados.';
      app.commit(next, message);
    },
  });
}

// ------------------------------------------------------------------ lançamentos

export function openEntryDialog(app, preset = {}) {
  const st = app.state;
  const ui = app.ui;
  const existing = preset.entryId ? st.entries.find((e) => e.id === preset.entryId) : null;
  if (preset.entryId && !existing) {
    app.toast('Lançamento não encontrado.', 'error');
    return;
  }
  const defaultMethod = existing ? existing.method : (preset.method || (st.cards.length > 0 ? 'card' : 'pix'));
  const defaultCardId = existing ? (existing.cardId || '') : (preset.cardId ?? (st.cards[0]?.id || ''));
  const defaultInvoiceMonth = existing && existing.method === 'card'
    ? existing.competenceMonth
    : (preset.invoiceMonth ?? ui.month);
  const defaultDate = existing ? existing.date : (preset.date || defaultDateForMonth(app, ui.month));
  const defaultCategory = existing ? existing.categoryId : (preset.categoryId || st.categories[0]?.id || '');
  const defaultPurchaseId = existing ? (existing.purchaseId || '') : (preset.purchaseId || '');
  const defaultRecurringId = existing ? (existing.recurringId || '') : (preset.recurringId || '');
  const defaultDebtorId = existing ? (existing.debtorId || '') : (preset.debtorId || '');
  const defaultReserve = existing?.reserveUses?.[0] || null;
  const defaultReserveGoalId = defaultReserve ? defaultReserve.goalId : (preset.reserveGoalId || '');
  const defaultReserveAmountCents = defaultReserve ? defaultReserve.amountCents : (preset.reserveAmountCents || 0);

  const purchaseItems = st.purchases.filter((purchase) => {
    if (purchase.id === defaultPurchaseId) return true;
    const linked = st.entries.filter((e) => e.purchaseId === purchase.id).length;
    return linked < purchase.installmentCount;
  });
  const purchaseOptions = placeholderOption('Nenhuma')
    + options(purchaseItems.map((purchase) => {
      const card = st.cards.find((c) => c.id === purchase.cardId);
      const linked = st.entries.filter((e) => e.purchaseId === purchase.id).length;
      return {
        value: purchase.id,
        label: `${purchase.description} · ${card ? card.name : 'cartão removido'} (${linked}/${purchase.installmentCount} lançadas)`,
      };
    }), defaultPurchaseId);
  const recurringOptions = placeholderOption('Nenhuma')
    + options(st.recurring.map((r) => ({
      value: r.id,
      label: `${r.description} · ${formatBRL(r.amountCents)}${r.active ? '' : ' (pausada)'}`,
    })), defaultRecurringId);
  const methodOptions = options(PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABELS[m] })), defaultMethod);
  const cardOptions = placeholderOption('Escolha o cartão')
    + options(st.cards.map((c) => ({ value: c.id, label: c.name })), defaultCardId);
  const debtorOptions = placeholderOption('Escolha o devedor')
    + options(st.debtors.map((d) => ({ value: d.id, label: d.name })), defaultDebtorId);
  const reserveGoalOptions = placeholderOption('Não usar reserva')
    + options(goalSummaries(st).map((g) => ({
      value: g.id,
      label: `${g.name} · ${formatBRL(g.balanceCents)} disponível`,
    })), defaultReserveGoalId);

  const reserveBox = st.goals.length > 0
    ? `<div class="reserve-box" data-field="reserve">
        <p class="reserve-title">Usar reserva (opcional)</p>
        <p class="field-hint">O valor usado sai do saldo do objetivo e não consome o orçamento. O que faltar continua como gasto do salário.</p>
        <div class="form-grid">
          ${fieldSelect('entry-reserve-goal', 'Objetivo da reserva', reserveGoalOptions)}
          ${fieldText('entry-reserve-amount', 'Valor usado da reserva', { value: defaultReserveAmountCents ? moneyValue(defaultReserveAmountCents) : '', placeholder: '0,00', attrs: 'inputmode="decimal"' })}
        </div>
      </div>`
    : '';

  app.openDialog({
    title: existing ? 'Editar lançamento' : (preset.dialogTitle || 'Novo lançamento'),
    submitLabel: existing ? 'Salvar alterações' : (preset.submitLabel || 'Adicionar lançamento'),
    body: `<div class="form-grid">
        ${fieldText('entry-description', 'Descrição', { value: existing ? existing.description : (preset.description || ''), required: true, autofocus: true, placeholder: 'Ex.: Mercado do mês' })}
        ${fieldText('entry-amount', 'Valor', { value: (existing ? existing.amountCents : preset.amountCents) !== undefined ? moneyValue(existing ? existing.amountCents : preset.amountCents) : '', required: true, attrs: 'inputmode="decimal"', hint: 'Use sinal negativo para estorno ou crédito.' })}
        ${fieldText('entry-date', 'Data', { value: defaultDate, type: 'date', required: true })}
        ${fieldSelect('entry-method', 'Forma de pagamento', methodOptions, { required: true })}
        ${fieldSelect('entry-card', 'Cartão', cardOptions, { dataField: 'card', required: true, hint: st.cards.length === 0 ? 'Cadastre um cartão em Ajustes.' : '' })}
        ${fieldText('entry-invoice-month', 'Mês de vencimento da fatura', { value: defaultInvoiceMonth, type: 'month', required: true, dataField: 'invoice', hint: 'Competência do cartão: o gasto entra no mês da fatura.' })}
        ${fieldSelect('entry-category', 'Categoria', categoryOptions(st.categories, defaultCategory), { required: true })}
        ${fieldSelect('entry-purchase', 'Vincular a compra parcelada', purchaseOptions, { dataField: 'purchase', hint: 'O número da parcela é calculado pelo mês da fatura.' })}
        ${fieldSelect('entry-recurring', 'Vincular a recorrência', recurringOptions)}
        ${fieldCheckbox('entry-reimbursable', 'Reembolsável (fora do orçamento)', { checked: existing ? existing.reimbursable : false, hint: 'Gera um valor a receber para o devedor; não entra no orçamento doméstico.', wrapperClass: 'span-2' })}
        ${fieldSelect('entry-debtor', 'Devedor', debtorOptions, { dataField: 'debtor', required: true, wrapperClass: 'span-2', hint: st.debtors.length === 0 ? 'Cadastre um devedor em Ajustes.' : '' })}
      </div>
      ${reserveBox}`,
    onMount: (dialog) => {
      const form = dialog.querySelector('#dialog-form');
      if (!form) return;
      const field = (name) => form.querySelector(`[data-field="${name}"]`);
      const sync = () => {
        const isCard = form.querySelector('#entry-method')?.value === 'card';
        if (field('card')) field('card').hidden = !isCard;
        if (field('invoice')) field('invoice').hidden = !isCard;
        if (field('purchase')) field('purchase').hidden = !isCard;
        const reimbursable = form.querySelector('#entry-reimbursable')?.checked === true;
        if (field('debtor')) field('debtor').hidden = !reimbursable;
        if (field('reserve')) field('reserve').hidden = reimbursable;
      };
      form.addEventListener('change', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        if (target.id === 'entry-method' || target.id === 'entry-reimbursable') sync();
        if (target.id === 'entry-purchase' && target instanceof HTMLSelectElement && target.value) {
          const purchase = app.state.purchases.find((p) => p.id === target.value);
          if (purchase) {
            const cardSelect = form.querySelector('#entry-card');
            if (cardSelect instanceof HTMLSelectElement && app.state.cards.some((c) => c.id === purchase.cardId)) cardSelect.value = purchase.cardId;
            const categorySelect = form.querySelector('#entry-category');
            if (categorySelect instanceof HTMLSelectElement && app.state.categories.some((c) => c.id === purchase.categoryId)) categorySelect.value = purchase.categoryId;
            const invoiceInput = form.querySelector('#entry-invoice-month');
            if (invoiceInput instanceof HTMLInputElement && !invoiceInput.value) {
              const linked = new Set(app.state.entries.filter((e) => e.purchaseId === purchase.id).map((e) => e.installmentNumber));
              for (let n = 1; n <= purchase.installmentCount; n++) {
                if (!linked.has(n)) {
                  invoiceInput.value = addMonths(purchase.firstInvoiceMonth, n - 1);
                  break;
                }
              }
            }
          }
        }
      });
      sync();
    },
    onSubmit: (values) => {
      const method = String(values.get('entry-method') || '');
      const amountRaw = String(values.get('entry-amount') ?? '').trim();
      if (!amountRaw) throw new Error('Informe o valor do lançamento.');
      const amountCents = parseAmountToCents(amountRaw);
      if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 120,50 ou -45,00.');
      if (amountCents === 0) throw new Error('O valor do lançamento não pode ser zero.');
      const description = String(values.get('entry-description') || '');
      const date = String(values.get('entry-date') || '');
      const categoryId = String(values.get('entry-category') || '');
      const cardId = method === 'card' ? String(values.get('entry-card') || '') : null;
      const invoiceMonth = method === 'card' ? String(values.get('entry-invoice-month') || '') : null;

      let purchaseId = null;
      let installmentNumber = null;
      const purchaseIdRaw = method === 'card' ? String(values.get('entry-purchase') || '') : '';
      if (purchaseIdRaw) {
        const purchase = app.state.purchases.find((p) => p.id === purchaseIdRaw);
        if (!purchase) throw new Error('Compra parcelada não encontrada.');
        if (!isValidMonth(invoiceMonth)) throw new Error('Informe o mês de vencimento da fatura.');
        const n = monthDiff(purchase.firstInvoiceMonth, invoiceMonth) + 1;
        if (n < 1 || n > purchase.installmentCount) {
          throw new Error(`A fatura de ${monthLabel(invoiceMonth)} não corresponde a uma parcela de "${purchase.description}" (${purchase.installmentCount} parcelas a partir de ${monthLabel(purchase.firstInvoiceMonth)}).`);
        }
        purchaseId = purchase.id;
        installmentNumber = n;
      }
      const recurringId = String(values.get('entry-recurring') || '') || null;
      const reimbursable = values.get('entry-reimbursable') !== null;
      const debtorId = reimbursable ? (String(values.get('entry-debtor') || '') || null) : null;

      const goalId = String(values.get('entry-reserve-goal') || '');
      const reserveRaw = String(values.get('entry-reserve-amount') ?? '').trim();
      let reserveUses = [];
      if (!reimbursable) {
        if (goalId && amountCents <= 0) throw new Error('Somente despesas positivas podem usar reserva.');
        if (goalId) {
          if (!reserveRaw) throw new Error('Informe o valor usado da reserva ou deixe o objetivo em “Não usar reserva”.');
          const reserveAmount = parseAmountToCents(reserveRaw);
          if (reserveAmount === null || reserveAmount <= 0) throw new Error('Valor da reserva inválido. Use, por exemplo, 150,00.');
          reserveUses = [{ goalId, amountCents: reserveAmount }];
        } else if (reserveRaw) {
          throw new Error('Escolha o objetivo da reserva ou deixe o valor em branco.');
        }
      }

      const payload = {
        date, description, amountCents, method, cardId, invoiceMonth, categoryId,
        purchaseId, installmentNumber, recurringId, reimbursable, debtorId, reserveUses,
      };
      const next = existing
        ? updateEntry(app.state, { id: existing.id, ...payload }, app.ctx)
        : addEntry(app.state, payload, app.ctx);
      app.commit(next, existing ? 'Lançamento atualizado.' : 'Lançamento adicionado.');
    },
  });
}

export function openSettleDialog(app, receivableId) {
  const rec = receivableSummaries(app.state).find((r) => r.id === receivableId);
  if (!rec || rec.settled) {
    app.toast('Recebível não encontrado ou já recebido.', 'error');
    return;
  }
  app.openDialog({
    title: 'Marcar como recebido',
    submitLabel: 'Registrar recebimento',
    body: `<p class="confirm-text">Confirmar o recebimento de <strong>${esc(formatBRL(rec.amountCents))}</strong> de <strong>${esc(rec.debtorName)}</strong> referente a “${esc(rec.description)}”.</p>
      <p class="field-hint">O recebimento não é receita: apenas baixa o valor a receber.</p>
      <div class="form-grid">
        ${fieldText('settle-date', 'Data do recebimento', { value: localToday(app), type: 'date', required: true, autofocus: true })}
      </div>`,
    onSubmit: (values) => {
      const date = String(values.get('settle-date') || '');
      const next = settleReceivable(app.state, { id: receivableId, date }, app.ctx);
      app.commit(next, 'Recebimento registrado. Não entra como receita.');
    },
  });
}

// ------------------------------------------------------------------ compromissos

export function openPurchaseDialog(app) {
  const st = app.state;
  const cardOptions = placeholderOption(st.cards.length ? 'Escolha o cartão' : 'Nenhum cartão cadastrado')
    + options(st.cards.map((c) => ({ value: c.id, label: c.name })), st.cards[0]?.id || '');
  app.openDialog({
    title: 'Nova compra parcelada',
    description: 'A compra vira um cronograma: cada parcela entra automaticamente como gasto realizado no mês da sua fatura. Para mudar ou cancelar uma parcela, exclua a ocorrência no mês. O valor é dividido em centavos inteiros; a diferença de arredondamento fica nas primeiras parcelas.',
    submitLabel: 'Criar compra',
    body: `<div class="form-grid">
        ${fieldText('purchase-description', 'Descrição', { required: true, autofocus: true, placeholder: 'Ex.: Notebook' })}
        ${fieldText('purchase-total', 'Valor total', { required: true, attrs: 'inputmode="decimal"', placeholder: '0,00' })}
        ${fieldText('purchase-count', 'Número de parcelas', { value: '2', required: true, type: 'number', attrs: 'min="2" max="60" step="1" inputmode="numeric"' })}
        ${fieldText('purchase-first-month', 'Mês da primeira fatura', { value: app.ui.month, type: 'month', required: true, hint: 'Mês de vencimento da primeira parcela.' })}
        ${fieldSelect('purchase-card', 'Cartão', cardOptions, { required: true })}
        ${fieldSelect('purchase-category', 'Categoria', categoryOptions(st.categories, st.categories[0]?.id || ''), { required: true })}
      </div>`,
    onSubmit: (values) => {
      const description = String(values.get('purchase-description') || '');
      const totalRaw = String(values.get('purchase-total') || '').trim();
      if (!totalRaw) throw new Error('Informe o valor total da compra.');
      const totalCents = parseAmountToCents(totalRaw);
      if (totalCents === null) throw new Error('Valor total inválido. Use, por exemplo, 1.200,00.');
      const countRaw = String(values.get('purchase-count') || '').trim();
      if (!/^\d+$/.test(countRaw)) throw new Error('Informe o número de parcelas (entre 2 e 60).');
      const installmentCount = Number(countRaw);
      if (installmentCount < 2 || installmentCount > 60) throw new Error('A compra parcelada precisa ter entre 2 e 60 parcelas.');
      const firstInvoiceMonth = String(values.get('purchase-first-month') || '');
      const cardId = String(values.get('purchase-card') || '');
      const categoryId = String(values.get('purchase-category') || '');
      const next = addPurchase(app.state, {
        description, totalCents, installmentCount, firstInvoiceMonth, cardId, categoryId,
      }, app.ctx);
      app.commit(next, 'Compra parcelada criada. As parcelas entram automaticamente como gasto realizado.');
    },
  });
}

export function openRecurringDialog(app, id = null) {
  const existing = id ? app.state.recurring.find((r) => r.id === id) : null;
  if (id && !existing) {
    app.toast('Recorrência não encontrada.', 'error');
    return;
  }
  const st = app.state;
  const defaultMethod = existing?.method || 'pix';
  const defaultCardId = existing?.cardId || st.cards[0]?.id || '';
  const methodOptions = options(PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABELS[m] })), defaultMethod);
  const cardOptions = placeholderOption('Escolha o cartão')
    + options(st.cards.map((c) => ({ value: c.id, label: c.name })), defaultCardId);
  app.openDialog({
    title: existing ? 'Editar recorrência' : 'Nova recorrência',
    description: 'A recorrência entra automaticamente como gasto realizado e ocupa o orçamento da categoria em cada mês enquanto estiver ativa. Para mudar ou cancelar um mês, exclua a ocorrência no mês.',
    submitLabel: existing ? 'Salvar recorrência' : 'Criar recorrência',
    body: `<div class="form-grid">
        ${fieldText('recurring-description', 'Descrição', { value: existing?.description || '', required: true, autofocus: true, placeholder: 'Ex.: Aluguel' })}
        ${fieldText('recurring-amount', 'Valor mensal', { value: existing ? moneyValue(existing.amountCents) : '', required: true, attrs: 'inputmode="decimal"', placeholder: '0,00' })}
        ${fieldSelect('recurring-category', 'Categoria', categoryOptions(st.categories, existing?.categoryId || st.categories[0]?.id || ''), { required: true })}
        ${fieldSelect('recurring-method', 'Forma de pagamento', methodOptions, { required: true })}
        ${fieldSelect('recurring-card', 'Cartão', cardOptions, { dataField: 'card', required: true, hint: st.cards.length === 0 ? 'Cadastre um cartão em Ajustes.' : '' })}
        ${fieldText('recurring-day', 'Dia do mês', { value: String(existing?.day ?? 5), required: true, type: 'number', attrs: 'min="1" max="31" step="1" inputmode="numeric"', hint: 'Em meses mais curtos, o dia é ajustado para o último dia.' })}
        ${fieldText('recurring-start', 'Mês de início', { value: existing?.startMonth || app.ui.month, type: 'month', required: true })}
        ${fieldText('recurring-end', 'Mês de término (opcional)', { value: existing?.endMonth || '', type: 'month', hint: 'Deixe vazio para continuar sem fim.' })}
        ${fieldCheckbox('recurring-active', 'Ativa', { checked: existing ? existing.active : true, hint: 'Pausada, deixa de gerar ocorrências automáticas sem apagar o histórico.', wrapperClass: 'span-2' })}
      </div>`,
    onMount: (dialog) => {
      const form = dialog.querySelector('#dialog-form');
      if (!form) return;
      const cardField = form.querySelector('[data-field="card"]');
      const sync = () => {
        if (cardField) cardField.hidden = form.querySelector('#recurring-method')?.value !== 'card';
      };
      form.addEventListener('change', (event) => {
        if (event.target instanceof HTMLElement && event.target.id === 'recurring-method') sync();
      });
      sync();
    },
    onSubmit: (values) => {
      const description = String(values.get('recurring-description') || '');
      const amountRaw = String(values.get('recurring-amount') || '').trim();
      if (!amountRaw) throw new Error('Informe o valor mensal da recorrência.');
      const amountCents = parseAmountToCents(amountRaw);
      if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 180,00.');
      const categoryId = String(values.get('recurring-category') || '');
      const method = String(values.get('recurring-method') || '');
      const cardId = method === 'card' ? String(values.get('recurring-card') || '') || null : null;
      const dayRaw = String(values.get('recurring-day') || '').trim();
      if (!/^\d+$/.test(dayRaw)) throw new Error('Informe o dia do mês (entre 1 e 31).');
      const day = Number(dayRaw);
      const startMonth = String(values.get('recurring-start') || '');
      const endMonth = String(values.get('recurring-end') || '') || null;
      const active = values.get('recurring-active') !== null;
      const params = { description, amountCents, categoryId, method, cardId, day, startMonth, endMonth, active };
      const next = existing
        ? updateRecurring(app.state, { id: existing.id, ...params }, app.ctx)
        : addRecurring(app.state, params, app.ctx);
      app.commit(next, existing ? 'Recorrência atualizada.' : 'Recorrência criada.');
    },
  });
}

// ------------------------------------------------------------ reservas e investimentos

export function openGoalDialog(app, id = null) {
  const existing = id ? app.state.goals.find((g) => g.id === id) : null;
  if (id && !existing) {
    app.toast('Objetivo não encontrado.', 'error');
    return;
  }
  const modeOptions = options([
    { value: 'manual', label: 'Aportes manuais (legado)' },
    { value: 'fixed', label: 'Aporte fixo mensal' },
    { value: 'categories', label: 'Orçamento de categorias vinculadas' },
    { value: 'leftover', label: 'Recebe a sobra do mês' },
  ], existing?.mode || 'manual');
  const overflowOptions = placeholderOption('Nenhum transbordo')
    + options(app.state.goals.filter((goal) => goal.id !== existing?.id).map((goal) => ({ value: goal.id, label: goal.name })), existing?.overflowGoalId || '');
  app.openDialog({
    title: existing ? 'Editar objetivo' : 'Novo objetivo',
    description: 'Objetivo não é categoria nem orçamento. O teto limita o saldo; a meta é só progresso e não interrompe aportes.',
    submitLabel: existing ? 'Salvar objetivo' : 'Criar objetivo',
    body: `<div class="form-grid">
        ${fieldText('goal-name', 'Nome do objetivo', { value: existing?.name || '', required: true, autofocus: true, placeholder: 'Ex.: Reserva de emergência' })}
        ${fieldSelect('goal-mode', 'Forma de acúmulo', modeOptions, { required: true, hint: 'Define como o objetivo recebe e usa orçamentos.' })}
        ${fieldText('goal-target', 'Meta de progresso (opcional)', { value: existing && existing.targetCents ? moneyValue(existing.targetCents) : '', attrs: 'inputmode="decimal"', placeholder: '0,00', hint: 'Não limita aportes nem resgates; serve para acompanhar o progresso.' })}
        ${fieldText('goal-cap', 'Teto máximo (opcional)', { value: existing && existing.capCents ? moneyValue(existing.capCents) : '', attrs: 'inputmode="decimal"', placeholder: '0,00', hint: 'Limita o saldo do objetivo. Deixe vazio para não ter teto.' })}
        ${fieldSelect('goal-overflow', 'Quando atingir o teto, excedente vai para', overflowOptions, { hint: 'Usado pelo objetivo que recebe a sobra do mês.' })}
        ${fieldTextarea('goal-note', 'Observação (opcional)', { value: existing?.note || '', rows: 2, wrapperClass: 'span-2', placeholder: 'Para que serve este objetivo' })}
      </div>`,
    onSubmit: (values) => {
      const name = String(values.get('goal-name') || '');
      const mode = String(values.get('goal-mode') || 'manual');
      const parseOptional = (rawValue, label) => {
        const raw = String(rawValue || '').trim();
        if (raw === '') return 0;
        const parsed = parseAmountToCents(raw);
        if (parsed === null) throw new Error(`${label} inválida. Use, por exemplo, 10.000,00.`);
        if (parsed < 0) throw new Error(`${label} não pode ser negativa.`);
        return parsed;
      };
      const targetCents = parseOptional(values.get('goal-target'), 'Meta');
      const capRaw = String(values.get('goal-cap') || '').trim();
      // Legado: objetivo manual sem teto explícito usa a meta como teto, como antes.
      const capCents = capRaw === ''
        ? (mode === 'manual' ? targetCents : 0)
        : parseOptional(capRaw, 'Teto');
      const overflowGoalId = String(values.get('goal-overflow') || '') || null;
      const note = String(values.get('goal-note') || '');
      const payload = { name, targetCents, capCents, mode, overflowGoalId, note };
      const next = existing
        ? updateGoal(app.state, { id: existing.id, ...payload }, app.ctx)
        : addGoal(app.state, payload, app.ctx);
      app.commit(next, existing ? 'Objetivo atualizado.' : 'Objetivo criado.');
    },
  });
}

export function openAssetDialog(app) {
  app.openDialog({
    title: 'Novo investimento',
    description: 'O saldo é informado manualmente. O saldo inicial fica não alocado até você aportar ou realocar para objetivos.',
    submitLabel: 'Cadastrar investimento',
    body: `<div class="form-grid">
        ${fieldText('asset-name', 'Nome do investimento', { required: true, autofocus: true, placeholder: 'Ex.: CDB Banco Exemplo' })}
        ${fieldSelect('asset-type', 'Tipo', options(ASSET_TYPES.map((t) => ({ value: t, label: t })), 'CDB'), { required: true })}
        ${fieldText('asset-institution', 'Instituição (opcional)', { placeholder: 'Ex.: Banco Exemplo' })}
        ${fieldText('asset-balance', 'Saldo inicial', { value: '0,00', attrs: 'inputmode="decimal"', hint: 'Se o investimento já tem dinheiro, informe o saldo atual; ele fica não alocado.' })}
      </div>`,
    onSubmit: (values) => {
      const name = String(values.get('asset-name') || '');
      const type = String(values.get('asset-type') || 'Outro');
      const institution = String(values.get('asset-institution') || '');
      const raw = String(values.get('asset-balance') || '').trim();
      let balanceCents = 0;
      if (raw !== '') {
        const parsed = parseAmountToCents(raw);
        if (parsed === null) throw new Error('Saldo inválido. Use, por exemplo, 5.000,00.');
        if (parsed < 0) throw new Error('O saldo não pode ser negativo.');
        balanceCents = parsed;
      }
      const next = addAsset(app.state, { name, type, institution, balanceCents }, app.ctx);
      app.commit(next, 'Investimento cadastrado.');
    },
  });
}

export function openContributeDialog(app, preset = {}) {
  const st = app.state;
  if (st.assets.length === 0 || st.goals.length === 0) {
    app.openDialog({
      title: 'Registrar aporte',
      cancelLabel: 'Fechar',
      submitLabel: null,
      body: '<p>Para aportar, cadastre pelo menos um objetivo e um investimento. O aporte soma ao saldo do investimento e à posição do objetivo.</p>',
    });
    return;
  }
  const defaultAssetId = preset.assetId && st.assets.some((a) => a.id === preset.assetId)
    ? preset.assetId
    : st.assets[0].id;
  const defaultDate = preset.date || defaultDateForMonth(app, app.ui.month);
  const summaries = goalSummaries(st);
  const assetOptions = options(st.assets.map((a) => ({ value: a.id, label: `${a.name} · ${formatBRL(a.balanceCents)}` })), defaultAssetId);
  let autofocused = false;
  const goalFields = summaries.map((goal) => {
    const reached = Boolean(goal.capReached);
    const hint = reached
      ? 'Meta atingida — aportes pausados.'
      : goal.targetCents > 0
        ? `Falta ${formatBRL(goal.missingCents)} para a meta de ${formatBRL(goal.targetCents)}.`
        : 'Sem meta definida.';
    const auto = !autofocused && !reached;
    if (auto) autofocused = true;
    return fieldText(`contribute-${goal.id}`, `Para ${goal.name}`, {
      placeholder: '0,00', attrs: 'inputmode="decimal"', hint, disabled: reached, dataField: `goal-${goal.id}`,
    });
  }).join('');
  app.openDialog({
    title: 'Registrar aporte',
    description: 'O valor informado soma ao saldo do investimento e à posição de cada objetivo. Aportes acima do que falta para a meta são recusados.',
    submitLabel: 'Registrar aporte',
    body: `<div class="form-grid">
        ${fieldSelect('contribute-asset', 'Investimento', assetOptions, { required: true })}
        ${fieldText('contribute-date', 'Data do aporte', { value: defaultDate, type: 'date', required: true })}
      </div>
      <div class="form-grid goal-allocation-grid">
        ${goalFields}
      </div>`,
    onSubmit: (values) => {
      const assetId = String(values.get('contribute-asset') || '');
      const date = String(values.get('contribute-date') || '');
      const allocations = [];
      for (const goal of app.state.goals) {
        const raw = String(values.get(`contribute-${goal.id}`) ?? '').trim();
        if (!raw) continue;
        const amountCents = parseAmountToCents(raw);
        if (amountCents === null) throw new Error(`Valor inválido para ${goal.name}. Use, por exemplo, 200,00.`);
        if (amountCents <= 0) throw new Error(`O aporte para ${goal.name} deve ser maior que zero.`);
        allocations.push({ goalId: goal.id, amountCents });
      }
      if (allocations.length === 0) throw new Error('Informe quanto vai para pelo menos um objetivo.');
      const next = contribute(app.state, { assetId, date, allocations }, app.ctx);
      app.commit(next, 'Aporte registrado.');
    },
  });
}

export function openReallocateDialog(app, preset = {}) {
  const st = app.state;
  if (st.assets.length === 0 || st.goals.length === 0) {
    app.openDialog({
      title: 'Realocar posições',
      cancelLabel: 'Fechar',
      submitLabel: null,
      body: '<p>A realocação virtual precisa de pelo menos um investimento e um objetivo. Ela só muda a distribuição entre posições; não move dinheiro real.</p>',
    });
    return;
  }
  const defaultAssetId = preset.assetId && st.assets.some((a) => a.id === preset.assetId)
    ? preset.assetId
    : st.assets[0].id;
  const assetOptions = options(st.assets.map((a) => ({ value: a.id, label: a.name })), defaultAssetId);
  const bucketOptions = (selected) => placeholderOption('Não alocado')
    + options(st.goals.map((g) => ({ value: g.id, label: g.name })), selected);
  app.openDialog({
    title: 'Realocar entre posições',
    description: 'Realocação virtual: só muda a distribuição entre objetivos dentro do mesmo investimento. O saldo real não é alterado.',
    submitLabel: 'Registrar realocação',
    body: `<div class="form-grid">
        ${fieldSelect('reallocate-asset', 'Investimento', assetOptions, { required: true })}
        ${fieldText('reallocate-amount', 'Valor', { attrs: 'inputmode="decimal"', required: true, autofocus: true, placeholder: '0,00' })}
        ${fieldSelect('reallocate-from', 'De (origem)', bucketOptions(preset.fromGoalId || ''), { required: true })}
        ${fieldSelect('reallocate-to', 'Para (destino)', bucketOptions(preset.toGoalId || st.goals.find((g) => g.id !== (preset.fromGoalId || ''))?.id || ''), { required: true })}
        ${fieldText('reallocate-date', 'Data', { value: defaultDateForMonth(app, app.ui.month), type: 'date', required: true })}
        ${fieldText('reallocate-note', 'Observação (opcional)', { placeholder: 'Ex.: ajuste de plano' })}
      </div>`,
    onSubmit: (values) => {
      const assetId = String(values.get('reallocate-asset') || '');
      const amountRaw = String(values.get('reallocate-amount') || '').trim();
      if (!amountRaw) throw new Error('Informe o valor da realocação.');
      const amountCents = parseAmountToCents(amountRaw);
      if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 500,00.');
      const fromGoalId = String(values.get('reallocate-from') || '') || null;
      const toGoalId = String(values.get('reallocate-to') || '') || null;
      const date = String(values.get('reallocate-date') || '');
      const note = String(values.get('reallocate-note') || '');
      const next = reallocate(app.state, { assetId, fromGoalId, toGoalId, amountCents, date, note }, app.ctx);
      app.commit(next, 'Realocação virtual registrada.');
    },
  });
}

export function openUpdateBalanceDialog(app, preset = {}) {
  const st = app.state;
  if (st.assets.length === 0) {
    app.openDialog({
      title: 'Atualizar saldo',
      cancelLabel: 'Fechar',
      submitLabel: null,
      body: '<p>Cadastre um investimento antes de atualizar o saldo.</p>',
    });
    return;
  }
  const defaultAssetId = preset.assetId && st.assets.some((a) => a.id === preset.assetId)
    ? preset.assetId
    : st.assets[0].id;
  const assetOptions = options(st.assets.map((a) => ({ value: a.id, label: a.name })), defaultAssetId);
  const initial = st.assets.find((a) => a.id === defaultAssetId);
  app.openDialog({
    title: 'Atualizar saldo do investimento',
    description: 'Informe o saldo total atual. A diferença (rendimento ou perda) é distribuída proporcionalmente entre as posições e a parte não alocada. Impostos e CDI não são calculados.',
    submitLabel: 'Atualizar saldo',
    body: `<div class="form-grid">
        ${fieldSelect('update-asset', 'Investimento', assetOptions, { required: true })}
        <p class="field-hint balance-current" data-balance-current>Saldo atual: <strong>${esc(formatBRL(initial ? initial.balanceCents : 0))}</strong></p>
        ${fieldText('update-balance', 'Novo saldo total', { attrs: 'inputmode="decimal"', required: true, autofocus: true, placeholder: '0,00' })}
        ${fieldText('update-date', 'Data da atualização', { value: defaultDateForMonth(app, app.ui.month), type: 'date', required: true })}
      </div>`,
    onMount: (dialog) => {
      const form = dialog.querySelector('#dialog-form');
      if (!form) return;
      form.addEventListener('change', (event) => {
        if (event.target instanceof HTMLElement && event.target.id === 'update-asset') {
          const asset = app.state.assets.find((a) => a.id === event.target.value);
          const display = form.querySelector('[data-balance-current] strong');
          if (display) display.textContent = formatBRL(asset ? asset.balanceCents : 0);
        }
      });
    },
    onSubmit: (values) => {
      const assetId = String(values.get('update-asset') || '');
      const raw = String(values.get('update-balance') || '').trim();
      if (!raw) throw new Error('Informe o novo saldo total do investimento.');
      const newBalanceCents = parseAmountToCents(raw);
      if (newBalanceCents === null) throw new Error('Saldo inválido. Use, por exemplo, 9.620,00.');
      const date = String(values.get('update-date') || '');
      const next = updateAssetBalance(app.state, { assetId, newBalanceCents, date }, app.ctx);
      app.commit(next, 'Saldo atualizado e rendimento distribuído proporcionalmente.');
    },
  });
}

export function openWithdrawDialog(app, preset = {}) {
  const st = app.state;
  if (st.assets.length === 0 || st.goals.length === 0) {
    app.openDialog({
      title: 'Resgatar da reserva',
      cancelLabel: 'Fechar',
      submitLabel: null,
      body: '<p>O resgate precisa de pelo menos um investimento com saldo em um objetivo.</p>',
    });
    return;
  }
  let defaultAssetId = preset.assetId && st.assets.some((a) => a.id === preset.assetId)
    ? preset.assetId
    : null;
  if (!defaultAssetId) {
    if (preset.goalId) {
      const withPosition = st.assets.find((a) => st.positions.some((p) => p.assetId === a.id && p.goalId === preset.goalId && p.amountCents > 0));
      defaultAssetId = withPosition?.id || st.assets[0].id;
    } else {
      defaultAssetId = st.assets[0].id;
    }
  }
  const defaultGoalId = preset.goalId && st.goals.some((g) => g.id === preset.goalId) ? preset.goalId : st.goals[0].id;
  const assetOptions = options(st.assets.map((a) => ({ value: a.id, label: a.name })), defaultAssetId);
  const goalOptions = options(st.goals.map((g) => ({ value: g.id, label: g.name })), defaultGoalId);
  app.openDialog({
    title: 'Resgatar da reserva',
    description: 'O resgate reduz o saldo real do investimento e a posição do objetivo no valor informado.',
    submitLabel: 'Registrar resgate',
    body: `<div class="form-grid">
        ${fieldSelect('withdraw-asset', 'Investimento', assetOptions, { required: true })}
        ${fieldSelect('withdraw-goal', 'Objetivo', goalOptions, { required: true })}
        ${fieldText('withdraw-amount', 'Valor do resgate', { attrs: 'inputmode="decimal"', required: true, autofocus: true, placeholder: '0,00' })}
        ${fieldText('withdraw-date', 'Data do resgate', { value: defaultDateForMonth(app, app.ui.month), type: 'date', required: true })}
        ${fieldText('withdraw-note', 'Observação (opcional)', { wrapperClass: 'span-2', placeholder: 'Ex.: uso imprevisto' })}
      </div>`,
    onSubmit: (values) => {
      const assetId = String(values.get('withdraw-asset') || '');
      const goalId = String(values.get('withdraw-goal') || '');
      const raw = String(values.get('withdraw-amount') || '').trim();
      if (!raw) throw new Error('Informe o valor do resgate.');
      const amountCents = parseAmountToCents(raw);
      if (amountCents === null) throw new Error('Valor inválido. Use, por exemplo, 300,00.');
      const date = String(values.get('withdraw-date') || '');
      const note = String(values.get('withdraw-note') || '');
      const next = withdrawReserve(app.state, { assetId, goalId, amountCents, date, note }, app.ctx);
      app.commit(next, 'Resgate registrado.');
    },
  });
}

// ------------------------------------------------------------------ backup e cadastros

export function openExportBackupDialog(app) {
  app.openDialog({
    title: 'Exportar backup criptografado',
    description: 'O arquivo é baixado neste dispositivo; nada é enviado para a nuvem. Guarde o arquivo e a senha no seu gerenciador de senhas. Sem a senha, o backup não pode ser aberto.',
    submitLabel: 'Exportar backup',
    cancelLabel: 'Cancelar',
    body: `<div class="form-grid">
        ${fieldText('backup-password', 'Senha do backup', { type: 'password', required: true, autofocus: true, hint: 'Mínimo de 8 caracteres.' })}
        ${fieldText('backup-password-confirm', 'Confirme a senha', { type: 'password', required: true })}
      </div>`,
    onSubmit: async (values) => {
      const password = String(values.get('backup-password') || '');
      const confirmation = String(values.get('backup-password-confirm') || '');
      validateBackupPassword(password);
      if (password !== confirmation) throw new Error('As senhas não conferem.');
      const exportedAt = app.ctx.now();
      const text = await createEncryptedBackup(app.state, password, exportedAt);
      const fileName = `planejamento-financeiro-backup-${localDateFromInstant(exportedAt)}.pfbk`;
      app.download(fileName, text, 'application/json');
      const next = markBackupDone(app.state, exportedAt);
      app.commit(next, 'Backup criptografado exportado. Guarde o arquivo e a senha.');
    },
  });
}

export function openCategoryDialog(app, id = null) {
  const existing = id ? app.state.categories.find((c) => c.id === id) : null;
  if (id && !existing) {
    app.toast('Categoria não encontrada.', 'error');
    return;
  }
  const initialColor = existing ? categoryColor(existing, app.state.categories.indexOf(existing)) : nextCategoryColor(app.state.categories);
  const goalOptions = placeholderOption('Sem objetivo')
    + options(app.state.goals.map((goal) => ({ value: goal.id, label: goal.name })), existing?.goalId || '');
  app.openDialog({
    title: existing ? 'Editar categoria' : 'Nova categoria',
    submitLabel: existing ? 'Salvar categoria' : 'Criar categoria',
    body: `<div class="form-grid">
        ${fieldText('category-name', 'Nome', { value: existing?.name || '', required: true, autofocus: true, placeholder: 'Ex.: Pet' })}
        ${fieldText('category-group', 'Grupo de exibição', { value: existing?.group || 'Outros', required: true, hint: 'Agrupa as linhas na tela Mês, por exemplo “Gatas”.' })}
        <div class="field">
          <label for="category-color">Cor da categoria</label>
          <input id="category-color" name="category-color" type="color" value="${esc(initialColor)}">
          <p class="field-hint">Marcador visual usado nas tabelas onde a categoria aparece.</p>
        </div>
        ${fieldSelect('category-goal', 'Objetivo/Reserva', goalOptions, { required: false, hint: 'Usado para agrupar orçamentos e calcular aportes e resgates automáticos.' })}
      </div>`,
    onSubmit: (values) => {
      const name = String(values.get('category-name') || '');
      const group = String(values.get('category-group') || 'Outros');
      const color = String(values.get('category-color') || '');
      const goalId = String(values.get('category-goal') || '') || null;
      const next = existing
        ? updateCategory(app.state, { id: existing.id, name, group, color, goalId }, app.ctx)
        : addCategory(app.state, { name, group, color, goalId }, app.ctx);
      app.commit(next, existing ? 'Categoria atualizada.' : 'Categoria criada.');
    },
  });
}

function parseOptionalDay(raw, label) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (!/^\d+$/.test(text)) throw new Error(`${label} deve ser um número inteiro entre 1 e 31.`);
  const value = Number(text);
  if (value < 1 || value > 31) throw new Error(`${label} deve ficar entre 1 e 31.`);
  return value;
}

export function openCardDialog(app) {
  app.openDialog({
    title: 'Novo cartão',
    description: 'A competência do cartão é o mês de vencimento da fatura. Os dias de fechamento e vencimento são opcionais e servem de referência.',
    submitLabel: 'Cadastrar cartão',
    body: `<div class="form-grid">
        ${fieldText('card-name', 'Nome do cartão', { required: true, autofocus: true, placeholder: 'Ex.: Cartão Casa' })}
        ${fieldText('card-closing-day', 'Dia de fechamento (opcional)', { type: 'number', attrs: 'min="1" max="31" step="1" inputmode="numeric"', placeholder: 'Ex.: 28' })}
        ${fieldText('card-due-day', 'Dia de vencimento (opcional)', { type: 'number', attrs: 'min="1" max="31" step="1" inputmode="numeric"', placeholder: 'Ex.: 5' })}
      </div>`,
    onSubmit: (values) => {
      const name = String(values.get('card-name') || '');
      const closingDay = parseOptionalDay(values.get('card-closing-day'), 'Dia de fechamento');
      const dueDay = parseOptionalDay(values.get('card-due-day'), 'Dia de vencimento');
      const next = addCard(app.state, { name, closingDay, dueDay }, app.ctx);
      app.commit(next, 'Cartão cadastrado.');
    },
  });
}

export function openDebtorDialog(app) {
  app.openDialog({
    title: 'Novo devedor',
    description: 'Use para reembolsáveis do Ateliê ou de outras pessoas. O valor fica fora do orçamento doméstico e vira valor a receber; o recebimento não é receita.',
    submitLabel: 'Cadastrar devedor',
    body: `<div class="form-grid">
        ${fieldText('debtor-name', 'Nome', { required: true, autofocus: true, placeholder: 'Ex.: Ateliê Bonjour' })}
        ${fieldText('debtor-note', 'Observação (opcional)', { placeholder: 'Ex.: parceria' })}
      </div>`,
    onSubmit: (values) => {
      const name = String(values.get('debtor-name') || '');
      const note = String(values.get('debtor-note') || '');
      const next = addDebtor(app.state, { name, note }, app.ctx);
      app.commit(next, 'Devedor cadastrado.');
    },
  });
}

export function openRuleDialog(app) {
  const categoryOpts = categoryOptions(app.state.categories, '');
  app.openDialog({
    title: 'Nova regra de classificação',
    description: 'A regra vale para importações futuras. Quando mais de uma regra corresponder à descrição, vence o padrão mais longo; no empate, a regra mais antiga.',
    submitLabel: 'Criar regra',
    body: `<div class="form-grid">
        ${fieldText('rule-pattern', 'Padrão contido na descrição', { required: true, autofocus: true, placeholder: 'Ex.: mercado' })}
        ${fieldSelect('rule-category', 'Categoria', categoryOpts, { required: true })}
      </div>`,
    onSubmit: (values) => {
      const pattern = String(values.get('rule-pattern') || '');
      const categoryId = String(values.get('rule-category') || '');
      const next = addRule(app.state, { pattern, categoryId }, app.ctx);
      app.commit(next, 'Regra criada.');
    },
  });
}

export function openCloudVaultDialog(app, mode = 'unlock') {
  const creating = mode === 'create';
  app.openDialog({
    title: creating ? 'Criar cofre na nuvem' : 'Abrir cofre na nuvem',
    description: creating
      ? 'A senha protege as cópias enviadas ao Google Drive. Ela não é armazenada e não pode ser recuperada; guarde-a no seu gerenciador de senhas.'
      : 'Digite a senha do cofre para sincronizar neste dispositivo. Se errar, nada é alterado.',
    submitLabel: creating ? 'Criar cofre' : 'Abrir cofre',
    body: `<div class="form-grid">
        ${fieldText('cloud-password', 'Senha do cofre', {
          type: 'password', required: true, autofocus: true,
          hint: creating ? 'Mínimo de 8 caracteres. Pode ser a mesma do backup manual.' : 'A senha definida quando o cofre foi criado.',
        })}
        ${creating ? fieldText('cloud-password-confirm', 'Confirme a senha', { type: 'password', required: true }) : ''}
      </div>
      <p class="field-hint">A chave fica guardada de forma não exportável neste navegador para permitir o backup automático; “Desconectar” remove o acesso deste dispositivo.</p>`,
    onSubmit: async (values) => {
      const password = String(values.get('cloud-password') || '');
      if (creating) {
        const confirmation = String(values.get('cloud-password-confirm') || '');
        if (password !== confirmation) throw new Error('As senhas não conferem.');
        await app.cloud.createVault(password);
        app.toast('Cofre criado. Sincronização com o Google Drive iniciada.', 'success');
      } else {
        await app.cloud.unlockVault(password);
        app.toast('Cofre aberto. Sincronização com o Google Drive iniciada.', 'success');
      }
    },
  });
}
