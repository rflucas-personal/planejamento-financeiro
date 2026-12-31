// Tela Importar: CSV canônico de fatura de cartão e de débito/PIX/dinheiro.
import { previewImport } from '../core/import.js';
import { PAYMENT_METHODS, METHOD_LABELS } from '../core/model.js';
import { formatDateShort, monthShortLabel } from '../core/month.js';
import {
  esc, formatBRL, chip, icon, pageHead, sectionHead, categoryOptions, options, placeholderOption,
} from './components.js';

export function importParamsFromDraft(draft) {
  return {
    kind: draft.kind,
    text: draft.text,
    fileName: draft.fileName,
    month: draft.month,
    cardId: draft.cardId,
    defaultCategoryId: draft.defaultCategoryId,
    overrides: draft.overrides,
  };
}

function rowContent(row, state) {
  const categoryName = state.categories.find((c) => c.id === row.categoryId)?.name;
  const editable = row.status === 'new' || (row.status === 'error' && row.categoryId && row.amountCents > 0);
  const amount = row.amountCents === null || row.amountCents === undefined ? '—' : formatBRL(row.amountCents);
  const meta = row.date
    ? `${formatDateShort(row.date)}${row.competenceMonth ? ` · ${monthShortLabel(row.competenceMonth)}` : ''} · ${amount}`
    : amount;
  const isEstorno = typeof row.amountCents === 'number' && row.amountCents < 0;

  let categoryCell;
  if (editable) {
    categoryCell = `<select class="table-select" aria-label="Categoria da linha ${row.line}" data-import-line="${row.line}" data-import-field="categoryId">${categoryOptions(state.categories, row.categoryId)}</select>`;
  } else {
    categoryCell = esc(categoryName || '—');
  }

  let reimbursableCell = '—';
  if (editable) {
    const checkbox = `<label class="check-inline"><input type="checkbox" data-import-line="${row.line}" data-import-field="reimbursable"${row.reimbursable ? ' checked' : ''}${isEstorno ? ' disabled' : ''}><span>Reembolsável</span></label>`;
    if (isEstorno) {
      reimbursableCell = checkbox;
    } else if (row.reimbursable) {
      const debtorOptions = placeholderOption('Escolha o devedor')
        + options(state.debtors.map((d) => ({ value: d.id, label: d.name })), row.debtorId);
      reimbursableCell = `${checkbox}<select class="table-select" aria-label="Devedor da linha ${row.line}" data-import-line="${row.line}" data-import-field="debtorId">${debtorOptions}</select>${state.debtors.length === 0 ? '<p class="field-hint">Cadastre um devedor em Ajustes.</p>' : ''}`;
    } else {
      reimbursableCell = checkbox;
    }
  }

  let statusCell;
  if (row.status === 'new') {
    statusCell = `${chip('Novo', 'green')}${row.action ? `<p class="help">${esc(row.action)}</p>` : ''}`;
  } else if (row.status === 'duplicate') {
    statusCell = `${chip('Duplicado', 'amber')}<p class="help">${esc(row.reason)}</p>`;
  } else {
    statusCell = `${chip('Erro', 'red')}<p class="help text-red">${esc(row.reason)}</p>`;
  }

  return {
    categoryCell,
    reimbursableCell,
    statusCell,
    description: `<div class="cell-main"><strong>${esc(row.description || '(sem descrição)')}</strong><div class="cell-notes"><span>${esc(meta)}</span></div></div>`,
  };
}

