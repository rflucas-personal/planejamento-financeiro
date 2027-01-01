// Componentes visuais reutilizáveis (strings HTML escapadas, sem DOM).
import { formatBRL } from '../core/money.js';
import { formatDateShort, monthWithCapital } from '../core/month.js';

export { formatBRL, formatDateShort, monthWithCapital };

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-7.96A5.5 5.5 0 0 0 6.7 10.5 3.75 3.75 0 0 0 7 18Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  settings: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  wallet: '<path d="M20 7H5a2 2 0 0 1 0-4h13v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15v-6"/><path d="M16 13h5v4h-5a2 2 0 0 1 0-4Z"/>',
  trendUp: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15-6l3 3M21 3v6h-6M21 12a9 9 0 0 1-15 6l-3-3M3 21v-6h6"/>',
};

export function icon(name, size = 20) {
  const body = ICONS[name] || ICONS.list;
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function chip(text, tone = 'neutral') {
  return `<span class="chip chip-${esc(tone)}">${esc(text)}</span>`;
}

export function categoryTag(name, color) {
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? color : '#68736e';
  return `<span class="category-tag"><span class="category-dot" data-category-color="${esc(safeColor)}" aria-hidden="true"></span><span>${esc(name)}</span></span>`;
}

/** Aplica as cores via CSSOM (CSP não permite style inline no HTML). */
export function paintCategoryColors(root) {
  if (!root) return;
  for (const dot of root.querySelectorAll('[data-category-color]')) {
    if (!(dot instanceof HTMLElement)) continue;
    const color = dot.getAttribute('data-category-color') || '';
    if (/^#[0-9a-fA-F]{6}$/.test(color)) dot.style.backgroundColor = color;
  }
}

export function options(items, selected = '') {
  return items
    .map((item) => {
      const value = String(item.value);
      const isSelected = value === String(selected ?? '') ? ' selected' : '';
      return `<option value="${esc(value)}"${isSelected}>${esc(item.label)}</option>`;
    })
    .join('');
}

export function categoryOptions(categories, selected = '') {
  return options(categories.map((c) => ({ value: c.id, label: `${c.name} · ${c.group}` })), selected);
}

export function monthNav(ui) {
  return `<div class="month-nav" role="group" aria-label="Navegação de mês">
    <button type="button" class="btn btn-icon btn-ghost" data-action="month-prev" aria-label="Mês anterior">${icon('chevron-left')}</button>
    <span class="month-current" aria-live="polite">${esc(monthWithCapital(ui.month))}</span>
    <button type="button" class="btn btn-icon btn-ghost" data-action="month-next" aria-label="Próximo mês">${icon('chevron-right')}</button>
    <button type="button" class="btn btn-sm" data-action="month-today">Hoje</button>
  </div>`;
}

export function pageHead({ eyebrow, title, subtitle, actions = '' }) {
  return `<header class="page-head">
    <div class="page-head-text">
      <p class="eyebrow">${esc(eyebrow)}</p>
      <h1>${esc(title)}</h1>
      ${subtitle ? `<p class="page-sub">${esc(subtitle)}</p>` : ''}
    </div>
    ${actions ? `<div class="head-actions">${actions}</div>` : ''}
  </header>`;
}

export function emptyState({ title, text, actions = '' }) {
  return `<div class="empty-state">
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${actions ? `<div class="empty-actions">${actions}</div>` : ''}
  </div>`;
}

export function sectionHead({ id = '', title, subtitle = '', action = '' }) {
  return `<div class="section-head">
    <div>
      <h2${id ? ` id="${esc(id)}"` : ''}>${esc(title)}</h2>
      ${subtitle ? `<p class="section-sub">${esc(subtitle)}</p>` : ''}
    </div>
    ${action}
  </div>`;
}

export function formatDateTime(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(dt);
}

export function signedCents(cents) {
  if (cents > 0) return `+ ${formatBRL(cents)}`;
  return formatBRL(cents);
}

function wrapperAttrs({ dataField = '', wrapperClass = '' } = {}) {
  return ` class="field${wrapperClass ? ` ${esc(wrapperClass)}` : ''}"${dataField ? ` data-field="${esc(dataField)}"` : ''}`;
}

export function fieldText(id, label, {
  value = '', type = 'text', required = false, hint = '', attrs = '',
  autofocus = false, placeholder = '', dataField = '', wrapperClass = '', disabled = false,
} = {}) {
  return `<div${wrapperAttrs({ dataField, wrapperClass })}>
    <label for="${esc(id)}">${esc(label)}</label>
    <input id="${esc(id)}" name="${esc(id)}" type="${esc(type)}" value="${esc(value)}"${required ? ' required' : ''}${disabled ? ' disabled' : ''}${placeholder ? ` placeholder="${esc(placeholder)}"` : ''}${autofocus ? ' data-autofocus' : ''}${attrs ? ` ${attrs}` : ''} autocomplete="off">
    ${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

export function fieldSelect(id, label, optionsHtml, {
  hint = '', attrs = '', required = false, autofocus = false, dataField = '', wrapperClass = '', disabled = false,
} = {}) {
  return `<div${wrapperAttrs({ dataField, wrapperClass })}>
    <label for="${esc(id)}">${esc(label)}</label>
    <select id="${esc(id)}" name="${esc(id)}"${required ? ' required' : ''}${disabled ? ' disabled' : ''}${autofocus ? ' data-autofocus' : ''}${attrs ? ` ${attrs}` : ''}>${optionsHtml}</select>
    ${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

export function fieldTextarea(id, label, {
  value = '', rows = 3, placeholder = '', hint = '', required = false, autofocus = false,
  dataField = '', wrapperClass = '', attrs = '',
} = {}) {
  return `<div${wrapperAttrs({ dataField, wrapperClass })}>
    <label for="${esc(id)}">${esc(label)}</label>
    <textarea id="${esc(id)}" name="${esc(id)}" rows="${esc(rows)}"${required ? ' required' : ''}${autofocus ? ' data-autofocus' : ''}${placeholder ? ` placeholder="${esc(placeholder)}"` : ''}${attrs ? ` ${attrs}` : ''}>${esc(value)}</textarea>
    ${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

export function fieldCheckbox(id, label, { checked = false, hint = '', dataField = '', wrapperClass = '' } = {}) {
  return `<div${wrapperAttrs({ dataField, wrapperClass: `field-check${wrapperClass ? ` ${wrapperClass}` : ''}` })}>
    <label class="check-label" for="${esc(id)}">
      <input id="${esc(id)}" name="${esc(id)}" type="checkbox"${checked ? ' checked' : ''}>
      <span>${esc(label)}</span>
    </label>
    ${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

export function placeholderOption(label) {
  return `<option value="">${esc(label)}</option>`;
}
