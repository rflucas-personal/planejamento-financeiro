// Meses, datas e rótulos em pt-BR. Puro: nunca lê o relógio.

const MONTH_NAMES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export function isValidMonth(month) {
  return typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function assertMonth(month, label = 'Mês') {
  if (!isValidMonth(month)) throw new Error(`${label} inválido. Use o formato AAAA-MM.`);
  return month;
}

export function monthParts(month) {
  assertMonth(month);
  return { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) };
}

export function addMonths(month, delta) {
  assertMonth(month);
  if (!Number.isInteger(delta)) throw new Error('Deslocamento de meses inválido.');
  const { year, month: m } = monthParts(month);
  const index = year * 12 + (m - 1) + delta;
  const newYear = Math.floor(index / 12);
  const newMonth = (index % 12) + 1;
  if (newYear < 1000 || newYear > 9999) throw new Error('Mês fora do intervalo suportado.');
  return `${String(newYear).padStart(4, '0')}-${String(newMonth).padStart(2, '0')}`;
}

export function monthDiff(fromMonth, toMonth) {
  assertMonth(fromMonth);
  assertMonth(toMonth);
  const a = monthParts(fromMonth);
  const b = monthParts(toMonth);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

export function monthRange(startMonth, count) {
  assertMonth(startMonth);
  if (!Number.isInteger(count) || count < 0) throw new Error('Quantidade de meses inválida.');
  return Array.from({ length: count }, (_, i) => addMonths(startMonth, i));
}

export function monthLabel(month) {
  const { year, month: m } = monthParts(month);
  return `${MONTH_NAMES[m - 1]} de ${year}`;
}

export function monthShortLabel(month) {
  const { year, month: m } = monthParts(month);
  return `${MONTH_SHORT[m - 1]}/${year}`;
}

export function monthWithCapital(month) {
  const label = monthLabel(month);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function isValidDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export function assertDate(date, label = 'Data') {
  if (!isValidDate(date)) throw new Error(`${label} inválida. Use o formato AAAA-MM-DD.`);
  return date;
}

/** Aceita AAAA-MM-DD ou DD/MM/AAAA e devolve AAAA-MM-DD, ou null. */
export function parseDateFlexible(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (isValidDate(text)) return text;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const date = `${match[3]}-${String(Number(match[2])).padStart(2, '0')}-${String(Number(match[1])).padStart(2, '0')}`;
  return isValidDate(date) ? date : null;
}

export function monthOfDate(date) {
  assertDate(date);
  return date.slice(0, 7);
}

export function dateInMonth(month, day = 1) {
  assertMonth(month);
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error('Dia inválido.');
  const date = `${month}-${String(day).padStart(2, '0')}`;
  if (!isValidDate(date)) throw new Error('Dia não existe neste mês.');
  return date;
}

export function lastDayOfMonth(month) {
  const { year, month: m } = monthParts(month);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

export function endOfMonthDate(month) {
  return dateInMonth(month, lastDayOfMonth(month));
}

export function formatDateShort(date) {
  if (!isValidDate(date)) return '—';
  const day = Number(date.slice(8, 10));
  const month = Number(date.slice(5, 7));
  const year = date.slice(0, 4);
  return `${String(day).padStart(2, '0')} ${MONTH_SHORT[month - 1]} ${year}`;
}

export function formatDateLong(date) {
  if (!isValidDate(date)) return '—';
  const dt = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))));
  return `${WEEKDAYS[dt.getUTCDay()]}, ${Number(date.slice(8, 10))} de ${MONTH_NAMES[Number(date.slice(5, 7)) - 1]} de ${date.slice(0, 4)}`;
}

/** Converte um instante ISO em data local AAAA-MM-DD (usado só na borda). */
export function localDateFromInstant(iso) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) throw new Error('Instante inválido.');
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function localMonthFromInstant(iso) {
  return localDateFromInstant(iso).slice(0, 7);
}