function previewSection(state, draft, ctx) {
  if (!draft.previewed) return '';
  const preview = previewImport(state, importParamsFromDraft(draft), ctx);
  const errorsBlock = preview.errors.length
    ? `<div class="alert alert-error" role="alert"><strong>Não foi possível importar:</strong><ul>${preview.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`
    : '';
  const summary = `<div class="import-summary" data-testid="import-summary">
    <div><span class="summary-label">Novas</span><strong>${preview.summary.newCount}</strong></div>
    <div><span class="summary-label">Duplicadas</span><strong>${preview.summary.duplicateCount}</strong></div>
    <div><span class="summary-label">Com erro</span><strong class="${preview.summary.errorCount > 0 ? 'text-red' : ''}">${preview.summary.errorCount}</strong></div>
    <div><span class="summary-label">Total novo</span><strong>${esc(formatBRL(preview.summary.totalCents))}</strong></div>
  </div>`;

  const rowsHtml = preview.rows.map((row) => {
    const content = rowContent(row, state);
    return `<tr>
      <td data-label="Linha">${row.line}</td>
      <td data-label="Lançamento">${content.description}</td>
      <td data-label="Categoria">${content.categoryCell}</td>
      <td data-label="Reembolsável">${content.reimbursableCell}</td>
      <td data-label="Situação">${content.statusCell}</td>
    </tr>`;
  }).join('');

  const tableHtml = preview.rows.length
    ? `<div class="card table-card">
        <div class="table-wrap">
          <table class="data-table responsive-table import-table">
            <thead><tr>
              <th scope="col">Linha</th><th scope="col">Lançamento</th><th scope="col">Categoria</th>
              <th scope="col">Reembolsável</th><th scope="col">Situação</th>
            </tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <p class="table-note">Ajuste categoria, reembolsável e devedor diretamente nas linhas novas. Linhas duplicadas são ignoradas e não entram de novo.</p>
      </div>`
    : '';

  let confirmArea;
  if (preview.ok && preview.summary.newCount > 0) {
    confirmArea = `<div class="confirm-bar">
      <p><strong>${preview.summary.newCount} lançamento(s) novo(s)</strong> serão gravados. Duplicados ficam de fora.</p>
      <button type="button" class="btn btn-primary" data-action="import-confirm" data-testid="import-confirm">${icon('check', 18)} Importar ${preview.summary.newCount} lançamento(s)</button>
    </div>`;
  } else if (preview.ok) {
    confirmArea = '<p class="notice" data-testid="import-nothing-new">Nada novo para importar: todas as linhas já foram importadas antes.</p>';
  } else {
    confirmArea = '<p class="form-error" role="alert">Corrija as linhas com erro e gere a pré-visualização novamente. Nenhum dado foi gravado.</p>';
  }

  return `<section class="section" aria-labelledby="preview-title" data-testid="import-preview">
    ${sectionHead({ id: 'preview-title', title: 'Pré-visualização', subtitle: 'Revise antes de confirmar. Nada foi gravado ainda.' })}
    ${errorsBlock}
    ${summary}
    ${tableHtml}
    ${confirmArea}
  </section>`;
}

