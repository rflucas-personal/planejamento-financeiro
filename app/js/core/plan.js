// Plano mensal e herança entre meses. Puro e sem relógio.
// Um mês só tem plano próprio quando é editado; os seguintes herdam o último plano
// explícito até que outro mês seja editado.
import { clone } from './model.js';
import { assertMonth, isValidMonth } from './month.js';

export function emptyPlan() {
  return { incomes: [], budgets: {}, contributions: {} };
}

/** Último plano explícito com mês <= `month`, ou vazio se não houver. */
export function resolvePlan(state, month) {
  assertMonth(month);
  let sourceMonth = null;
  for (const key of Object.keys(state.plans || {})) {
    if (!isValidMonth(key)) continue;
    if (key <= month && (sourceMonth === null || key > sourceMonth)) sourceMonth = key;
  }
  if (sourceMonth === null) return { plan: emptyPlan(), sourceMonth: null, inherited: false };
  const stored = state.plans[sourceMonth];
  const plan = emptyPlan();
  if (stored && typeof stored === 'object') {
    if (Array.isArray(stored.incomes)) plan.incomes = stored.incomes;
    if (stored.budgets && typeof stored.budgets === 'object' && !Array.isArray(stored.budgets)) plan.budgets = stored.budgets;
    if (stored.contributions && typeof stored.contributions === 'object' && !Array.isArray(stored.contributions)) {
      plan.contributions = stored.contributions;
    }
  }
  return { plan, sourceMonth, inherited: sourceMonth !== month };
}

/** Plano efetivo do mês (próprio ou herdado). Somente leitura. */
export function planFor(state, month) {
  return resolvePlan(state, month).plan;
}

export function hasExplicitPlan(state, month) {
  return Object.prototype.hasOwnProperty.call(state.plans || {}, month);
}

/**
 * Garante um plano próprio para o mês, copiando o plano herdado e aplicando o
 * snapshot em `next.plans[month]`. Usado somente por comandos que já clonaram o estado.
 */
export function materializePlan(next, month) {
  assertMonth(month);
  if (!hasExplicitPlan(next, month)) {
    const { plan } = resolvePlan(next, month);
    next.plans[month] = {
      incomes: clone(plan.incomes || []),
      budgets: clone(plan.budgets || {}),
      contributions: clone(plan.contributions || {}),
    };
  }
  const plan = next.plans[month];
  if (!Array.isArray(plan.incomes)) plan.incomes = [];
  if (!plan.budgets || typeof plan.budgets !== 'object' || Array.isArray(plan.budgets)) plan.budgets = {};
  if (!plan.contributions || typeof plan.contributions !== 'object' || Array.isArray(plan.contributions)) {
    plan.contributions = {};
  }
  return plan;
}
