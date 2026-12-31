// Modelo do documento e validação estrutural. Puro e sem relógio.

export const SCHEMA_VERSION = 2;
export const GOAL_MODES = ['manual', 'fixed', 'categories', 'leftover'];
export const PAYMENT_METHODS = ['card', 'debit', 'pix', 'cash'];
export const METHOD_LABELS = {
  card: 'Cartão de crédito',
  debit: 'Débito',
  pix: 'PIX',
  cash: 'Dinheiro',
};
export const ASSET_TYPES = ['CDB', 'Tesouro Selic', 'Poupança', 'Conta remunerada', 'Dinheiro', 'Outro'];

export const CATEGORY_COLORS = [
  '#2e6f95', '#2f7d5c', '#b07d3a', '#8a6d3b', '#b5532f', '#5b5fa8',
  '#a44a6b', '#3f7a8c', '#7a4b9c', '#6f7f4a', '#c19a2b', '#4d8a5f',
];

export const DEFAULT_CATEGORIES = [
  { id: 'cat-moradia', name: 'Moradia', group: 'Moradia', color: '#8a6d3b' },
  { id: 'cat-mercado', name: 'Mercado', group: 'Alimentação', color: '#2f7d5c' },
  { id: 'cat-restaurantes', name: 'Restaurantes', group: 'Alimentação', color: '#c19a2b' },
  { id: 'cat-transporte', name: 'Transporte', group: 'Transporte', color: '#2e6f95' },
  { id: 'cat-saude', name: 'Saúde', group: 'Saúde', color: '#b5532f' },
  { id: 'cat-educacao', name: 'Educação', group: 'Educação', color: '#5b5fa8' },
  { id: 'cat-lazer', name: 'Lazer', group: 'Lazer', color: '#a44a6b' },
  { id: 'cat-casa', name: 'Casa', group: 'Casa', color: '#b07d3a' },
  { id: 'cat-gatas', name: 'Gatas', group: 'Gatas', color: '#7a4b9c' },
  { id: 'cat-outros', name: 'Outros', group: 'Outros', color: '#6f7f4a' },
];

export function normalizeCategoryColor(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(text) ? text : null;
}

/** Cor da categoria: usa a cor válida salva ou a paleta como fallback determinístico. */
export function categoryColor(category, index = 0) {
  return normalizeCategoryColor(category?.color) || CATEGORY_COLORS[index % CATEGORY_COLORS.length];
}

/** Próxima cor livre da paleta para uma nova categoria. */
export function nextCategoryColor(categories = []) {
  const used = new Set(categories.map((category, index) => categoryColor(category, index)));
  return CATEGORY_COLORS.find((color) => !used.has(color))
    || CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length];
}

export function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

export function createEmptyState(now = '1970-01-01T00:00:00.000Z') {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      lastBackupAt: null,
      forecastMonths: 6,
    },
    categories: clone(DEFAULT_CATEGORIES).map((category) => ({ ...category, goalId: null })),
    cards: [],
    debtors: [],
    rules: [],
    plans: {},
    recurring: [],
    purchases: [],
    entries: [],
    receivedIncomes: [],
    receivables: [],
    goals: [],
    assets: [],
    positions: [],
    events: [],
    importBatches: [],
    meta: {
      revision: 0,
      createdAt: now,
      updatedAt: now,
    },
  };
}

