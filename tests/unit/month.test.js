import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidMonth, addMonths, monthDiff, monthRange, monthLabel, monthShortLabel,
  isValidDate, parseDateFlexible, monthOfDate, dateInMonth, formatDateShort,
  localDateFromInstant,
} from '../../app/js/core/month.js';

test('mês válido, navegação e rótulos', () => {
  assert.equal(isValidMonth('2026-08'), true);
  assert.equal(isValidMonth('2026-13'), false);
  assert.equal(isValidMonth('2026-8'), false);
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(addMonths('2026-08', -18), '2025-02');
  assert.equal(monthDiff('2026-08', '2027-02'), 6);
  assert.deepEqual(monthRange('2026-11', 4), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(monthLabel('2026-08'), 'agosto de 2026');
  assert.equal(monthShortLabel('2026-03'), 'mar/2026');
  assert.throws(() => addMonths('2026-13', 1), /inválido/);
});

test('datas válidas, bissexto e formatos', () => {
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2026-02-29'), false);
  assert.equal(isValidDate('2026-04-31'), false);
  assert.equal(isValidDate('2026-8-1'), false);
  assert.equal(parseDateFlexible('21/08/2026'), '2026-08-21');
  assert.equal(parseDateFlexible('5/3/2026'), '2026-03-05');
  assert.equal(parseDateFlexible('31/02/2026'), null);
  assert.equal(parseDateFlexible('2026-08-21'), '2026-08-21');
  assert.equal(monthOfDate('2026-08-21'), '2026-08');
  assert.equal(dateInMonth('2026-08', 21), '2026-08-21');
  assert.throws(() => dateInMonth('2026-02', 30), /não existe/);
  assert.equal(formatDateShort('2026-08-21'), '21 ago 2026');
  assert.equal(localDateFromInstant('2026-08-21T10:00:00.000Z').length, 10);
});
