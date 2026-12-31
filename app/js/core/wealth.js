// Objetivos, ativos, posições virtuais, aportes, rendimentos e realocações.
import { clone, ASSET_TYPES, GOAL_MODES } from './model.js';
import { assertDate, monthOfDate } from './month.js';
import { assertInt, allocateProportional, formatBRL } from './money.js';
import { planFor } from './plan.js';

function checkCtx(ctx) {
  if (!ctx || typeof ctx.newId !== 'function' || typeof ctx.now !== 'function') {
    throw new Error('Contexto de comando inválido.');
  }
  const now = ctx.now();
  return {
    newId(prefix = 'id') {
      const id = ctx.newId(prefix);
      if (typeof id !== 'string' || !id) throw new Error('Falha ao gerar identificador.');
      return id;
    },
    now,
  };
}

function requireName(value, label, max = 80) {
  if (typeof value !== 'string') throw new Error(`${label} é obrigatório.`);
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text) throw new Error(`${label} é obrigatório.`);
  if (text.length > max) throw new Error(`${label} deve ter no máximo ${max} caracteres.`);
  return text;
}

function optionText(value, max = 160) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

export function goalBalance(state, goalId) {
  let total = 0;
  for (const pos of state.positions) {
    if (pos.goalId === goalId) total += pos.amountCents;
  }
  return total;
}

export function assetAllocated(state, assetId) {
  let total = 0;
  for (const pos of state.positions) {
    if (pos.assetId === assetId) total += pos.amountCents;
  }
  return total;
}

