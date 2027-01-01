// Bootstrap, store, rotas hash, eventos e diálogos do aplicativo.
// A interface apenas coleta dados e chama comandos puros do núcleo.
import {
  createEmptyState, summarizeState, validateStateDoc, clone,
} from './core/model.js';
import {
  loadState, saveState, saveSnapshot, loadCloudRecord, saveCloudRecord, deleteCloudRecord,
} from './storage.js';
import { CloudSyncManager } from './cloud/manager.js';
import { hasOAuthCallback } from './cloud/oauth.js';
import { createDemoState } from './core/demo.js';
import {
  addMonths, isValidMonth, localMonthFromInstant, localDateFromInstant, monthWithCapital,
} from './core/month.js';
import { decryptBackup } from './core/backup.js';
import { importCsv } from './core/import.js';
import {
  updateEntry, removeEntry, removePurchase, removeRecurring, setRecurringActive, skipAutoOccurrence,
  removeCategory, removeCard, removeDebtor, removeRule, removeReceivedIncome,
} from './core/planning.js';
import { readInlineEntryParams } from './ui/inline-entry.js';
import { removeGoal, removeAsset } from './core/wealth.js';
import { renderMonth } from './ui/month.js';
import { renderEntries } from './ui/entries.js';
import { renderImport, importParamsFromDraft } from './ui/import.js';
import { renderCommitments } from './ui/commitments.js';
import { renderWealth } from './ui/wealth.js';
import { renderSettings } from './ui/settings.js';
import {
  confirmAction, openIncomeDialog, openBudgetsDialog, openContributionsPlanDialog,
  openEntryDialog, openSettleDialog, openPurchaseDialog, openRecurringDialog,
  openGoalDialog, openAssetDialog, openContributeDialog, openReallocateDialog,
  openUpdateBalanceDialog, openWithdrawDialog, openExportBackupDialog,
  openCategoryDialog, openCardDialog, openDebtorDialog, openRuleDialog,
  openReceivedIncomeDialog, openConfirmMonthDialog, openMonthStrategyDialog,
  openCloudVaultDialog,
} from './ui/forms.js';
import { esc, formatBRL, formatDateTime, paintCategoryColors } from './ui/components.js';

const ROUTES = ['mes', 'lancamentos', 'importar', 'compromissos', 'reservas', 'ajustes'];
const ROUTE_TITLES = {
  mes: 'Mês',
  lancamentos: 'Lançamentos',
  importar: 'Importar',
  compromissos: 'Compromissos',
  reservas: 'Reservas',
  ajustes: 'Ajustes',
};
const MONTH_STORAGE_KEY = 'planejamento-financeiro:month';
const EMPTY_ENTRIES_FILTER = {
  query: '',
  month: 'all',
  categoryId: 'all',
  cardId: 'all',
  method: 'all',
  reimbursable: 'all',
  direction: 'all',
  debtorId: 'all',
};
const EMPTY_MONTH_MOVEMENTS_FILTER = {
  date: '',
  query: '',
  categoryId: 'all',
  form: 'all',
  kind: 'all',
};

const els = {
  view: /** @type {HTMLElement} */ (document.getElementById('view')),
  dialog: /** @type {HTMLDialogElement} */ (document.getElementById('app-dialog')),
  dialogForm: /** @type {HTMLFormElement} */ (document.getElementById('dialog-form')),
  dialogTitle: /** @type {HTMLElement} */ (document.getElementById('dialog-title')),
  dialogDesc: /** @type {HTMLElement} */ (document.getElementById('dialog-desc')),
  dialogBody: /** @type {HTMLElement} */ (document.getElementById('dialog-body')),
  dialogError: /** @type {HTMLElement} */ (document.getElementById('dialog-error')),
  dialogSubmit: /** @type {HTMLButtonElement} */ (document.getElementById('dialog-submit')),
  dialogCancel: /** @type {HTMLButtonElement} */ (document.getElementById('dialog-cancel')),
  toastRegion: /** @type {HTMLElement} */ (document.getElementById('toast-region')),
  syncBanner: /** @type {HTMLElement} */ (document.getElementById('sync-banner')),
  saveStatus: /** @type {HTMLElement} */ (document.getElementById('save-status')),
};

const tabId = (() => {
  try {
    return crypto.randomUUID();
  } catch {
    return `tab-${Math.random().toString(36).slice(2)}`;
  }
})();