export function renderImport(state, ui, ctx) {
  const draft = ui.importDraft;
  const kind = draft.kind;
  const cardsOptions = placeholderOption(state.cards.length ? 'Escolha o cartão' : 'Nenhum cartão cadastrado')
    + options(state.cards.map((c) => ({ value: c.id, label: c.name })), draft.cardId);
  const categoryList = state.categories.map((c) => ({ value: c.id, label: `${c.name} · ${c.group}` }));

  const head = pageHead({
    eyebrow: 'Importar',
    title: 'Importar faturas e gastos',
    subtitle: 'Traga um CSV canônico de fatura de cartão ou de débito, PIX e dinheiro. O arquivo é lido no seu navegador; nada é enviado a lugar algum.',
  });

  const kindSwitch = `<div class="segmented" role="group" aria-label="Tipo de importação">
    <button type="button" class="segmented-btn${kind === 'card' ? ' active' : ''}" data-action="import-kind" data-kind="card" aria-pressed="${kind === 'card'}">Fatura de cartão</button>
    <button type="button" class="segmented-btn${kind === 'cash' ? ' active' : ''}" data-action="import-kind" data-kind="cash" aria-pressed="${kind === 'cash'}">Débito, PIX ou dinheiro</button>
  </div>`;

  const cardFields = kind === 'card'
    ? `<div class="form-grid">
        <div class="field">
          <label for="import-card">Cartão</label>
          <select id="import-card" name="import-card">${cardsOptions}</select>
          ${state.cards.length === 0 ? '<p class="field-hint">Cadastre um cartão em <a href="#/ajustes">Ajustes</a> antes de importar faturas.</p>' : ''}
        </div>
        <div class="field">
          <label for="import-month">Mês de vencimento da fatura</label>
          <input id="import-month" name="import-month" type="month" value="${esc(draft.month)}">
          <p class="field-hint">Competência do cartão: todos os lançamentos entram neste mês.</p>
        </div>
      </div>`
    : `<div class="form-grid">
        <div class="field">
          <label for="import-default-category">Categoria padrão</label>
          <select id="import-default-category" name="import-default-category">${options(categoryList, draft.defaultCategoryId)}</select>
          <p class="field-hint">Usada quando nenhuma regra corresponder à descrição.</p>
        </div>
      </div>`;

  const form = `<form id="import-form" class="card form-card" novalidate>
    ${kindSwitch}
    <div class="field">
      <label for="import-file">Arquivo CSV</label>
      <input id="import-file" name="import-file" type="file" accept=".csv,text/csv">
      <p class="field-hint">Opcional se você colar o conteúdo abaixo. O arquivo não é enviado a servidor algum.</p>
      ${draft.fileName ? `<p class="file-meta" data-testid="import-file-name">Arquivo selecionado: <strong>${esc(draft.fileName)}</strong></p>` : ''}
    </div>
    <div class="field">
      <label for="import-text">Conteúdo CSV</label>
      <textarea id="import-text" name="import-text" rows="7" spellcheck="false" class="mono" placeholder="data,descricao,valor_centavos&#10;2026-08-03,Supermercado Exemplo,-18450">${esc(draft.text)}</textarea>
      <p class="field-hint">Valores em centavos inteiros: <code>-12345</code> é gasto de R$ 123,45; <code>4500</code> é estorno de R$ 45,00. Datas em AAAA-MM-DD ou DD/MM/AAAA.</p>
    </div>
    ${cardFields}
    <div class="form-actions">
      <button type="submit" class="btn btn-primary">Pré-visualizar</button>
      <button type="button" class="btn btn-ghost" data-action="import-clear">Limpar</button>
      <button type="button" class="btn btn-ghost" data-action="import-template">Baixar modelo CSV</button>
    </div>
  </form>`;

  const kindLabel = kind === 'card' ? 'fatura de cartão' : 'débito, PIX ou dinheiro';
  const previewHtml = previewSection(state, draft, ctx);

  const sample = kind === 'card'
    ? `data,descricao,valor_centavos,parcela,parcelas
2026-08-03,Supermercado Exemplo,-18450,,
2026-07-12,Loja Exemplo 02/06,-9990,2,6
2026-08-08,Estorno Loja Exemplo,4500,,`
    : `data,descricao,valor_centavos,forma
2026-08-05,Padaria Exemplo,-2450,pix
2026-08-06,Táxi Exemplo,-3800,dinheiro
2026-08-07,Devolução Exemplo,500,debito`;

  const help = `<section class="section" aria-labelledby="help-title">
    ${sectionHead({ id: 'help-title', title: 'Formato do CSV', subtitle: `Colunas esperadas para ${kindLabel}.` })}
    <div class="card form-card">
      <pre class="csv-sample" data-testid="csv-sample">${esc(sample)}</pre>
      <p class="help">Cabeçalho na primeira linha, separador vírgula ou ponto e vírgula, codificação UTF-8. Para faturas, <code>parcela</code> e <code>parcelas</code> são preenchidas juntas apenas em compras parceladas. Não inclua pagamento de fatura anterior, saldo ou limite.</p>
      <p class="help">Tem um print ou PDF? Use as skills <code>importar-fatura</code> e <code>importar-debitos</code> (ou os prompts em <code>prompts/</code>) com um agente para converter em CSV. Revise o relatório e importe aqui; a classificação final acontece nesta pré-visualização.</p>
    </div>
  </section>`;

  return `${head}
    <section class="section" aria-labelledby="source-title">
      ${sectionHead({ id: 'source-title', title: 'Dados da importação', subtitle: 'Escolha o tipo, informe os dados e gere a pré-visualização antes de gravar.' })}
      ${form}
    </section>
    ${previewHtml}
    ${help}`;
}
