// Importação de CSV canônico para fatura de cartão e débito/PIX/dinheiro.
// Puro: recebe texto e estado, devolve pré-visualização e eventual novo estado.
import { clone, normalizeText, normalizeDescriptionForMatch, stripInstallmentMarker, PAYMENT_METHODS } from './model.js';
import { isValidMonth, parseDateFlexible, monthOfDate, addMonths, isValidDate } from './month.js';
import { formatBRL } from './money.js';
import { matchRule, addPurchase, addEntry } from './planning.js';

const KNOWN_HEADERS = new Map([
  ['data', 'data'],
  ['data_compra', 'data'],
  ['descricao', 'descricao'],
  ['estabelecimento', 'descricao'],
  ['historico', 'descricao'],
  ['lancamento', 'descricao'],
  ['valor_centavos', 'valor_centavos'],
  ['valor', 'valor_centavos'],
  ['parcela', 'parcela'],
  ['numero_parcela', 'parcela'],
  ['parcelas', 'parcelas'],
  ['total_parcelas', 'parcelas'],
  ['forma', 'forma'],
  ['forma_pagamento', 'forma'],
]);

const FORM_MAP = new Map([
  ['debito', 'debit'],
  ['debit', 'debit'],
  ['pix', 'pix'],
  ['dinheiro', 'cash'],
  ['cash', 'cash'],
]);

function checkCtx(ctx) {
  if (!ctx || typeof ctx.newId !== 'function' || typeof ctx.now !== 'function') {
    throw new Error('Contexto de comando inválido.');
  }
  return {
    newId(prefix = 'id') {
      const id = ctx.newId(prefix);
      if (typeof id !== 'string' || !id) throw new Error('Falha ao gerar identificador.');
      return id;
    },
    now() {
      return ctx.now();
    },
  };
}

function normalizeHeaderName(value) {
  const key = String(value || '')
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return KNOWN_HEADERS.get(key) || key;
}

function detectSeparator(text) {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] || '';
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (quoted && firstLine[i + 1] === '"') i++;
      else quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (ch === ',') commas++;
    if (ch === ';') semicolons++;
  }
  return semicolons > commas ? ';' : ',';
}

/**
 * Lê CSV com aspas, campos vazios e quebras de linha. Retorna registros com a
 * linha física inicial de cada um para mensagens de erro.
 */
export function parseCsv(text) {
  if (typeof text !== 'string') return { ok: false, errors: ['Arquivo CSV vazio ou inválido.'], records: [] };
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) return { ok: false, errors: ['O arquivo CSV está vazio.'], records: [] };
  const separator = detectSeparator(clean);
  const records = [];
  let field = '';
  let row = [];
  let rowLine = 1;
  let line = 1;
  let inQuotes = false;
  let quoteStartLine = 1;
  let i = 0;
  const pushRow = () => {
    row.push(field);
    field = '';
    if (!(row.length === 1 && row[0].trim() === '')) records.push({ line: rowLine, fields: row });
    row = [];
  };
  while (i < clean.length) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      if (ch === '\n') line++;
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      quoteStartLine = line;
      i++;
      continue;
    }
    if (ch === separator) {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (ch === '\r') {
      i++;
      continue;
    }
    if (ch === '\n') {
      pushRow();
      line++;
      rowLine = line;
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  if (inQuotes) {
    return { ok: false, errors: [`Aspas abertas sem fechamento a partir da linha ${quoteStartLine}.`], records: [] };
  }
  if (field !== '' || row.length > 0) pushRow();
  return { ok: true, errors: [], records };
}

function normalizeForm(value) {
  const key = normalizeText(value);
  return FORM_MAP.get(key) || null;
}

function parseIntegerText(value) {
  const text = String(value ?? '').trim();
  if (!/^[+-]?\d+$/.test(text)) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) ? n : null;
}