export function addGoal(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const name = requireName(params?.name, 'Nome do objetivo');
  const targetCents = params?.targetCents ?? 0;
  assertInt(targetCents, 'Meta');
  if (targetCents < 0) throw new Error('A meta não pode ser negativa.');
  const capCents = params?.capCents !== undefined ? params.capCents : targetCents;
  assertInt(capCents, 'Teto');
  if (capCents < 0) throw new Error('O teto não pode ser negativo.');
  const mode = params?.mode === undefined ? 'manual' : params.mode;
  if (!GOAL_MODES.includes(mode)) throw new Error('Forma de acúmulo inválida.');
  const overflowGoalId = params?.overflowGoalId ? String(params.overflowGoalId) : null;
  if (overflowGoalId && !state.goals.some((g) => g.id === overflowGoalId)) {
    throw new Error('Objetivo de transbordo não encontrado.');
  }
  const next = clone(state);
  const goal = {
    id: ctx.newId('goal'),
    name,
    targetCents,
    capCents,
    mode,
    overflowGoalId,
    note: optionText(params?.note),
    createdAt: ctx.now,
  };
  next.goals.push(goal);
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export function updateGoal(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const goal = next.goals.find((g) => g.id === params?.id);
  if (!goal) throw new Error('Objetivo não encontrado.');
  const name = requireName(params?.name, 'Nome do objetivo');
  const targetCents = params?.targetCents ?? 0;
  assertInt(targetCents, 'Meta');
  if (targetCents < 0) throw new Error('A meta não pode ser negativa.');
  const currentCap = Number.isSafeInteger(goal.capCents) ? goal.capCents : (goal.targetCents || 0);
  const capCents = params?.capCents !== undefined ? params.capCents : currentCap;
  assertInt(capCents, 'Teto');
  if (capCents < 0) throw new Error('O teto não pode ser negativo.');
  const mode = params?.mode === undefined ? (goal.mode || 'manual') : params.mode;
  if (!GOAL_MODES.includes(mode)) throw new Error('Forma de acúmulo inválida.');
  let overflowGoalId = goal.overflowGoalId || null;
  if (params?.overflowGoalId !== undefined) {
    overflowGoalId = params.overflowGoalId ? String(params.overflowGoalId) : null;
  }
  if (overflowGoalId) {
    if (overflowGoalId === goal.id) throw new Error('O objetivo não pode transbordar para si mesmo.');
    if (!next.goals.some((g) => g.id === overflowGoalId)) throw new Error('Objetivo de transbordo não encontrado.');
  }
  goal.name = name;
  goal.targetCents = targetCents;
  goal.capCents = capCents;
  goal.mode = mode;
  goal.overflowGoalId = overflowGoalId;
  goal.note = optionText(params?.note);
  if (mode !== 'categories') {
    for (const category of next.categories) {
      if (category.goalId === goal.id) category.goalId = null;
    }
  }
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export function removeGoal(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const goal = state.goals.find((g) => g.id === params?.id);
  if (!goal) throw new Error('Objetivo não encontrado.');
  if (goalBalance(state, goal.id) > 0) {
    throw new Error('Este objetivo ainda tem saldo em investimentos. Resgate ou realoque antes de excluir.');
  }
  if (state.categories.some((c) => c.goalId === goal.id)) {
    throw new Error('Este objetivo tem categorias vinculadas. Desvincule as categorias antes de excluir.');
  }
  if (state.goals.some((g) => g.id !== goal.id && g.overflowGoalId === goal.id)) {
    throw new Error('Outro objetivo transborda para este. Ajuste o transbordo antes de excluir.');
  }
  if (state.events.some((e) => e.goalId === goal.id || e.fromGoalId === goal.id || e.toGoalId === goal.id || (Array.isArray(e.allocations) && e.allocations.some((a) => a.goalId === goal.id)))) {
    throw new Error('Este objetivo tem histórico de movimentações e não pode ser excluído.');
  }
  for (const plan of Object.values(state.plans)) {
    if ((plan.contributions && plan.contributions[goal.id]) > 0) {
      throw new Error('Este objetivo tem aporte planejado em algum mês. Zere o planejamento antes de excluir.');
    }
  }
  const next = clone(state);
  next.goals = next.goals.filter((g) => g.id !== goal.id);
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export function addAsset(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const name = requireName(params?.name, 'Nome do investimento');
  const type = params?.type || 'Outro';
  if (!ASSET_TYPES.includes(type)) throw new Error('Tipo de investimento inválido.');
  const balanceCents = params?.balanceCents ?? 0;
  assertInt(balanceCents, 'Saldo');
  if (balanceCents < 0) throw new Error('O saldo não pode ser negativo.');
  const next = clone(state);
  const asset = {
    id: ctx.newId('asset'),
    name,
    type,
    institution: optionText(params?.institution),
    balanceCents,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  next.assets.push(asset);
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export function removeAsset(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const asset = state.assets.find((a) => a.id === params?.id);
  if (!asset) throw new Error('Investimento não encontrado.');
  if (state.positions.some((p) => p.assetId === asset.id && p.amountCents > 0)) {
    throw new Error('Este investimento tem valores alocados a objetivos.');
  }
  if (state.events.some((e) => e.assetId === asset.id)) {
    throw new Error('Este investimento tem histórico de movimentações e não pode ser excluído.');
  }
  const next = clone(state);
  next.assets = next.assets.filter((a) => a.id !== asset.id);
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export function contribute(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const asset = next.assets.find((a) => a.id === params?.assetId);
  if (!asset) throw new Error('Escolha um investimento existente.');
  const date = assertDate(params?.date, 'Data do aporte');
  const rawAllocations = Array.isArray(params?.allocations) ? params.allocations : [];
  if (rawAllocations.length === 0) throw new Error('Informe quanto vai para pelo menos um objetivo.');
  const seen = new Set();
  const allocations = [];
  let total = 0;
  for (const item of rawAllocations) {
    if (!item || typeof item.goalId !== 'string') throw new Error('Objetivo do aporte inválido.');
    if (seen.has(item.goalId)) throw new Error('Um objetivo foi informado mais de uma vez no aporte.');
    seen.add(item.goalId);
    const goal = next.goals.find((g) => g.id === item.goalId);
    if (!goal) throw new Error('Objetivo do aporte não encontrado.');
    const amountCents = item.amountCents;
    assertInt(amountCents, 'Valor do aporte');
    if (amountCents <= 0) throw new Error('Cada aporte por objetivo deve ser maior que zero.');
    const capCents = Number.isSafeInteger(goal.capCents) ? goal.capCents : (goal.targetCents || 0);
    if (capCents > 0) {
      const missing = Math.max(capCents - goalBalance(next, goal.id), 0);
      if (missing <= 0) throw new Error(`A meta de "${goal.name}" já foi atingida.`);
      if (amountCents > missing) {
        throw new Error(`O aporte para "${goal.name}" excede o que falta para a meta (${formatBRL(missing)}).`);
      }
    }
    allocations.push({ goalId: item.goalId, amountCents });
    total += amountCents;
  }
  if (total <= 0) throw new Error('O valor do aporte deve ser maior que zero.');
  asset.balanceCents += total;
  asset.updatedAt = ctx.now;
  for (const alloc of allocations) {
    const existing = next.positions.find((p) => p.assetId === asset.id && p.goalId === alloc.goalId);
    if (existing) existing.amountCents += alloc.amountCents;
    else {
      next.positions.push({
        id: ctx.newId('pos'),
        assetId: asset.id,
        goalId: alloc.goalId,
        amountCents: alloc.amountCents,
      });
    }
  }
  next.events.push({
    id: ctx.newId('evt'),
    type: 'contribution',
    date,
    month: monthOfDate(date),
    assetId: asset.id,
    allocations,
    amountCents: total,
    createdAt: ctx.now,
  });
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

/**
 * Realoca valor entre fatias de um mesmo investimento (objetivo ou não alocado).
 * Não altera o saldo real do investimento.
 */
export function reallocate(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const asset = next.assets.find((a) => a.id === params?.assetId);
  if (!asset) throw new Error('Escolha um investimento existente.');
  const date = assertDate(params?.date, 'Data da realocação');
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor da realocação');
  if (amountCents <= 0) throw new Error('O valor da realocação deve ser maior que zero.');
  const normalizeBucket = (value) => (value === undefined || value === null || value === '' ? null : value);
  const fromGoalId = normalizeBucket(params?.fromGoalId);
  const toGoalId = normalizeBucket(params?.toGoalId);
  if (fromGoalId === toGoalId) throw new Error('Origem e destino da realocação precisam ser diferentes.');
  if (fromGoalId !== null && !next.goals.some((g) => g.id === fromGoalId)) throw new Error('Objetivo de origem não encontrado.');
  if (toGoalId !== null && !next.goals.some((g) => g.id === toGoalId)) throw new Error('Objetivo de destino não encontrado.');

  let available;
  if (fromGoalId === null) {
    available = asset.balanceCents - assetAllocated(next, asset.id);
  } else {
    const pos = next.positions.find((p) => p.assetId === asset.id && p.goalId === fromGoalId);
    available = pos ? pos.amountCents : 0;
  }
  if (available < amountCents) {
    throw new Error(`Saldo insuficiente na origem (disponível: ${formatBRL(Math.max(available, 0))}).`);
  }
  if (fromGoalId !== null) {
    const idx = next.positions.findIndex((p) => p.assetId === asset.id && p.goalId === fromGoalId);
    next.positions[idx].amountCents -= amountCents;
    if (next.positions[idx].amountCents === 0) next.positions.splice(idx, 1);
  }
  if (toGoalId !== null) {
    const existing = next.positions.find((p) => p.assetId === asset.id && p.goalId === toGoalId);
    if (existing) existing.amountCents += amountCents;
    else {
      next.positions.push({
        id: ctx.newId('pos'),
        assetId: asset.id,
        goalId: toGoalId,
        amountCents,
      });
    }
  }
  // Garantia extra da invariante: posições nunca superam o saldo do ativo.
  if (assetAllocated(next, asset.id) > asset.balanceCents) {
    throw new Error('A realocação ultrapassaria o saldo do investimento.');
  }
  next.events.push({
    id: ctx.newId('evt'),
    type: 'reallocation',
    date,
    month: monthOfDate(date),
    assetId: asset.id,
    fromGoalId,
    toGoalId,
    amountCents,
    note: optionText(params?.note),
    createdAt: ctx.now,
  });
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

/**
 * Atualiza manualmente o saldo de um investimento. O novo saldo é distribuído
 * entre as fatias existentes na proporção do saldo anterior.
 */
export function updateAssetBalance(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const asset = next.assets.find((a) => a.id === params?.assetId);
  if (!asset) throw new Error('Escolha um investimento existente.');
  const date = assertDate(params?.date, 'Data da atualização');
  const newBalanceCents = params?.newBalanceCents;
  assertInt(newBalanceCents, 'Novo saldo');
  if (newBalanceCents < 0) throw new Error('O saldo não pode ser negativo.');
  const oldBalance = asset.balanceCents;
  if (newBalanceCents === oldBalance) throw new Error('O novo saldo é igual ao saldo atual.');
  const delta = newBalanceCents - oldBalance;
  const allocation = [];

  if (oldBalance === 0) {
    // Sem fatias anteriores: o saldo inicial fica não alocado.
    asset.balanceCents = newBalanceCents;
  } else {
    const buckets = [];
    for (const pos of next.positions) {
      if (pos.assetId === asset.id && pos.amountCents > 0) {
        buckets.push({ goalId: pos.goalId, previousCents: pos.amountCents });
      }
    }
    const allocated = buckets.reduce((acc, b) => acc + b.previousCents, 0);
    const unallocated = oldBalance - allocated;
    if (unallocated < 0) throw new Error('Posições inconsistentes com o saldo do investimento.');
    if (unallocated > 0) buckets.push({ goalId: null, previousCents: unallocated });
    if (buckets.length === 0) throw new Error('Não há fatias para distribuir o novo saldo.');
    const weights = buckets.map((b) => b.previousCents);
    const parts = allocateProportional(newBalanceCents, weights);
    asset.balanceCents = newBalanceCents;
    for (let i = 0; i < buckets.length; i++) {
      const bucket = buckets[i];
      const newCents = parts[i];
      allocation.push({ goalId: bucket.goalId, previousCents: bucket.previousCents, newCents });
      if (bucket.goalId === null) continue;
      const idx = next.positions.findIndex((p) => p.assetId === asset.id && p.goalId === bucket.goalId);
      if (newCents === 0) {
        if (idx !== -1) next.positions.splice(idx, 1);
      } else if (idx !== -1) {
        next.positions[idx].amountCents = newCents;
      } else {
        next.positions.push({ id: ctx.newId('pos'), assetId: asset.id, goalId: bucket.goalId, amountCents: newCents });
      }
    }
  }
  asset.updatedAt = ctx.now;
  next.events.push({
    id: ctx.newId('evt'),
    type: 'valuation',
    date,
    month: monthOfDate(date),
    assetId: asset.id,
    amountCents: delta,
    previousBalanceCents: oldBalance,
    newBalanceCents,
    allocation,
    createdAt: ctx.now,
  });
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

/**
 * Retirada interna usada por gastos com reserva: percorre investimentos em
 * ordem estável e retira do saldo do objetivo até o limite indicado.
 * Muta `next` (que já deve ser um clone) e registra eventos de retirada.
 */
export function drawFromGoal(next, goalId, maxAmountCents, date, rawCtx, meta = {}) {
  const ctx = checkCtx(rawCtx);
  const goal = next.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error('Objetivo da reserva não encontrado.');
  assertInt(maxAmountCents, 'Valor da reserva');
  if (maxAmountCents <= 0) return 0;
  let remaining = maxAmountCents;
  let drawn = 0;
  for (const asset of next.assets) {
    if (remaining <= 0) break;
    const idx = next.positions.findIndex((p) => p.assetId === asset.id && p.goalId === goalId && p.amountCents > 0);
    if (idx === -1) continue;
    const pos = next.positions[idx];
    const take = Math.min(pos.amountCents, remaining);
    if (take <= 0) continue;
    pos.amountCents -= take;
    if (pos.amountCents === 0) next.positions.splice(idx, 1);
    asset.balanceCents -= take;
    asset.updatedAt = ctx.now;
    next.events.push({
      id: ctx.newId('evt'),
      type: 'withdrawal',
      reason: meta.reason || 'reserve_spend',
      assetId: asset.id,
      goalId,
      amountCents: take,
      date,
      month: monthOfDate(date),
      entryId: meta.entryId,
      note: optionText(meta.note),
      createdAt: ctx.now,
    });
    remaining -= take;
    drawn += take;
  }
  for (const a of next.assets) {
    if (assetAllocated(next, a.id) > a.balanceCents) throw new Error('Reserva inconsistente.');
  }
  return drawn;
}

export function withdrawReserve(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const next = clone(state);
  const asset = next.assets.find((a) => a.id === params?.assetId);
  if (!asset) throw new Error('Escolha um investimento existente.');
  const goal = next.goals.find((g) => g.id === params?.goalId);
  if (!goal) throw new Error('Escolha um objetivo existente.');
  const date = assertDate(params?.date, 'Data do resgate');
  const amountCents = params?.amountCents;
  assertInt(amountCents, 'Valor do resgate');
  if (amountCents <= 0) throw new Error('O valor do resgate deve ser maior que zero.');
  const pos = next.positions.find((p) => p.assetId === asset.id && p.goalId === goal.id);
  if (!pos || pos.amountCents < amountCents) {
    throw new Error(`Saldo insuficiente de "${goal.name}" neste investimento (disponível: ${formatBRL(pos?.amountCents ?? 0)}).`);
  }
  pos.amountCents -= amountCents;
  if (pos.amountCents === 0) next.positions.splice(next.positions.indexOf(pos), 1);
  asset.balanceCents -= amountCents;
  asset.updatedAt = ctx.now;
  next.events.push({
    id: ctx.newId('evt'),
    type: 'withdrawal',
    reason: 'rescue',
    assetId: asset.id,
    goalId: goal.id,
    amountCents,
    date,
    month: monthOfDate(date),
    note: optionText(params?.note),
    createdAt: ctx.now,
  });
  next.meta.revision += 1;
  next.meta.updatedAt = ctx.now;
  return next;
}

export function goalSummaries(state, month = null) {
  return state.goals.map((goal) => {
    const balanceCents = goalBalance(state, goal.id);
    const targetCents = goal.targetCents || 0;
    const capCents = Number.isSafeInteger(goal.capCents) ? goal.capCents : targetCents;
    const missingCents = targetCents > 0 ? Math.max(targetCents - balanceCents, 0) : null;
    const missingCapCents = capCents > 0 ? Math.max(capCents - balanceCents, 0) : null;
    const progress = targetCents > 0 ? Math.min(balanceCents / targetCents, 1) : null;
    const reached = targetCents > 0 && balanceCents >= targetCents;
    const capReached = capCents > 0 && balanceCents >= capCents;
    const mode = goal.mode || 'manual';
    const plannedRaw = month && (mode === 'manual' || mode === 'fixed')
      ? (planFor(state, month).contributions?.[goal.id] || 0)
      : 0;
    const plannedEffectiveCents = capCents > 0 ? Math.min(plannedRaw, missingCapCents ?? 0) : plannedRaw;
    return {
      ...goal,
      mode,
      balanceCents,
      targetCents,
      capCents,
      missingCents,
      missingCapCents,
      progress,
      reached,
      capReached,
      plannedRawCents: plannedRaw,
      plannedEffectiveCents,
    };
  });
}

export function assetSummaries(state, month = null) {
  return state.assets.map((asset) => {
    const positions = state.positions
      .filter((p) => p.assetId === asset.id && p.amountCents > 0)
      .map((p) => {
        const goal = state.goals.find((g) => g.id === p.goalId);
        return {
          id: p.id,
          goalId: p.goalId,
          goalName: goal ? goal.name : 'Objetivo removido',
          amountCents: p.amountCents,
          share: asset.balanceCents > 0 ? p.amountCents / asset.balanceCents : 0,
        };
      });
    const allocatedCents = positions.reduce((acc, p) => acc + p.amountCents, 0);
    return {
      ...asset,
      allocatedCents,
      unallocatedCents: Math.max(asset.balanceCents - allocatedCents, 0),
      positions,
    };
  });
}
