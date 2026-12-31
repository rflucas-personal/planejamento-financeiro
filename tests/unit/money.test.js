import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBRL, formatAmountInput, parseAmountToCents, sumCents, allocateProportional } from '../../app/js/core/money.js';

test('formata centavos em reais brasileiros', () => {
  assert.equal(formatBRL(0), 'R$ 0,00');
  assert.equal(formatBRL(5), 'R$ 0,05');
  assert.equal(formatBRL(123456), 'R$ 1.234,56');
  assert.equal(formatBRL(-1050), '-R$ 10,50');
  assert.equal(formatBRL(100000000), 'R$ 1.000.000,00');
  assert.equal(formatAmountInput(123456), '1234,56');
  assert.equal(formatAmountInput(-5), '-0,05');
});

test('converte valores digitados em centavos sem float', () => {
  assert.equal(parseAmountToCents('1.234,56'), 123456);
  assert.equal(parseAmountToCents('1234,56'), 123456);
  assert.equal(parseAmountToCents('1234.56'), 123456);
  assert.equal(parseAmountToCents('1.234'), 123400);
  assert.equal(parseAmountToCents('12.34'), 1234);
  assert.equal(parseAmountToCents('0,05'), 5);
  assert.equal(parseAmountToCents('R$ 1.000,00'), 100000);
  assert.equal(parseAmountToCents('-45,90'), -4590);
  assert.equal(parseAmountToCents('1.234.567,89'), 123456789);
  assert.equal(parseAmountToCents('0.10'), 10);
  assert.equal(parseAmountToCents(''), null);
  assert.equal(parseAmountToCents('abc'), null);
  assert.equal(parseAmountToCents('12,345'), null);
  assert.equal(parseAmountToCents('1,2,3'), null);
  assert.equal(parseAmountToCents('1.2.3'), null);
  assert.equal(parseAmountToCents('R$'), null);
  assert.equal(parseAmountToCents(null), null);
});

test('soma centavos inteiros e rejeita não inteiros', () => {
  assert.equal(sumCents([100, 250, -50]), 300);
  assert.equal(sumCents([]), 0);
  assert.throws(() => sumCents([1.5]), /inteiro/);
  assert.throws(() => sumCents(['10']), /inteiro/);
});

test('rateio proporcional pelo maior resto conserva o total', () => {
  assert.deepEqual(allocateProportional(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocateProportional(10, [1, 1, 1]), [4, 3, 3]);
  assert.deepEqual(allocateProportional(9990, [1, 1, 1, 1, 1, 1]), [1665, 1665, 1665, 1665, 1665, 1665]);
  assert.deepEqual(allocateProportional(10000, [1, 1, 1]), [3334, 3333, 3333]);
  assert.deepEqual(allocateProportional(100, [3, 1]), [75, 25]);
  assert.deepEqual(allocateProportional(101, [3, 1]), [76, 25]);
  assert.deepEqual(allocateProportional(40000, [10000, 20000]), [13333, 26667]);
  assert.deepEqual(allocateProportional(5, [0, 1]), [0, 5]);
  assert.deepEqual(allocateProportional(0, [5, 5]), [0, 0]);
  const negative = allocateProportional(-100, [1, 1, 1]);
  assert.deepEqual(negative, [-34, -33, -33]);
  assert.equal(negative.reduce((a, b) => a + b, 0), -100);
  assert.deepEqual(allocateProportional(100, [1, 2, 3, 4]), (() => {
    const parts = [10, 20, 30, 40];
    return parts;
  })());
  assert.deepEqual(allocateProportional(7, [1, 1, 1, 1]), [2, 2, 2, 1]);
  assert.throws(() => allocateProportional(10, [0, 0]), /zerados/);
  assert.throws(() => allocateProportional(10, []), /sem pesos/);
  assert.throws(() => allocateProportional(10, [1, -1]), /negativo/);
});

test('arredondamento de parcelas usa centavos inteiros e soma exata', () => {
  for (const total of [1, 999, 10000, 123457, 360000]) {
    for (const n of [2, 3, 6, 7, 10, 12, 60]) {
      const parts = allocateProportional(total, new Array(n).fill(1));
      assert.equal(parts.length, n);
      assert.equal(parts.reduce((a, b) => a + b, 0), total);
      assert.ok(parts.every((p) => Number.isInteger(p) && p >= 0));
      assert.ok(Math.max(...parts) - Math.min(...parts) <= 1);
    }
  }
});
