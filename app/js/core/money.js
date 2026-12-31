// Dinheiro sempre em centavos inteiros. Este módulo é puro e não usa DOM.

/** Formata centavos como moeda brasileira. Não usar o resultado em cálculos. */
export function formatBRL(cents) {
  assertInt(cents, 'Valor');
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const reais = Math.floor(abs / 100);
  const centavos = String(abs % 100).padStart(2, '0');
  const milhares = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}R$ ${milhares},${centavos}`;
}

/** Formata centavos sem símbolo, útil para campos de formulário. */
export function formatAmountInput(cents) {
  assertInt(cents, 'Valor');
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const reais = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '');
  const centavos = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${reais},${centavos}`;
}

/**
 * Converte texto digitado (pt-BR ou formato simples) para centavos inteiros.
 * Retorna null se não for um valor monetário válido.
 */
export function parseAmountToCents(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    input = String(input);
  }
  if (typeof input !== 'string') return null;
  let text = input
    .replace(/\u00a0/g, ' ')
    .replace(/\s/g, '')
    .replace(/^R\$/i, '');
  if (!text) return null;
  let negative = false;
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }
  if (!text || !/^[0-9.,]+$/.test(text)) return null;
  if (!/[0-9]/.test(text)) return null;

  let normalized;
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const thousandsSep = decimalSep === ',' ? '.' : ',';
    const parts = text.split(thousandsSep);
    // Remove separadores de milhar apenas antes da parte decimal.
    text = parts.join('');
    const idx = text.lastIndexOf(decimalSep);
    if (idx !== -1) {
      const integerPart = text.slice(0, idx);
      const decimalPart = text.slice(idx + 1);
      normalized = `${integerPart}.${decimalPart}`;
    } else {
      normalized = text;
    }
  } else if (lastComma !== -1) {
    const parts = text.split(',');
    if (parts.length > 2) return null;
    normalized = `${parts[0]}.${parts[1] ?? ''}`;
  } else if (lastDot !== -1) {
    const parts = text.split('.');
    if (parts.length > 2) {
      // Vários pontos: só podem ser separadores de milhar.
      if (!/^\d{1,3}(\.\d{3})+$/.test(text)) return null;
      normalized = parts.join('');
    } else {
      const [left, right] = parts;
      if (right.length === 3 && left.length >= 1) {
        // "1.234" é milhar em pt-BR; "12.345" também.
        normalized = `${left}${right}`;
      } else {
        normalized = `${left}.${right}`;
      }
    }
  } else {
    normalized = text;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, frac = ''] = normalized.split('.');
  const reais = Number(whole);
  if (!Number.isSafeInteger(reais) || reais > 9_000_000_000_000) return null;
  const centavos = Number(frac.padEnd(2, '0'));
  const total = reais * 100 + centavos;
  if (!Number.isSafeInteger(total)) return null;
  return negative ? -total : total;
}

/** Soma centavos inteiros de uma lista. */
export function sumCents(values) {
  let total = 0;
  for (const value of values) {
    assertInt(value, 'Valor');
    total += value;
    if (!Number.isSafeInteger(total)) throw new Error('Soma de valores excede o limite seguro.');
  }
  return total;
}

/**
 * Rateio proporcional pelo método do maior resto.
 * A soma do resultado é sempre exatamente totalCents. Empates são resolvidos
 * pela ordem original (índice menor recebe o centavo restante).
 * @param {number} totalCents
 * @param {number[]} weights inteiros não negativos
 * @returns {number[]}
 */
export function allocateProportional(totalCents, weights) {
  assertInt(totalCents, 'Total');
  if (!Array.isArray(weights)) throw new Error('Pesos inválidos.');
  const n = weights.length;
  if (n === 0) {
    if (totalCents === 0) return [];
    throw new Error('Não é possível ratear um valor sem pesos.');
  }
  for (const w of weights) {
    assertInt(w, 'Peso');
    if (w < 0) throw new Error('Peso não pode ser negativo.');
  }
  if (totalCents === 0) return new Array(n).fill(0);
  const sumWeights = weights.reduce((a, b) => a + b, 0);
  if (sumWeights === 0) throw new Error('Não é possível ratear um valor com pesos zerados.');

  const negative = totalCents < 0;
  const absTotal = Math.abs(totalCents);
  const bigTotal = BigInt(absTotal);
  const bigSum = BigInt(sumWeights);
  const parts = weights.map((w, index) => {
    const product = bigTotal * BigInt(w);
    return {
      index,
      base: Number(product / bigSum),
      remainder: product % bigSum,
    };
  });
  let distributed = parts.reduce((acc, part) => acc + part.base, 0);
  let remaining = absTotal - distributed;
  const order = [...parts].sort((a, b) => {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  });
  for (let i = 0; i < order.length && remaining > 0; i++) {
    order[i].base += 1;
    remaining -= 1;
  }
  // O maior resto garante que remaining < n; este laço é só uma salvaguarda.
  let cursor = 0;
  while (remaining > 0) {
    order[cursor % order.length].base += 1;
    remaining -= 1;
    cursor += 1;
  }
  const result = new Array(n).fill(0).map((_, index) => parts[index].base);
  return negative ? result.map((v) => -v) : result;
}

export function assertInt(value, label = 'Valor') {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new Error(`${label} deve ser um número inteiro de centavos.`);
  }
  return value;
}