function newId(prefix = 'id') {
  try {
    return `${prefix}_${crypto.randomUUID()}`;
  } catch {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

const ctx = {
  newId,
  now: () => new Date().toISOString(),
};

function readSessionMonth() {
  try {
    const stored = sessionStorage.getItem(MONTH_STORAGE_KEY);
    if (stored && isValidMonth(stored)) return stored;
  } catch {
    // ignora sessão indisponível
  }
  return localMonthFromInstant(ctx.now());
}

function writeSessionMonth(month) {
  try {
    sessionStorage.setItem(MONTH_STORAGE_KEY, month);
  } catch {
    // ignora
  }
}

function routeFromHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
  return ROUTES.includes(raw) ? raw : 'mes';
}

const app = {
  state: createEmptyState(ctx.now()),
  ui: {
    route: routeFromHash(),
    month: readSessionMonth(),
    entriesFilter: { ...EMPTY_ENTRIES_FILTER },
    monthMovementsFilter: { ...EMPTY_MONTH_MOVEMENTS_FILTER },
    monthMovementsSort: { key: 'date', dir: 'desc' },
    purchaseGroupByCategory: false,
    inlineEditEntryId: null,
    importDraft: {
      kind: 'card',
      text: '',
      fileName: '',
      month: readSessionMonth(),
      cardId: '',
      defaultCategoryId: '',
      overrides: {},
      previewed: false,
    },
    restore: null,
    restoreError: '',
  },
  ctx,
  cloud: null,
  commit,
  toast,
  download,
  navigate,
  openDialog,
};

// ------------------------------------------------------------------ persistência

let saveChain = Promise.resolve();
let channel = null;
let pendingSync = false;

function setSaveStatus(text) {
  if (els.saveStatus) els.saveStatus.textContent = text;
}

function persist() {
  const snapshot = app.state;
  setSaveStatus('Salvando…');
  saveChain = saveChain.then(async () => {
    try {
      await saveState(snapshot);
      setSaveStatus('Salvo');
      if (channel) {
        try {
          channel.postMessage({ type: 'state-saved', revision: snapshot.meta.revision, source: tabId });
        } catch {
          // ignora canal fechado
        }
      }
    } catch (error) {
      setSaveStatus('Falha ao salvar');
      toast(error instanceof Error ? error.message : 'Não foi possível salvar neste navegador.', 'error', 7000);
    }
  });
  return saveChain;
}

/** Substitui o estado, redesenha a tela, grava localmente e mostra um aviso. */
function commit(next, message = '') {
  if (!next) throw new Error('Nenhum estado para salvar.');
  app.state = next;
  uiAfterStateChange();
  render();
  persist();
  app.cloud?.markDirty();
  if (message) toast(message, 'success');
}

function uiAfterStateChange() {
  // Mantém o rascunho de importação coerente com cadastros que podem ter mudado.
  const draft = app.ui.importDraft;
  if (draft.cardId && !app.state.cards.some((c) => c.id === draft.cardId)) {
    draft.cardId = '';
    draft.previewed = false;
    draft.overrides = {};
  }
  if (draft.defaultCategoryId && !app.state.categories.some((c) => c.id === draft.defaultCategoryId)) {
    draft.defaultCategoryId = '';
    draft.previewed = false;
    draft.overrides = {};
  }
  if (!draft.defaultCategoryId && app.state.categories.length) {
    draft.defaultCategoryId = app.state.categories[0].id;
  }
  if (!draft.cardId && app.state.cards.length) {
    draft.cardId = app.state.cards[0].id;
  }
  if (app.ui.restore && app.ui.restore.state === app.state) {
    // O estado restaurado deixou de ser uma pré-visualização.
    app.ui.restore = null;
  }
}

// ------------------------------------------------------------------ renderização

let lastRenderedRoute = null;

function render() {
  const route = app.ui.route;
  let html = '';
  if (route === 'mes') html = renderMonth(app.state, app.ui);
  else if (route === 'lancamentos') html = renderEntries(app.state, app.ui);
  else if (route === 'importar') html = renderImport(app.state, app.ui, ctx);
  else if (route === 'compromissos') html = renderCommitments(app.state, app.ui);
  else if (route === 'reservas') html = renderWealth(app.state, app.ui);
  else if (route === 'ajustes') html = renderSettings(app.state, app.ui, app.cloud ? app.cloud.getViewState() : null);
  else html = renderMonth(app.state, app.ui);

  els.view.innerHTML = html;
  paintCategoryColors(els.view);
  els.view.dataset.route = route;
  document.title = `${ROUTE_TITLES[route] || 'Mês'} — Planejamento Financeiro`;
  updateNav();
  if (lastRenderedRoute !== route) {
    lastRenderedRoute = route;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }
}

function updateNav() {
  const route = app.ui.route;
  document.querySelectorAll('[data-route]').forEach((link) => {
    const active = link.getAttribute('data-route') === route;
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function navigate(route) {
  const safe = ROUTES.includes(route) ? route : 'mes';
  if (location.hash === `#/${safe}`) {
    app.ui.route = safe;
    render();
  } else {
    location.hash = `#/${safe}`;
  }
}

function setMonth(month) {
  if (!isValidMonth(month)) return;
  app.ui.inlineEditEntryId = null;
  app.ui.monthMovementsFilter = { ...EMPTY_MONTH_MOVEMENTS_FILTER };
  app.ui.month = month;
  app.ui.importDraft.month = month;
  writeSessionMonth(month);
  render();
}

// ------------------------------------------------------------------ toast e download

function toast(message, tone = 'success', duration = 4000) {
  const node = document.createElement('div');
  node.className = `toast toast-${tone}`;
  node.textContent = message;
  els.toastRegion.appendChild(node);
  const remove = () => {
    if (node.isConnected) node.remove();
  };
  setTimeout(remove, tone === 'error' ? Math.max(duration, 7000) : duration);
}

function download(fileName, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ------------------------------------------------------------------ diálogos

let dialogConfig = null;
let dialogSubmitting = false;

function showDialogError(error) {
  const message = error instanceof Error ? error.message : String(error || 'Não foi possível concluir.');
  els.dialogError.textContent = message;
  els.dialogError.hidden = false;
}

function clearDialogError() {
  els.dialogError.textContent = '';
  els.dialogError.hidden = true;
}

function resolveDialogBody() {
  if (!dialogConfig) return '';
  return typeof dialogConfig.body === 'function' ? dialogConfig.body() : (dialogConfig.body || '');
}

function populateDialogBody() {
  if (!dialogConfig) return;
  clearDialogError();
  els.dialogBody.innerHTML = resolveDialogBody();
  paintCategoryColors(els.dialogBody);
  if (typeof dialogConfig.onMount === 'function') dialogConfig.onMount(els.dialog);
  const autofocus = els.dialogBody.querySelector('[data-autofocus]');
  if (autofocus instanceof HTMLElement) {
    autofocus.focus();
    if (autofocus instanceof HTMLInputElement && autofocus.type !== 'checkbox') autofocus.select?.();
  }
}

function openDialog(config) {
  if (els.dialog.open) els.dialog.close();
  dialogConfig = config;
  els.dialogTitle.textContent = config.title || '';
  if (config.description) {
    els.dialogDesc.textContent = config.description;
    els.dialogDesc.hidden = false;
  } else {
    els.dialogDesc.textContent = '';
    els.dialogDesc.hidden = true;
  }
  els.dialogSubmit.hidden = config.submitLabel === null || config.submitLabel === undefined;
  els.dialogSubmit.textContent = config.submitLabel || 'Salvar';
  els.dialogSubmit.classList.toggle('btn-danger', Boolean(config.danger));
  els.dialogSubmit.disabled = false;
  els.dialogCancel.textContent = config.cancelLabel || 'Cancelar';
  els.dialogBody.innerHTML = '';
  clearDialogError();
  els.dialog.showModal();
  populateDialogBody();
}

function closeDialog() {
  if (els.dialog.open) els.dialog.close();
}

els.dialog.addEventListener('close', () => {
  if (els.dialog.open) return;
  dialogConfig = null;
  els.dialogBody.innerHTML = '';
  els.dialogForm.reset();
  clearDialogError();
  dialogSubmitting = false;
  app.cloud?.maybeAutoSync();
});

els.dialogCancel.addEventListener('click', () => closeDialog());

els.dialogForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!dialogConfig || dialogSubmitting) return;
  const config = dialogConfig;
  clearDialogError();
  const values = new FormData(els.dialogForm);
  // FormData só inclui controles habilitados; normais e checkboxes vêm como string/'on'.
  dialogSubmitting = true;
  els.dialogSubmit.disabled = true;
  try {
    const result = typeof config.onSubmit === 'function' ? await config.onSubmit(values, els.dialogForm) : undefined;
    if (result === 'keep') {
      populateDialogBody();
      return;
    }
    if (els.dialog.open) els.dialog.close();
  } catch (error) {
    showDialogError(error);
  } finally {
    dialogSubmitting = false;
    els.dialogSubmit.disabled = false;
  }
});

els.dialog.addEventListener('click', async (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-dialog-action]') : null;
  if (!target || !dialogConfig || typeof dialogConfig.onAction !== 'function') return;
  clearDialogError();
  try {
    const result = await dialogConfig.onAction(target.getAttribute('data-dialog-action') || '', target);
    if (result === 'refresh') populateDialogBody();
    else if (result === 'close') closeDialog();
  } catch (error) {
    showDialogError(error);
  }
});

// ------------------------------------------------------------------ ações da tela

function confirmRemoveEntry(id) {
  const entry = app.state.entries.find((e) => e.id === id);
  if (!entry) {
    toast('Lançamento não encontrado.', 'error');
    return;
  }
  const extra = entry.reimbursable
    ? ' O valor a receber em aberto também será removido.'
    : entry.reserveUses?.length
      ? ' O valor usado da reserva será devolvido ao investimento.'
      : '';
  confirmAction(app, {
    title: 'Excluir lançamento',
    message: `Excluir “${entry.description}” de ${formatBRL(entry.amountCents)}?${extra}`,
    confirmLabel: 'Excluir lançamento',
    danger: true,
    onConfirm: () => {
      const next = removeEntry(app.state, { id: entry.id }, ctx);
      commit(next, 'Lançamento excluído.');
    },
  });
}

function openRestorePreview(event) {
  event?.preventDefault?.();
  const fileInput = document.getElementById('restore-file');
  const passwordInput = document.getElementById('restore-password');
  const file = fileInput instanceof HTMLInputElement ? fileInput.files?.[0] : null;
  const password = passwordInput instanceof HTMLInputElement ? passwordInput.value : '';
  app.ui.restore = null;
  app.ui.restoreError = '';
  if (!file) {
    app.ui.restoreError = 'Escolha um arquivo de backup antes de conferir.';
    render();
    return;
  }
  const fileName = file.name;
  file.text()
    .then((text) => decryptBackup(text, password))
    .then((result) => {
      app.ui.restore = {
        state: result.state,
        exportedAt: result.exportedAt,
        fileName,
        counts: summarizeState(result.state),
      };
      app.ui.restoreError = '';
      render();
    })
    .catch((error) => {
      app.ui.restore = null;
      app.ui.restoreError = error instanceof Error ? error.message : 'Não foi possível ler o backup.';
      render();
    });
}

async function handleAction(action, el) {
  const id = el.dataset.id || '';
  switch (action) {
    case 'reload-sync': {
      pendingSync = false;
      els.syncBanner.hidden = true;
      const loaded = await loadState();
      if (loaded.state) {
        const checked = validateStateDoc(loaded.state);
        if (checked.ok) {
          app.state = checked.state;
          uiAfterStateChange();
          render();
          toast('Dados atualizados a partir da outra aba.', 'info');
        }
      }
      break;
    }
    case 'month-prev':
      setMonth(addMonths(app.ui.month, -1));
      break;
    case 'month-next':
      setMonth(addMonths(app.ui.month, 1));
      break;
    case 'month-today':
      setMonth(localMonthFromInstant(ctx.now()));
      break;
    case 'set-month':
      setMonth(el.dataset.month || app.ui.month);
      if (action === 'set-month' && app.ui.route === 'mes') {
        // já está no mês; apenas atualiza
      }
      break;
    case 'open-entry':
      openEntryDialog(app);
      break;
    case 'open-income':
      openIncomeDialog(app);
      break;
    case 'open-received-incomes':
      openReceivedIncomeDialog(app);
      break;
    case 'edit-received-income':
      openReceivedIncomeDialog(app, id);
      break;
    case 'ask-remove-received-income': {
      const income = app.state.receivedIncomes.find((item) => item.id === id);
      if (!income) break;
      confirmAction(app, {
        title: 'Remover receita recebida',
        message: `Remover “${income.description}” de ${formatBRL(income.amountCents)}? Ela deixa de contar na sobra real do mês.`,
        confirmLabel: 'Remover receita',
        danger: true,
        onConfirm: () => {
          commit(removeReceivedIncome(app.state, { id }, ctx), 'Receita recebida removida.');
        },
      });
      break;
    }
    case 'confirm-month-movements':
      openConfirmMonthDialog(app);
      break;
    case 'open-month-strategy':
      openMonthStrategyDialog(app);
      break;
    case 'open-budgets':
      openBudgetsDialog(app);
      break;
    case 'open-contributions-plan':
      openContributionsPlanDialog(app);
      break;
    case 'open-new-goal':
      openGoalDialog(app);
      break;
    case 'edit-goal':
      openGoalDialog(app, id);
      break;
    case 'open-new-asset':
      openAssetDialog(app);
      break;
    case 'open-contribute':
      openContributeDialog(app, {
        goalId: el.dataset.goalId || '',
        assetId: el.dataset.assetId || '',
      });
      break;
    case 'open-withdraw':
      openWithdrawDialog(app, {
        goalId: el.dataset.goalId || '',
        assetId: el.dataset.assetId || '',
      });
      break;
    case 'open-reallocate':
      openReallocateDialog(app, { assetId: el.dataset.assetId || '' });
      break;
    case 'open-update-balance':
      openUpdateBalanceDialog(app, { assetId: el.dataset.assetId || '' });
      break;
    case 'toggle-purchase-group':
      app.ui.purchaseGroupByCategory = !app.ui.purchaseGroupByCategory;
      render();
      break;
    case 'open-new-purchase':
      openPurchaseDialog(app);
      break;
    case 'open-new-recurring':
      openRecurringDialog(app);
      break;
    case 'edit-recurring':
      openRecurringDialog(app, id);
      break;
    case 'ask-skip-auto-occurrence': {
      const kind = el.dataset.kind;
      if (kind === 'purchase' || kind === 'installment') {
        const purchase = app.state.purchases.find((item) => item.id === el.dataset.purchaseId);
        if (!purchase) {
          toast('Compra parcelada não encontrada.', 'error');
          break;
        }
        const installmentNumber = Number(el.dataset.installmentNumber);
        const description = `${purchase.description} (${installmentNumber}/${purchase.installmentCount})`;
        confirmAction(app, {
          title: 'Excluir ocorrência automática',
          message: `Excluir a parcela “${description}” do cronograma? Ela deixa de contar como gasto realizado.`,
          confirmLabel: 'Excluir ocorrência',
          danger: true,
          onConfirm: () => {
            const next = skipAutoOccurrence(app.state, { kind: 'purchase', purchaseId: purchase.id, installmentNumber }, ctx);
            commit(next, 'Parcela automática excluída.');
          },
        });
      } else if (kind === 'recurring') {
        const recurring = app.state.recurring.find((item) => item.id === el.dataset.recurringId);
        if (!recurring) {
          toast('Recorrência não encontrada.', 'error');
          break;
        }
        const month = el.dataset.month || app.ui.month;
        confirmAction(app, {
          title: 'Excluir ocorrência automática',
          message: `Excluir a ocorrência de “${recurring.description}” em ${monthWithCapital(month)}? A recorrência continua ativa nos outros meses.`,
          confirmLabel: 'Excluir ocorrência',
          danger: true,
          onConfirm: () => {
            const next = skipAutoOccurrence(app.state, { kind: 'recurring', recurringId: recurring.id, month }, ctx);
            commit(next, 'Ocorrência automática excluída.');
          },
        });
      }
      break;
    }
    case 'toggle-recurring': {
      const recurring = app.state.recurring.find((r) => r.id === id);
      if (!recurring) {
        toast('Recorrência não encontrada.', 'error');
        break;
      }
      const next = setRecurringActive(app.state, { id, active: !recurring.active }, ctx);
      commit(next, recurring.active ? 'Recorrência pausada.' : 'Recorrência retomada.');
      break;
    }
    case 'settle-receivable':
      openSettleDialog(app, id);
      break;
    case 'sort-month-movements': {
      const key = el.dataset.sort || 'date';
      const allowed = ['date', 'description', 'category', 'method', 'amount'];
      if (!allowed.includes(key)) break;
      const current = app.ui.monthMovementsSort || { key: 'date', dir: 'desc' };
      if (current.key === key) {
        app.ui.monthMovementsSort = { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
      } else {
        app.ui.monthMovementsSort = { key, dir: key === 'date' || key === 'amount' ? 'desc' : 'asc' };
      }
      render();
      const button = els.view.querySelector(`[data-action="sort-month-movements"][data-sort="${CSS.escape(key)}"]`);
      if (button instanceof HTMLElement) button.focus();
      break;
    }
    case 'clear-month-movement-filters':
      app.ui.monthMovementsFilter = { ...EMPTY_MONTH_MOVEMENTS_FILTER };
      render();
      break;
    case 'start-inline-entry': {
      const entry = app.state.entries.find((item) => item.id === id);
      if (!entry) {
        toast('Lançamento não encontrado.', 'error');
        break;
      }
      app.ui.inlineEditEntryId = id;
      render();
      const input = els.view.querySelector(`tr.inline-edit-row[data-inline-edit-id="${CSS.escape(id)}"] [data-inline-field="description"]`);
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
      }
      break;
    }
    case 'cancel-inline-entry':
      app.ui.inlineEditEntryId = null;
      render();
      break;
    case 'save-inline-entry': {
      const entry = app.state.entries.find((item) => item.id === id);
      const row = els.view.querySelector(`tr[data-inline-edit-id="${CSS.escape(id)}"]`);
      if (!entry || !(row instanceof HTMLTableRowElement)) {
        toast('Lançamento não encontrado.', 'error');
        break;
      }
      const params = readInlineEntryParams(row, entry);
      const next = updateEntry(app.state, params, ctx);
      app.ui.inlineEditEntryId = null;
      commit(next, 'Lançamento atualizado.');
      break;
    }
    case 'edit-entry':
      app.ui.inlineEditEntryId = null;
      render();
      openEntryDialog(app, { entryId: id });
      break;
    case 'ask-delete-entry':
      confirmRemoveEntry(id);
      break;
    case 'ask-remove-purchase': {
      const purchase = app.state.purchases.find((p) => p.id === id);
      if (!purchase) break;
      confirmAction(app, {
        title: 'Excluir compra parcelada',
        message: `Excluir “${purchase.description}”? As parcelas ainda previstas deixam de aparecer nos próximos meses.`,
        confirmLabel: 'Excluir compra',
        danger: true,
        onConfirm: () => {
          commit(removePurchase(app.state, { id }, ctx), 'Compra parcelada excluída.');
        },
      });
      break;
    }
    case 'ask-remove-recurring': {
      const recurring = app.state.recurring.find((r) => r.id === id);
      if (!recurring) break;
      confirmAction(app, {
        title: 'Excluir recorrência',
        message: `Excluir “${recurring.description}”? Os lançamentos já feitos permanecem no histórico.`,
        confirmLabel: 'Excluir recorrência',
        danger: true,
        onConfirm: () => {
          commit(removeRecurring(app.state, { id }, ctx), 'Recorrência excluída.');
        },
      });
      break;
    }
    case 'ask-remove-goal': {
      const goal = app.state.goals.find((g) => g.id === id);
      if (!goal) break;
      confirmAction(app, {
        title: 'Excluir objetivo',
        message: `Excluir o objetivo “${goal.name}”? Só é possível se não houver saldo, histórico ou aporte planejado.`,
        confirmLabel: 'Excluir objetivo',
        danger: true,
        onConfirm: () => {
          commit(removeGoal(app.state, { id }, ctx), 'Objetivo excluído.');
        },
      });
      break;
    }
    case 'ask-remove-asset': {
      const asset = app.state.assets.find((a) => a.id === id);
      if (!asset) break;
      confirmAction(app, {
        title: 'Excluir investimento',
        message: `Excluir o investimento “${asset.name}”? Só é possível se não houver valores alocados nem histórico.`,
        confirmLabel: 'Excluir investimento',
        danger: true,
        onConfirm: () => {
          commit(removeAsset(app.state, { id }, ctx), 'Investimento excluído.');
        },
      });
      break;
    }
    case 'clear-entry-filter':
      app.ui.entriesFilter = { ...EMPTY_ENTRIES_FILTER };
      render();
      break;
    case 'import-kind': {
      const kind = el.dataset.kind === 'cash' ? 'cash' : 'card';
      if (app.ui.importDraft.kind !== kind) {
        app.ui.importDraft.kind = kind;
        app.ui.importDraft.previewed = false;
        app.ui.importDraft.overrides = {};
        render();
      }
      break;
    }
    case 'import-clear':
      app.ui.importDraft.text = '';
      app.ui.importDraft.fileName = '';
      app.ui.importDraft.overrides = {};
      app.ui.importDraft.previewed = false;
      render();
      break;
    case 'import-template': {
      const kind = app.ui.importDraft.kind;
      const content = kind === 'card'
        ? 'data,descricao,valor_centavos,parcela,parcelas\n2026-08-03,Supermercado Exemplo,-18450,,\n2026-07-12,Loja Exemplo 02/06,-9990,2,6\n2026-08-08,Estorno Loja Exemplo,4500,,\n'
        : 'data,descricao,valor_centavos,forma\n2026-08-05,Padaria Exemplo,-2450,pix\n2026-08-06,Táxi Exemplo,-3800,dinheiro\n2026-08-07,Devolução Exemplo,500,debito\n';
      const name = kind === 'card' ? 'modelo-fatura-cartao.csv' : 'modelo-debitos-pix-dinheiro.csv';
      download(name, content, 'text/csv');
      toast('Modelo CSV baixado.', 'info');
      break;
    }
    case 'import-confirm': {
      const draft = app.ui.importDraft;
      if (!draft.previewed) {
        toast('A pré-visualização está desatualizada. Gere novamente antes de importar.', 'error');
        render();
        break;
      }
      const result = importCsv(app.state, importParamsFromDraft(draft), ctx);
      const count = result.preview.summary.newCount;
      const dup = result.preview.summary.duplicateCount;
      draft.text = '';
      draft.fileName = '';
      draft.overrides = {};
      draft.previewed = false;
      if (count > 0) {
        commit(result.state, `${count} lançamento(s) importado(s).` + (dup > 0 ? ` ${dup} duplicado(s) ignorado(s).` : ''));
      } else {
        toast('Nada novo para importar.', 'info');
        render();
      }
      break;
    }
    case 'ask-remove-category': {
      const category = app.state.categories.find((c) => c.id === id);
      if (!category) break;
      confirmAction(app, {
        title: 'Excluir categoria',
        message: `Excluir a categoria “${category.name}”? Só é possível se ela não estiver em uso em lançamentos, compras, recorrências, regras ou orçamentos.`,
        confirmLabel: 'Excluir categoria',
        danger: true,
        onConfirm: () => {
          commit(removeCategory(app.state, { id }, ctx), 'Categoria excluída.');
        },
      });
      break;
    }
    case 'edit-category':
      openCategoryDialog(app, id);
      break;
    case 'open-new-category':
      openCategoryDialog(app);
      break;
    case 'ask-remove-card': {
      const card = app.state.cards.find((c) => c.id === id);
      if (!card) break;
      confirmAction(app, {
        title: 'Excluir cartão',
        message: `Excluir o cartão “${card.name}”? Só é possível se não houver lançamentos, compras, recorrências ou importações vinculadas.`,
        confirmLabel: 'Excluir cartão',
        danger: true,
        onConfirm: () => {
          commit(removeCard(app.state, { id }, ctx), 'Cartão excluído.');
        },
      });
      break;
    }
    case 'open-new-card':
      openCardDialog(app);
      break;
    case 'ask-remove-debtor': {
      const debtor = app.state.debtors.find((d) => d.id === id);
      if (!debtor) break;
      confirmAction(app, {
        title: 'Excluir devedor',
        message: `Excluir o devedor “${debtor.name}”? Só é possível se não houver lançamentos ou recebíveis vinculados.`,
        confirmLabel: 'Excluir devedor',
        danger: true,
        onConfirm: () => {
          commit(removeDebtor(app.state, { id }, ctx), 'Devedor excluído.');
        },
      });
      break;
    }
    case 'open-new-debtor':
      openDebtorDialog(app);
      break;
    case 'ask-remove-rule': {
      const rule = app.state.rules.find((r) => r.id === id);
      if (!rule) break;
      confirmAction(app, {
        title: 'Excluir regra de classificação',
        message: `Excluir a regra “${rule.pattern}”? As importações futuras deixam de usá-la.`,
        confirmLabel: 'Excluir regra',
        danger: true,
        onConfirm: () => {
          commit(removeRule(app.state, { id }, ctx), 'Regra excluída.');
        },
      });
      break;
    }
    case 'open-new-rule':
      openRuleDialog(app);
      break;
    case 'open-export-backup':
      openExportBackupDialog(app);
      break;
    case 'restore-apply': {
      const restore = app.ui.restore;
      if (!restore) break;
      await saveSnapshot(app.state, 'before-restore');
      const restored = restore.state;
      app.ui.restore = null;
      app.ui.restoreError = '';
      commit(restored, 'Backup restaurado. Os dados anteriores ficaram em um snapshot local.');
      break;
    }
    case 'restore-cancel':
      app.ui.restore = null;
      app.ui.restoreError = '';
      render();
      break;
    case 'load-demo':
      confirmAction(app, {
        title: 'Carregar dados de exemplo',
        message: 'Isto substitui os dados atuais por um cenário sintético completo. Um snapshot local do estado atual é guardado antes, mas exporte um backup se quiser guardá-lo fora do navegador.',
        confirmLabel: 'Carregar exemplo',
        onConfirm: async () => {
          await saveSnapshot(app.state, 'before-demo');
          const demo = createDemoState(ctx, app.ui.month);
          commit(demo, 'Dados de exemplo carregados.');
          navigate('mes');
        },
      });
      break;
    case 'cloud-connect':
      await app.cloud.beginLogin();
      break;
    case 'cloud-open-vault': {
      const view = app.cloud.getViewState();
      openCloudVaultDialog(app, view.needsVaultMode === 'create' ? 'create' : 'unlock');
      break;
    }
    case 'cloud-sync-now': {
      const result = await app.cloud.syncNow({ auto: false });
      if (result?.outcome === 'push') toast('Dados enviados ao Google Drive.', 'success');
      else if (result?.outcome === 'pull') toast('Dados baixados do Google Drive.', 'success');
      else if (result?.outcome === 'noop') toast('Tudo já estava sincronizado.', 'success');
      else if (result?.outcome === 'conflict') toast('Há um conflito para resolver antes de continuar.', 'error');
      else if (result?.deferred) toast(app.cloud.getViewState().message, 'info');
      else if (result?.error) toast(app.cloud.getViewState().message || 'Não foi possível sincronizar.', 'error');
      break;
    }
    case 'cloud-conflict-remote':
      confirmAction(app, {
        title: 'Usar a versão do Google Drive?',
        message: 'Os dados deste navegador serão substituídos pela versão guardada no Google Drive. Antes, um snapshot local e uma cópia no histórico da nuvem preservam a versão atual. Deseja continuar?',
        confirmLabel: 'Usar versão do Drive',
        onConfirm: async () => {
          await app.cloud.resolveConflict('remote');
          toast('Versão do Google Drive aplicada.', 'success');
        },
      });
      break;
    case 'cloud-conflict-local':
      confirmAction(app, {
        title: 'Manter a versão deste dispositivo?',
        message: 'A sua versão será enviada ao Google Drive como uma nova revisão, preservando a versão remota no histórico. Os outros dispositivos vão baixá-la na próxima sincronização. Deseja continuar?',
        confirmLabel: 'Manter minha versão',
        onConfirm: async () => {
          await app.cloud.resolveConflict('local');
          toast('Sua versão foi enviada ao Google Drive.', 'success');
        },
      });
      break;
    case 'cloud-history': {
      const items = await app.cloud.listHistory();
      app.openDialog({
        title: 'Histórico na nuvem',
        description: 'Snapshots cifrados guardados no Google Drive. Restaurar substitui os dados atuais, mas guarda um snapshot local antes; a versão restaurada é enviada como nova revisão.',
        submitLabel: null,
        cancelLabel: 'Fechar',
        body: items.length
          ? `<ul class="manage-list" data-testid="cloud-history-list">${items.map((item) => `<li class="manage-row">
              <div><strong>${esc(formatDateTime(item.createdTime) || item.name)}</strong><span class="muted">${esc(item.name)}</span></div>
              <button type="button" class="btn btn-sm" data-dialog-action="cloud-history-restore" data-id="${esc(item.id)}">Restaurar</button>
            </li>`).join('')}</ul>`
          : '<p class="muted">Nenhum snapshot no histórico ainda. O próximo envio criará um.</p>',
        onAction: async (action, target) => {
          if (action !== 'cloud-history-restore') return undefined;
          await app.cloud.restoreHistory(target.dataset.id || '');
          app.toast('Snapshot do histórico restaurado.', 'success');
          return 'close';
        },
      });
      break;
    }
    case 'cloud-disconnect':
      confirmAction(app, {
        title: 'Desconectar deste dispositivo?',
        message: 'O acesso ao Google Drive e a chave do cofre serão removidos deste navegador. Os dados locais continuam intactos e os arquivos no Drive não são apagados.',
        confirmLabel: 'Desconectar',
        onConfirm: async () => {
          await app.cloud.disconnect();
          toast('Google Drive desconectado deste dispositivo.', 'success');
          render();
        },
      });
      break;
    case 'cloud-delete-remote':
      confirmAction(app, {
        title: 'Apagar os dados da nuvem?',
        message: 'A pasta criada pelo app no seu Google Drive (cofre, snapshots e histórico) será apagada e a conexão removida deste dispositivo. Os dados locais continuam aqui. Esta ação não pode ser desfeita.',
        confirmLabel: 'Apagar dados da nuvem',
        danger: true,
        onConfirm: async () => {
          await app.cloud.deleteRemoteData();
          toast('Dados da nuvem apagados e conexão removida.', 'success');
          render();
        },
      });
      break;
    case 'reset-data':
      confirmAction(app, {
        title: 'Reiniciar dados',
        message: 'Isto deixa o documento vazio, mantendo apenas as categorias padrão. Um snapshot local é guardado antes. Deseja continuar?',
        confirmLabel: 'Reiniciar dados',
        danger: true,
        onConfirm: async () => {
          await saveSnapshot(app.state, 'before-reset');
          const empty = createEmptyState(ctx.now());
          commit(empty, 'Dados reiniciados. Categorias padrão mantidas.');
          navigate('mes');
        },
      });
      break;
    default:
      break;
  }
}

// ------------------------------------------------------------------ eventos delegados

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
  if (!target) return;
  const action = target.getAttribute('data-action');
  if (!action) return;
  if (target instanceof HTMLButtonElement && target.disabled) return;
  event.preventDefault();
  Promise.resolve(handleAction(action, target)).catch((error) => {
    toast(error instanceof Error ? error.message : 'Não foi possível concluir a ação.', 'error');
  });
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.matches('[data-month-filter]') && (target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) {
    const field = target.dataset.monthFilter;
    if (field && field !== 'query') {
      app.ui.monthMovementsFilter = { ...EMPTY_MONTH_MOVEMENTS_FILTER, ...(app.ui.monthMovementsFilter || {}), [field]: target.value };
      render();
      const next = els.view.querySelector(`[data-month-filter="${CSS.escape(field)}"]`);
      if (next instanceof HTMLElement) next.focus();
      return;
    }
  }

  if (target instanceof HTMLInputElement && target.matches('[data-inline-field="reimbursable"]')) {
    const row = target.closest('[data-inline-edit-id]');
    const debtor = row?.querySelector('[data-inline-field="debtorId"]');
    if (debtor instanceof HTMLElement) debtor.hidden = !target.checked;
    return;
  }

  if (target.id === 'import-file' && target instanceof HTMLInputElement) {
    const file = target.files?.[0];
    if (!file) return;
    const draft = app.ui.importDraft;
    file.text().then((text) => {
      draft.text = text;
      draft.fileName = file.name;
      draft.overrides = {};
      draft.previewed = false;
      render();
    }).catch(() => {
      toast('Não foi possível ler o arquivo escolhido.', 'error');
    });
    return;
  }

  if (target.id === 'import-card' && target instanceof HTMLSelectElement) {
    const draft = app.ui.importDraft;
    draft.cardId = target.value;
    draft.previewed = false;
    draft.overrides = {};
    render();
    return;
  }
  if (target.id === 'import-month' && target instanceof HTMLInputElement) {
    const draft = app.ui.importDraft;
    draft.month = target.value;
    draft.previewed = false;
    draft.overrides = {};
    render();
    return;
  }
  if (target.id === 'import-default-category' && target instanceof HTMLSelectElement) {
    const draft = app.ui.importDraft;
    draft.defaultCategoryId = target.value;
    draft.previewed = false;
    draft.overrides = {};
    render();
    return;
  }

  if (target.matches('[data-import-line][data-import-field]')) {
    const line = target.getAttribute('data-import-line') || '';
    const field = target.getAttribute('data-import-field') || '';
    if (!line || !field) return;
    const draft = app.ui.importDraft;
    const value = target instanceof HTMLInputElement && target.type === 'checkbox'
      ? target.checked
      : (target instanceof HTMLInputElement || target instanceof HTMLSelectElement ? target.value : '');
    const row = { ...(draft.overrides[line] || {}), [field]: value };
    if (field === 'reimbursable' && value === false) delete row.debtorId;
    draft.overrides[line] = row;
    draft.previewed = true;
    render();
    const focusTarget = els.view.querySelector(
      `[data-import-line="${CSS.escape(line)}"][data-import-field="${CSS.escape(field)}"]`,
    );
    if (focusTarget instanceof HTMLElement) focusTarget.focus();
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target instanceof HTMLInputElement && target.matches('[data-month-filter="query"]')) {
    app.ui.monthMovementsFilter = { ...EMPTY_MONTH_MOVEMENTS_FILTER, ...(app.ui.monthMovementsFilter || {}), query: target.value };
    render();
    const next = els.view.querySelector('[data-month-filter="query"]');
    if (next instanceof HTMLInputElement) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
    return;
  }
  if (target.id === 'import-text' && target instanceof HTMLTextAreaElement) {
    const draft = app.ui.importDraft;
    draft.text = target.value;
    if (draft.previewed) {
      draft.previewed = false;
      draft.overrides = {};
    }
  }
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;

  if (form.id === 'entries-filter') {
    event.preventDefault();
    const valueOf = (id, fallback = 'all') => {
      const field = form.querySelector(`#${id}`);
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) {
        return field.value || fallback;
      }
      return fallback;
    };
    app.ui.entriesFilter = {
      query: valueOf('entries-query', ''),
      month: valueOf('entries-month'),
      categoryId: valueOf('entries-category'),
      cardId: valueOf('entries-card'),
      method: valueOf('entries-method'),
      reimbursable: valueOf('entries-reimbursable'),
      direction: valueOf('entries-direction'),
      debtorId: valueOf('entries-debtor'),
    };
    render();
    const input = document.getElementById('entries-query');
    if (input instanceof HTMLInputElement) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    return;
  }

  if (form.id === 'import-form') {
    event.preventDefault();
    const draft = app.ui.importDraft;
    const text = form.querySelector('#import-text');
    const card = form.querySelector('#import-card');
    const month = form.querySelector('#import-month');
    const defaultCategory = form.querySelector('#import-default-category');
    if (text instanceof HTMLTextAreaElement) draft.text = text.value;
    if (card instanceof HTMLSelectElement) draft.cardId = card.value;
    if (month instanceof HTMLInputElement) draft.month = month.value;
    if (defaultCategory instanceof HTMLSelectElement) draft.defaultCategoryId = defaultCategory.value;
    if (!draft.previewed) {
      draft.overrides = {};
    }
    draft.previewed = true;
    render();
    const preview = els.view.querySelector('[data-testid="import-preview"]');
    if (preview instanceof HTMLElement) preview.scrollIntoView({ behavior: 'auto', block: 'start' });
    return;
  }

  if (form.id === 'restore-form') {
    openRestorePreview(event);
  }
});