/** Normaliza texto para comparação de regras, descrições e devedores. */
export function normalizeText(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Remove um marcador de parcela no fim da descrição, ex.: "Loja 02/06". */
export function stripInstallmentMarker(description) {
  if (typeof description !== 'string') return '';
  return description.replace(/\s*[-–]?\s*\b\d{1,2}\s*\/\s*\d{1,2}\s*$/, '').trim();
}

export function normalizeDescriptionForMatch(description) {
  return normalizeText(stripInstallmentMarker(description));
}

/**
 * Valida a estrutura de um documento vindo de backup/restauração.
 * Retorna { ok, errors, state }.
 */
export function validateStateDoc(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['O arquivo não contém um documento válido.'], state: null };
  }
  const data = clone(input);
  const migrating = data.schemaVersion === 1;
  if (![1, SCHEMA_VERSION].includes(data.schemaVersion)) {
    errors.push(`Versão de dados não suportada (${String(data.schemaVersion ?? 'ausente')}).`);
  }
  if (migrating && !Array.isArray(data.receivedIncomes)) data.receivedIncomes = [];
  const arrayFields = [
    'categories', 'cards', 'debtors', 'rules', 'recurring', 'purchases', 'entries',
    'receivedIncomes', 'receivables', 'goals', 'assets', 'positions', 'events', 'importBatches',
  ];
  for (const field of arrayFields) {
    if (!Array.isArray(data[field])) errors.push(`Campo "${field}" ausente ou inválido.`);
  }
  if (!data.plans || typeof data.plans !== 'object' || Array.isArray(data.plans)) {
    errors.push('Campo "plans" ausente ou inválido.');
  }
  if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
    errors.push('Campo "settings" ausente ou inválido.');
  }
  if (!data.meta || typeof data.meta !== 'object' || Array.isArray(data.meta)) {
    errors.push('Campo "meta" ausente ou inválido.');
  }
  if (errors.length) return { ok: false, errors, state: null };

  const plans = {};
  for (const [month, plan] of Object.entries(data.plans)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      errors.push(`Plano com mês inválido: ${month}.`);
      continue;
    }
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
      errors.push(`Plano inválido em ${month}.`);
      continue;
    }
    const incomes = Array.isArray(plan.incomes) ? plan.incomes : [];
    for (const inc of incomes) {
      if (!inc || typeof inc.id !== 'string' || typeof inc.label !== 'string' || !Number.isSafeInteger(inc.amountCents)) {
        errors.push(`Receita inválida no plano de ${month}.`);
      }
    }
    const budgets = {};
    if (plan.budgets && typeof plan.budgets === 'object' && !Array.isArray(plan.budgets)) {
      for (const [categoryId, amount] of Object.entries(plan.budgets)) {
        if (!Number.isSafeInteger(amount) || amount < 0) errors.push(`Orçamento inválido em ${month}.`);
        else budgets[categoryId] = amount;
      }
    } else if (plan.budgets !== undefined) {
      errors.push(`Orçamentos inválidos em ${month}.`);
    }
    const contributions = {};
    if (plan.contributions && typeof plan.contributions === 'object' && !Array.isArray(plan.contributions)) {
      for (const [goalId, amount] of Object.entries(plan.contributions)) {
        if (!Number.isSafeInteger(amount) || amount < 0) errors.push(`Aporte planejado inválido em ${month}.`);
        else contributions[goalId] = amount;
      }
    } else if (plan.contributions !== undefined) {
      errors.push(`Aportes inválidos em ${month}.`);
    }
    plans[month] = { incomes: clone(incomes), budgets, contributions };
  }
  data.plans = plans;

  for (const field of arrayFields) {
    for (const item of data[field]) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id) {
        errors.push(`Registro inválido em "${field}".`);
        break;
      }
    }
  }
  if (!data.settings.forecastMonths || !Number.isInteger(data.settings.forecastMonths)) {
    data.settings.forecastMonths = 6;
  }
  data.settings.lastBackupAt = data.settings.lastBackupAt ?? null;
  data.meta.revision = Number.isInteger(data.meta.revision) ? data.meta.revision : 0;
  data.meta.createdAt = typeof data.meta.createdAt === 'string' ? data.meta.createdAt : '1970-01-01T00:00:00.000Z';
  data.meta.updatedAt = typeof data.meta.updatedAt === 'string' ? data.meta.updatedAt : data.meta.createdAt;
  data.schemaVersion = SCHEMA_VERSION;

  if (errors.length) return { ok: false, errors, state: null };

  data.goals = data.goals.map((goal) => {
    const targetCents = Number.isSafeInteger(goal.targetCents) && goal.targetCents >= 0 ? goal.targetCents : 0;
    const mode = GOAL_MODES.includes(goal.mode) ? goal.mode : 'manual';
    const capCents = Number.isSafeInteger(goal.capCents) && goal.capCents >= 0
      ? goal.capCents
      : (migrating || mode === 'manual' ? targetCents : 0);
    return {
      ...goal,
      name: typeof goal.name === 'string' ? goal.name : 'Objetivo',
      targetCents,
      capCents,
      mode,
      overflowGoalId: typeof goal.overflowGoalId === 'string' ? goal.overflowGoalId : null,
      note: typeof goal.note === 'string' ? goal.note : '',
    };
  });
  const goalIds = new Set(data.goals.map((goal) => goal.id));
  data.goals = data.goals.map((goal) => ({
    ...goal,
    overflowGoalId: goal.overflowGoalId && goal.overflowGoalId !== goal.id && goalIds.has(goal.overflowGoalId)
      ? goal.overflowGoalId
      : null,
  }));

  // Categorias antigas podem não ter cor ou vínculo com objetivo.
  const usedColors = new Set();
  data.categories = data.categories.map((category, index) => {
    let color = normalizeCategoryColor(category.color);
    if (!color) {
      color = CATEGORY_COLORS.find((candidate) => !usedColors.has(candidate))
        || CATEGORY_COLORS[index % CATEGORY_COLORS.length];
    }
    usedColors.add(color);
    return {
      ...category,
      color,
      goalId: typeof category.goalId === 'string' && goalIds.has(category.goalId) ? category.goalId : null,
    };
  });

  data.receivedIncomes = data.receivedIncomes.map((income) => ({
    ...income,
    date: typeof income.date === 'string' ? income.date : '',
    description: typeof income.description === 'string' ? income.description : '',
    amountCents: Number.isSafeInteger(income.amountCents) ? income.amountCents : 0,
    createdAt: typeof income.createdAt === 'string' ? income.createdAt : data.meta.createdAt,
    updatedAt: typeof income.updatedAt === 'string' ? income.updatedAt : data.meta.updatedAt,
  }));
  data.purchases = data.purchases.map((purchase) => ({
    ...purchase,
    skippedInstallments: Array.isArray(purchase.skippedInstallments)
      ? purchase.skippedInstallments.filter((n) => Number.isInteger(n) && n >= 1 && n <= (purchase.installmentCount || 0))
      : [],
  }));
  data.recurring = data.recurring.map((recurring) => ({
    ...recurring,
    skippedMonths: Array.isArray(recurring.skippedMonths)
      ? [...new Set(recurring.skippedMonths.filter((month) => typeof month === 'string' && /^\d{4}-\d{2}$/.test(month)))].sort()
      : [],
  }));
  data.schemaVersion = SCHEMA_VERSION;

  return { ok: true, errors: [], state: data };
}

/** Valida os campos usados em cada documento de backup (leve, para pré-visualização). */
export function summarizeState(state) {
  return {
    categories: state.categories.length,
    cards: state.cards.length,
    entries: state.entries.length,
    purchases: state.purchases.length,
    recurring: state.recurring.length,
    receivables: state.receivables.length,
    goals: state.goals.length,
    assets: state.assets.length,
  };
}