function failPreview(errors, extra = {}) {
  return {
    ok: false,
    errors,
    headers: [],
    rows: [],
    summary: { lineCount: 0, newCount: 0, duplicateCount: 0, errorCount: errors.length, totalCents: 0, newRows: [] },
    nextState: null,
    ...extra,
  };
}

function getOverride(overrides, line) {
  if (!overrides || typeof overrides !== 'object') return {};
  return overrides[line] || overrides[String(line)] || {};
}

function findMatchingPurchase(state, {
  cardId, installmentTotal, installmentNumber, competenceMonth, description, amountCents,
}) {
  const candidates = state.purchases.filter((purchase) =>
    purchase.cardId === cardId
    && purchase.installmentCount === installmentTotal
    && addMonths(purchase.firstInvoiceMonth, installmentNumber - 1) === competenceMonth);
  if (candidates.length === 0) return null;
  const matchKey = normalizeDescriptionForMatch(description);
  const normalizedDesc = normalizeText(description);
  const scored = candidates.map((purchase) => {
    let score = 0;
    if (purchase.matchKey && purchase.matchKey === matchKey) score += 100;
    else if (purchase.matchKey && normalizedDesc && (normalizedDesc.includes(purchase.matchKey) || purchase.matchKey.includes(normalizedDesc))) score += 60;
    if (purchase.installmentAmounts?.[installmentNumber - 1] === amountCents) score += 30;
    return { purchase, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
  if (scored.length === 0 || scored[0].score < 30) return null;
  if (scored.length > 1 && scored[0].score === scored[1].score) return null;
  return scored[0].purchase;
}

function recurringDescriptionAliases(state, recurring) {
  const aliases = [];
  const main = normalizeText(recurring.description);
  if (main) aliases.push(main);
  // Lançamentos reais já vinculados ao modelo ensinam a descrição que aparece
  // na fatura/extrato (ex.: "Personal trainer" lançado como "INFPAY* AMANDA LAURA").
  for (const entry of state.entries || []) {
    if (entry.recurringId !== recurring.id) continue;
    const alias = normalizeText(entry.description);
    if (alias && !aliases.includes(alias)) aliases.push(alias);
  }
  return aliases;
}

function findMatchingRecurring(state, {
  kind, method, cardId, competenceMonth, description, amountCents, categoryId,
}) {
  const candidates = state.recurring.filter((recurring) => {
    if (!recurring.active) return false;
    if (competenceMonth < recurring.startMonth) return false;
    if (recurring.endMonth && competenceMonth > recurring.endMonth) return false;
    if (kind === 'card') return recurring.method === 'card' && recurring.cardId === cardId;
    return recurring.method === method && recurring.method !== 'card';
  });
  if (candidates.length === 0) return null;
  const normalizedDesc = normalizeText(description);
  const aliasesByRecurring = new Map(candidates.map((r) => [r, recurringDescriptionAliases(state, r)]));
  const exact = candidates.filter((r) => aliasesByRecurring.get(r).includes(normalizedDesc));
  if (exact.length === 1) return exact[0];
  const descMatches = candidates.filter((r) => aliasesByRecurring.get(r).some((alias) =>
    alias && (normalizedDesc.includes(alias) || alias.includes(normalizedDesc))));
  if (descMatches.length > 0) {
    const pool = exact.length > 0 ? exact : descMatches;
    const byAmount = pool.filter((r) => r.amountCents === amountCents);
    if (byAmount.length === 1) return byAmount[0];
    const byCategory = byAmount.filter((r) => categoryId && r.categoryId === categoryId);
    if (byCategory.length === 1) return byCategory[0];
    if (pool.length === 1) return pool[0];
    return null;
  }
  const byAmount = candidates.filter((r) => r.amountCents === amountCents);
  if (byAmount.length === 1) return byAmount[0];
  if (byAmount.length > 1 && categoryId) {
    const byCategory = byAmount.filter((r) => r.categoryId === categoryId);
    if (byCategory.length === 1) return byCategory[0];
  }
  return null;
}

/**
 * Pré-visualiza e prepara uma importação. `ok` só é true quando todas as linhas
 * são válidas (duplicadas são permitidas e ignoradas). `nextState` é o estado
 * que será gravado ao confirmar; nunca altera o estado recebido.
 */
export function previewImport(state, params, rawCtx) {
  const ctx = checkCtx(rawCtx);
  const kind = params?.kind;
  if (kind !== 'card' && kind !== 'cash') return failPreview(['Tipo de importação inválido.']);
  if (!params?.text || typeof params.text !== 'string' || !params.text.trim()) {
    return failPreview(['Escolha um arquivo CSV ou cole o conteúdo para importar.']);
  }
  const parsed = parseCsv(params.text);
  if (!parsed.ok) return failPreview(parsed.errors);
  if (parsed.records.length === 0) return failPreview(['O arquivo CSV não tem linhas.']);

  const headerRecord = parsed.records[0];
  const headers = headerRecord.fields.map(normalizeHeaderName);
  if (headers.some((h) => !h)) return failPreview(['Cabeçalho CSV com coluna sem nome.']);
  if (new Set(headers).size !== headers.length) return failPreview(['Cabeçalho CSV com colunas repetidas.']);
  const headerIndex = new Map(headers.map((h, idx) => [h, idx]));
  const required = kind === 'card'
    ? ['data', 'descricao', 'valor_centavos']
    : ['data', 'descricao', 'valor_centavos', 'forma'];
  const missing = required.filter((h) => !headerIndex.has(h));
  if (missing.length) {
    return failPreview([`Cabeçalho sem as colunas obrigatórias: ${missing.join(', ')}.`], { headers });
  }

  let cardId = null;
  let invoiceMonth = null;
  const paramErrors = [];
  if (kind === 'card') {
    cardId = params.cardId || null;
    if (!cardId || !state.cards.some((c) => c.id === cardId)) paramErrors.push('Escolha um cartão existente para a fatura.');
    invoiceMonth = params.month || null;
    if (!isValidMonth(invoiceMonth)) paramErrors.push('Informe o mês de vencimento da fatura (AAAA-MM).');
  }
  if (paramErrors.length) return failPreview(paramErrors, { headers });

  const dataRecords = parsed.records.slice(1);
  if (dataRecords.length === 0) return failPreview(['O arquivo CSV não tem lançamentos além do cabeçalho.'], { headers });

  const knownFingerprints = new Set();
  for (const batch of state.importBatches) {
    for (const fp of batch.fingerprints || []) knownFingerprints.add(fp);
  }
  const categoryIds = new Set(state.categories.map((c) => c.id));
  const fallbackCategory = state.categories.find((c) => c.id === params.defaultCategoryId) || null;
  const occurrence = new Map();
  const rows = [];
  const plannedPurchaseLinks = new Set();
  const plannedRecurringLinks = new Set();
  let errorCount = 0;

  const addRowError = (record, message, partial = {}) => {
    errorCount++;
    rows.push({
      line: record.line,
      status: 'error',
      reason: message,
      date: '',
      description: '',
      amountCents: null,
      competenceMonth: '',
      method: kind === 'card' ? 'card' : '',
      installmentNumber: null,
      installmentTotal: null,
      fingerprint: '',
      categoryId: '',
      reimbursable: false,
      debtorId: '',
      action: 'Linha com erro',
      ...partial,
    });
  };

  for (const record of dataRecords) {
    if (record.fields.length !== headers.length) {
      addRowError(record, `Número de colunas (${record.fields.length}) diferente do cabeçalho (${headers.length}).`);
      continue;
    }
    const cell = (name) => {
      const idx = headerIndex.get(name);
      return idx === undefined ? '' : String(record.fields[idx] ?? '').trim();
    };
    const rawDate = cell('data');
    const rawDescription = cell('descricao');
    const rawAmount = cell('valor_centavos');
    const rawParcela = cell('parcela');
    const rawParcelas = cell('parcelas');
    const rawForma = cell('forma');
    const parsedDate = parseDateFlexible(rawDate);
    const partial = {
      date: parsedDate || '',
      description: rawDescription,
    };
    if (!parsedDate) {
      addRowError(record, 'Data inválida. Use AAAA-MM-DD ou DD/MM/AAAA.', partial);
      continue;
    }
    if (!rawDescription) {
      addRowError(record, 'Descrição obrigatória.', partial);
      continue;
    }
    if (rawDescription.length > 200) {
      addRowError(record, 'Descrição muito longa (máximo 200 caracteres).', partial);
      continue;
    }
    const canonicalAmount = parseIntegerText(rawAmount);
    if (canonicalAmount === null) {
      addRowError(record, 'Valor inválido. Use centavos inteiros, por exemplo -12345.', partial);
      continue;
    }
    if (canonicalAmount === 0) {
      addRowError(record, 'O valor não pode ser zero.', partial);
      continue;
    }
    // No contrato, compras são negativas e estornos positivos; internamente é o inverso.
    const amountCents = -canonicalAmount;

    let installmentNumber = null;
    let installmentTotal = null;
    if (kind === 'card') {
      if ((rawParcela && !rawParcelas) || (!rawParcela && rawParcelas)) {
        addRowError(record, 'Informe "parcela" e "parcelas" juntas, ou deixe as duas vazias.', { ...partial, amountCents });
        continue;
      }
      if (rawParcela && rawParcelas) {
        const n = parseIntegerText(rawParcela);
        const total = parseIntegerText(rawParcelas);
        if (n === null || total === null) {
          addRowError(record, 'Parcela e parcelas devem ser números inteiros.', { ...partial, amountCents });
          continue;
        }
        if (total < 1 || total > 60) {
          addRowError(record, 'O total de parcelas deve ficar entre 1 e 60.', { ...partial, amountCents });
          continue;
        }
        if (n < 1 || n > total) {
          addRowError(record, 'O número da parcela deve ficar entre 1 e o total de parcelas.', { ...partial, amountCents });
          continue;
        }
        if (total === 1) {
          if (n !== 1) {
            addRowError(record, 'Parcela inválida para total 1.', { ...partial, amountCents });
            continue;
          }
        } else {
          if (amountCents <= 0) {
            addRowError(record, 'Estorno ou crédito não pode ter marcador de parcela.', { ...partial, amountCents });
            continue;
          }
          installmentNumber = n;
          installmentTotal = total;
        }
      }
    } else if (rawParcela || rawParcelas) {
      addRowError(record, 'Parcelamento só se aplica a faturas de cartão.', { ...partial, amountCents });
      continue;
    }

    let method;
    if (kind === 'card') {
      method = 'card';
    } else {
      method = normalizeForm(rawForma);
      if (!method) {
        addRowError(record, 'Forma inválida. Use debito, pix ou dinheiro.', { ...partial, amountCents });
        continue;
      }
    }

    const competenceMonth = kind === 'card' ? invoiceMonth : monthOfDate(parsedDate);
    const baseFingerprint = [
      kind,
      cardId || '',
      competenceMonth,
      parsedDate,
      normalizeText(rawDescription),
      amountCents,
      installmentNumber || 0,
      installmentTotal || 0,
    ].join('|');
    const seq = (occurrence.get(baseFingerprint) || 0) + 1;
    occurrence.set(baseFingerprint, seq);
    const fingerprint = `${baseFingerprint}#${seq}`;
    const duplicate = knownFingerprints.has(fingerprint);
    const override = getOverride(params.overrides, record.line);
    const rule = matchRule(state, rawDescription);
    let purchase = null;
    let recurring = null;
    let existingLinkedEntry = null;
    let sameMonthEntry = null;
    let plannedLinkReason = '';
    if (kind === 'card' && installmentNumber && installmentTotal) {
      purchase = findMatchingPurchase(state, {
        cardId, installmentTotal, installmentNumber, competenceMonth,
        description: rawDescription, amountCents,
      });
    }
    if (purchase) {
      existingLinkedEntry = state.entries.find((entry) =>
        entry.purchaseId === purchase.id && entry.installmentNumber === installmentNumber) || null;
      const linkKey = `${purchase.id}:${installmentNumber}`;
      if (!existingLinkedEntry && plannedPurchaseLinks.has(linkKey)) {
        plannedLinkReason = `Outra linha deste arquivo já representa a parcela ${installmentNumber}/${installmentTotal} de "${purchase.description}".`;
      } else if (!existingLinkedEntry) {
        plannedPurchaseLinks.add(linkKey);
      }
    } else {
      recurring = findMatchingRecurring(state, {
        kind, method, cardId, competenceMonth, description: rawDescription, amountCents,
        categoryId: override.categoryId || rule?.categoryId || fallbackCategory?.id || '',
      });
      if (recurring) {
        existingLinkedEntry = state.entries.find((entry) =>
          entry.recurringId === recurring.id && entry.competenceMonth === competenceMonth) || null;
        const linkKey = `${recurring.id}:${competenceMonth}`;
        if (!existingLinkedEntry && plannedRecurringLinks.has(linkKey)) {
          plannedLinkReason = `Outra linha deste arquivo já representa a recorrência "${recurring.description}" neste mês.`;
        } else if (!existingLinkedEntry) {
          plannedRecurringLinks.add(linkKey);
        }
      }
    }
    if (!purchase && !recurring) {
      const normalizedDescription = normalizeText(rawDescription);
      sameMonthEntry = state.entries.find((entry) => {
        if (entry.competenceMonth !== competenceMonth) return false;
        if (entry.amountCents !== amountCents) return false;
        if (entry.date !== parsedDate) return false;
        if ((entry.installmentNumber || null) !== (installmentNumber || null)) return false;
        if ((entry.installmentTotal || null) !== (installmentTotal || null)) return false;
        if (kind === 'card') {
          if (entry.method !== 'card' || entry.cardId !== cardId) return false;
        } else if (entry.method !== method) return false;
        const existingDescription = normalizeText(entry.description);
        if (!existingDescription || !normalizedDescription) return false;
        return existingDescription === normalizedDescription
          || (existingDescription.length >= 4 && normalizedDescription.includes(existingDescription))
          || (normalizedDescription.length >= 4 && existingDescription.includes(normalizedDescription));
      }) || null;
    }
    const categoryId = override.categoryId
      || (existingLinkedEntry ? existingLinkedEntry.categoryId : '')
      || (sameMonthEntry ? sameMonthEntry.categoryId : '')
      || (purchase ? purchase.categoryId : '')
      || (recurring ? recurring.categoryId : '')
      || rule?.categoryId
      || fallbackCategory?.id
      || state.categories[0]?.id
      || '';
    const normalized = {
      date: parsedDate,
      description: rawDescription,
      amountCents,
      competenceMonth,
      method,
      installmentNumber,
      installmentTotal,
      fingerprint,
      categoryId,
      reimbursable: false,
      debtorId: '',
    };
    if (existingLinkedEntry || sameMonthEntry) {
      const reason = existingLinkedEntry
        ? (purchase
          ? `Já lançado como parcela ${installmentNumber}/${installmentTotal} de "${purchase.description}" (mesma movimentação); será ignorado.`
          : `Já lançado como recorrência "${recurring.description}" neste mês (mesma movimentação); será ignorado.`)
        : 'Já lançado neste mês como a mesma movimentação (mesma data, descrição, valor e forma/cartão); será ignorado.';
      const existingCategoryId = existingLinkedEntry ? existingLinkedEntry.categoryId : sameMonthEntry.categoryId;
      rows.push({
        line: record.line,
        status: 'duplicate',
        reason,
        ...normalized,
        categoryId: existingCategoryId,
        action: 'Duplicado — mesma movimentação',
      });
      continue;
    }
    if (plannedLinkReason) {
      rows.push({
        line: record.line,
        status: 'duplicate',
        reason: plannedLinkReason,
        ...normalized,
        action: 'Duplicado — mesma movimentação',
      });
      continue;
    }
    if (duplicate) {
      rows.push({
        line: record.line,
        status: 'duplicate',
        reason: 'Já importado em um lote anterior; será ignorado.',
        ...normalized,
        action: 'Duplicado — ignorar',
      });
      continue;
    }
    if (!categoryId || !categoryIds.has(categoryId)) {
      addRowError(record, 'Nenhuma categoria válida disponível. Cadastre uma categoria antes de importar.', { ...partial, ...normalized });
      continue;
    }
    if (!rule && !override.categoryId && !fallbackCategory && kind === 'card') {
      // Categoria pega como primeira da lista; nenhum erro, apenas fallback determinístico.
    }
    const reimbursable = override.reimbursable === true;
    let debtorId = '';
    if (reimbursable) {
      if (amountCents <= 0) {
        addRowError(record, 'Estorno ou crédito não pode ser reembolsável.', { ...partial, ...normalized });
        continue;
      }
      debtorId = override.debtorId || '';
      if (!debtorId || !state.debtors.some((d) => d.id === debtorId)) {
        addRowError(record, 'Escolha um devedor para o lançamento reembolsável.', { ...partial, ...normalized, categoryId, reimbursable: true });
        continue;
      }
    }
    let action = '';
    if (purchase) action = `Vincula à compra "${purchase.description}" (${installmentNumber}/${installmentTotal})`;
    else if (recurring) action = `Vincula à recorrência "${recurring.description}" (${competenceMonth})`;
    rows.push({
      line: record.line,
      status: 'new',
      reason: '',
      ...normalized,
      categoryId,
      reimbursable,
      debtorId,
      purchaseId: purchase ? purchase.id : null,
      recurringId: recurring ? recurring.id : null,
      action,
    });
  }

  const duplicateCount = rows.filter((r) => r.status === 'duplicate').length;
  const newRows = rows.filter((r) => r.status === 'new');
  const summaryBase = {
    lineCount: rows.length,
    newCount: newRows.length,
    duplicateCount,
    errorCount,
    totalCents: 0,
    newRowsCount: newRows.length,
  };
  if (errorCount > 0) {
    return {
      ok: false,
      errors: [`${errorCount} linha(s) com erro impedem a importação. Corrija o arquivo ou os campos indicados.`],
      headers,
      rows,
      summary: { ...summaryBase, newRows: [] },
      nextState: null,
    };
  }
  if (newRows.length === 0) {
    return {
      ok: true,
      errors: [],
      headers,
      rows,
      summary: { ...summaryBase, newRows: [] },
      nextState: state,
    };
  }

  try {
    const next = clone(state);
    const now = ctx.now();
    const batchId = ctx.newId('batch');
    let totalCents = 0;
    const fingerprints = [];
    const importedRowLines = [];
    for (const row of rows) {
      if (row.status !== 'new') continue;
      let purchaseId = null;
      let installmentNumber = null;
      const recurringId = row.recurringId || null;
      if (kind === 'card' && row.installmentNumber) {
        const matched = row.purchaseId
          ? next.purchases.find((p) => p.id === row.purchaseId)
          : null;
        if (matched) {
          purchaseId = matched.id;
          installmentNumber = row.installmentNumber;
          if (matched.categoryId !== row.categoryId) {
            matched.categoryId = row.categoryId;
            for (const sibling of next.entries) {
              if (sibling.purchaseId === matched.id) sibling.categoryId = row.categoryId;
            }
          }
          row.action = `Vincula à compra "${matched.description}" (${row.installmentNumber}/${row.installmentTotal})`;
        } else {
          const matchKey = normalizeDescriptionForMatch(row.description);
          const existing = next.purchases.find((p) =>
            p.cardId === cardId &&
            p.installmentCount === row.installmentTotal &&
            p.matchKey === matchKey &&
            addMonths(p.firstInvoiceMonth, row.installmentNumber - 1) === row.competenceMonth &&
            !next.entries.some((e) => e.purchaseId === p.id && e.installmentNumber === row.installmentNumber),
          );
          if (existing) {
            purchaseId = existing.id;
            installmentNumber = row.installmentNumber;
            row.action = `Vincula à compra "${existing.description}" (${row.installmentNumber}/${row.installmentTotal})`;
          } else {
            const baseDescription = stripInstallmentMarker(row.description) || row.description;
            const firstInvoiceMonth = addMonths(row.competenceMonth, -(row.installmentNumber - 1));
            const afterPurchase = addPurchase(next, {
              description: baseDescription,
              installmentCount: row.installmentTotal,
              installmentAmounts: new Array(row.installmentTotal).fill(row.amountCents),
              firstInvoiceMonth,
              forecastFromMonth: addMonths(row.competenceMonth, 1),
              cardId,
              categoryId: row.categoryId,
            }, ctx);
            next.purchases = afterPurchase.purchases;
            next.events = afterPurchase.events;
            next.meta = afterPurchase.meta;
            const created = next.purchases[next.purchases.length - 1];
            purchaseId = created.id;
            installmentNumber = row.installmentNumber;
            row.action = `Cria compra parcelada "${created.description}" (${row.installmentNumber}/${row.installmentTotal})`;
          }
        }
      }
      const afterEntry = addEntry(next, {
        date: row.date,
        description: row.description,
        amountCents: row.amountCents,
        method: row.method,
        cardId: kind === 'card' ? cardId : null,
        invoiceMonth: kind === 'card' ? row.competenceMonth : null,
        categoryId: row.categoryId,
        reimbursable: row.reimbursable,
        debtorId: row.debtorId || null,
        purchaseId,
        installmentNumber,
        recurringId,
        source: 'import',
        batchId,
      }, ctx);
      const createdEntry = afterEntry.entries[afterEntry.entries.length - 1];
      // Copia as coleções alteradas por addEntry para o estado em construção.
      next.entries = afterEntry.entries;
      next.receivables = afterEntry.receivables;
      next.positions = afterEntry.positions;
      next.assets = afterEntry.assets;
      next.events = afterEntry.events;
      next.meta = afterEntry.meta;
      if (!row.action) row.action = 'Novo lançamento';
      row.entryId = createdEntry.id;
      totalCents += row.amountCents;
      fingerprints.push(row.fingerprint);
      importedRowLines.push(row.line);
    }
    next.importBatches.push({
      id: batchId,
      kind,
      fileName: typeof params.fileName === 'string' && params.fileName.trim() ? params.fileName.trim().slice(0, 120) : 'importacao.csv',
      importedAt: now,
      month: kind === 'card' ? invoiceMonth : null,
      cardId: kind === 'card' ? cardId : null,
      rowCount: newRows.length,
      totalCents,
      fingerprints,
    });
    next.meta.revision += 1;
    next.meta.updatedAt = now;
    return {
      ok: true,
      errors: [],
      headers,
      rows,
      summary: { ...summaryBase, totalCents, newRows: importedRowLines },
      nextState: next,
    };
  } catch (error) {
    return failPreview([error instanceof Error ? error.message : 'Falha ao preparar a importação.'], { headers, rows });
  }
}

/** Executa a importação: relança o preview e devolve o novo estado. */
export function importCsv(state, params, ctx) {
  const preview = previewImport(state, params, ctx);
  if (!preview.ok) throw new Error(preview.errors[0] || 'Importação inválida.');
  if (!preview.nextState) throw new Error('Não foi possível preparar a importação.');
  return { state: preview.summary.newCount > 0 ? preview.nextState : state, preview };
}