window.addEventListener('hashchange', () => {
  app.ui.route = routeFromHash();
  render();
});

// ------------------------------------------------------------------ inicialização

async function boot() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
  } catch {
    // persist é opcional
  }

  const now = ctx.now();
  let loaded = { state: null, mode: 'none' };
  try {
    loaded = await loadState();
  } catch {
    loaded = { state: null, mode: 'none' };
  }
  if (loaded.state) {
    const checked = validateStateDoc(loaded.state);
    if (checked.ok) {
      app.state = checked.state;
    } else {
      try {
        await saveSnapshot(loaded.state, 'before-invalid-state-reset');
      } catch {
        // ignora
      }
      app.state = createEmptyState(now);
    }
  } else {
    app.state = createEmptyState(now);
  }

  uiAfterStateChange();

  if (typeof BroadcastChannel === 'function') {
    try {
      channel = new BroadcastChannel('planejamento-financeiro');
      channel.addEventListener('message', (event) => {
        const data = event.data;
        if (!data || data.type !== 'state-saved' || data.source === tabId) return;
        if (pendingSync) return;
        pendingSync = true;
        if (els.syncBanner) els.syncBanner.hidden = false;
      });
    } catch {
      channel = null;
    }
  }

  const hasCallback = hasOAuthCallback();
  const initialRoute = hasCallback ? 'ajustes' : routeFromHash();
  app.ui.route = initialRoute;

  const cloud = new CloudSyncManager({
    storage: { loadCloudRecord, saveCloudRecord, deleteCloudRecord },
    getState: () => app.state,
    applyRemoteState: (state, message = '') => {
      app.state = state;
      uiAfterStateChange();
      render();
      persist();
      if (message) toast(message, 'success');
    },
    saveLocalSnapshot: (state, reason) => saveSnapshot(state, reason),
    onChange: () => {
      if (app.ui.route === 'ajustes') render();
    },
    toast: (message, tone) => toast(message, tone || 'info'),
    isEditing: () => els.dialog.open || Boolean(app.ui.inlineEditEntryId) || Boolean(app.ui.restore),
    newId,
    now: () => ctx.now(),
  });
  app.cloud = cloud;

  if (hasCallback) {
    try {
      await cloud.handleOAuthCallback();
      toast('Google Drive conectado.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Não foi possível conectar ao Google Drive.', 'error', 7000);
      try { await cloud.init(); } catch { /* ignora */ }
    }
    history.replaceState(null, '', `${location.pathname}#/ajustes`);
    app.ui.route = 'ajustes';
  } else if (!location.hash) {
    history.replaceState(null, '', `#/${initialRoute}`);
  }

  render();
  setSaveStatus(loaded.mode === 'indexeddb' ? 'Salvo localmente' : loaded.mode === 'localstorage' ? 'Salvo no navegador' : 'Pronto');

  if (!hasCallback) {
    cloud.init().catch(() => {
      toast('Não foi possível verificar a conexão com a nuvem.', 'error');
    });
  }

  window.addEventListener('focus', () => cloud.maybeAutoSync());
  window.addEventListener('online', () => cloud.maybeAutoSync());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) cloud.maybeAutoSync();
  });

  // Expõe um gancho mínimo para depuração e testes, sem dados de rede.
  try {
    /** @type {any} */ (window).__planejamento = {
      version: '1.0.0',
      getState: () => clone(app.state),
      getCloudStatus: () => cloud.getViewState(),
    };
  } catch {
    // ignora
  }
}

boot().catch((error) => {
  els.view.innerHTML = `<div class="boot boot-error" role="alert">Não foi possível iniciar o aplicativo: ${esc(error instanceof Error ? error.message : 'erro inesperado')}</div>`;
});
