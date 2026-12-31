// Tela Ajustes: backup/restauração, dados de exemplo, reinício e cadastros.
import { summarizeState } from '../core/model.js';
import {
  esc, formatBRL, icon, pageHead, sectionHead, formatDateTime, emptyState, categoryTag,
} from './components.js';

function restorePanel(ui) {
  const error = ui.restoreError
    ? `<p class="form-error" role="alert" data-testid="restore-error">${esc(ui.restoreError)}</p>`
    : '';
  const restore = ui.restore;
  const preview = restore
    ? `<div class="card restore-preview" data-testid="restore-preview">
        <h3>Backup conferido: ${esc(restore.fileName || 'arquivo selecionado')}</h3>
        <p class="help">Exportado em ${esc(formatDateTime(restore.exportedAt) || 'instante não informado')}. Nada foi alterado ainda.</p>
        <dl class="counts-grid">
          <div><dt>Categorias</dt><dd>${restore.counts.categories}</dd></div>
          <div><dt>Cartões</dt><dd>${restore.counts.cards}</dd></div>
          <div><dt>Lançamentos</dt><dd>${restore.counts.entries}</dd></div>
          <div><dt>Compras parceladas</dt><dd>${restore.counts.purchases}</dd></div>
          <div><dt>Recorrências</dt><dd>${restore.counts.recurring}</dd></div>
          <div><dt>Recebíveis</dt><dd>${restore.counts.receivables}</dd></div>
          <div><dt>Objetivos</dt><dd>${restore.counts.goals}</dd></div>
          <div><dt>Investimentos</dt><dd>${restore.counts.assets}</dd></div>
        </dl>
        <p class="help">Ao restaurar, os dados atuais serão substituídos por este backup. Um snapshot local do estado atual é guardado antes.</p>
        <div class="card-actions">
          <button type="button" class="btn btn-primary" data-action="restore-apply">Restaurar dados</button>
          <button type="button" class="btn" data-action="restore-cancel">Cancelar</button>
        </div>
      </div>`
    : '';
  return `<div class="backup-block">
    <h3>Restaurar backup</h3>
    <form id="restore-form" class="restore-form" novalidate>
      <div class="field">
        <label for="restore-file">Arquivo de backup (.pfbk ou .json)</label>
        <input id="restore-file" name="restore-file" type="file" accept=".pfbk,.json,application/json">
      </div>
      <div class="field">
        <label for="restore-password">Senha do backup</label>
        <input id="restore-password" name="restore-password" type="password" autocomplete="off" placeholder="Senha usada na exportação">
        <p class="field-hint">A senha é usada só neste navegador para decifrar o arquivo e não é armazenada.</p>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn">Conferir backup</button>
      </div>
    </form>
    ${error}
    ${preview}
  </div>`;
}

function listCard({ title, subtitle, addAction, addLabel, itemsHtml, emptyText }) {
  return `<article class="card manage-card">
    <div class="section-head compact-head">
      <div>
        <h3>${esc(title)}</h3>
        ${subtitle ? `<p class="section-sub">${esc(subtitle)}</p>` : ''}
      </div>
      <button type="button" class="btn btn-sm" data-action="${esc(addAction)}">${icon('plus', 16)} ${esc(addLabel)}</button>
    </div>
    ${itemsHtml || `<p class="muted small-empty">${esc(emptyText)}</p>`}
  </article>`;
}

function categoriesCard(state) {
  const goalNames = new Map(state.goals.map((goal) => [goal.id, goal.name]));
  const items = state.categories.map((category) => `<li class="manage-row">
    <div><strong>${categoryTag(category.name, category.color)}</strong><span class="muted">${esc(category.group)}${category.goalId && goalNames.has(category.goalId) ? ` · ${esc(goalNames.get(category.goalId))}` : ''}</span></div>
    <div class="row-actions">
      <button type="button" class="btn btn-sm btn-ghost" data-action="edit-category" data-id="${esc(category.id)}">Editar</button>
      <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-remove-category" data-id="${esc(category.id)}" aria-label="Excluir categoria ${esc(category.name)}" title="Excluir categoria">${icon('trash', 16)}</button>
    </div>
  </li>`).join('');
  return listCard({
    title: 'Categorias',
    subtitle: 'Categoria não é orçamento nem reserva. Cada uma tem um grupo de exibição.',
    addAction: 'open-new-category',
    addLabel: 'Nova',
    itemsHtml: `<ul class="manage-list">${items}</ul>`,
    emptyText: 'Nenhuma categoria cadastrada.',
  });
}

function cardsCard(state) {
  const items = state.cards.map((card) => {
    const days = [];
    if (card.closingDay) days.push(`fecha dia ${card.closingDay}`);
    if (card.dueDay) days.push(`vence dia ${card.dueDay}`);
    return `<li class="manage-row">
      <div><strong>${esc(card.name)}</strong><span class="muted">${esc(days.length ? days.join(' · ') : 'sem dias configurados')}</span></div>
      <div class="row-actions">
        <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-remove-card" data-id="${esc(card.id)}" aria-label="Excluir cartão ${esc(card.name)}" title="Excluir cartão">${icon('trash', 16)}</button>
      </div>
    </li>`;
  }).join('');
  return listCard({
    title: 'Cartões',
    subtitle: 'A competência do cartão é o mês de vencimento da fatura.',
    addAction: 'open-new-card',
    addLabel: 'Novo',
    itemsHtml: state.cards.length ? `<ul class="manage-list">${items}</ul>` : '',
    emptyText: 'Nenhum cartão cadastrado. Cadastre um antes de importar faturas ou lançar compras no cartão.',
  });
}

function debtorsCard(state) {
  const items = state.debtors.map((debtor) => `<li class="manage-row">
    <div><strong>${esc(debtor.name)}</strong>${debtor.note ? `<span class="muted">${esc(debtor.note)}</span>` : ''}</div>
    <div class="row-actions">
      <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-remove-debtor" data-id="${esc(debtor.id)}" aria-label="Excluir devedor ${esc(debtor.name)}" title="Excluir devedor">${icon('trash', 16)}</button>
    </div>
  </li>`).join('');
  return listCard({
    title: 'Devedores',
    subtitle: 'Quem deve valores reembolsáveis: Ateliê, outras pessoas. O recebimento não é receita.',
    addAction: 'open-new-debtor',
    addLabel: 'Novo',
    itemsHtml: state.debtors.length ? `<ul class="manage-list">${items}</ul>` : '',
    emptyText: 'Nenhum devedor cadastrado. Cadastre um para marcar lançamentos como reembolsáveis.',
  });
}

function rulesCard(state) {
  const catName = new Map(state.categories.map((c) => [c.id, c.name]));
  const items = state.rules.map((rule) => `<li class="manage-row">
    <div><strong>${esc(rule.pattern)}</strong><span class="muted">→ ${esc(catName.get(rule.categoryId) || 'categoria removida')}</span></div>
    <div class="row-actions">
      <button type="button" class="btn btn-icon btn-ghost btn-sm" data-action="ask-remove-rule" data-id="${esc(rule.id)}" aria-label="Excluir regra ${esc(rule.pattern)}" title="Excluir regra">${icon('trash', 16)}</button>
    </div>
  </li>`).join('');
  return listCard({
    title: 'Regras de classificação',
    subtitle: 'Aplicadas nas importações. Quando mais de uma regra corresponder, vence o padrão mais longo; no empate, a mais antiga.',
    addAction: 'open-new-rule',
    addLabel: 'Nova',
    itemsHtml: state.rules.length ? `<ul class="manage-list">${items}</ul>` : '',
    emptyText: 'Nenhuma regra cadastrada. Sem regra, a importação usa a categoria padrão escolhida na tela Importar.',
  });
}

export function renderSettings(state, ui) {
  const summary = summarizeState(state);
  const lastBackup = state.settings.lastBackupAt;

  const head = pageHead({
    eyebrow: 'Ajustes',
    title: 'Ajustes e dados',
    subtitle: 'Privacidade por padrão: os dados ficam neste navegador. O backup é manual, criptografado por senha e nunca é enviado para a nuvem.',
  });

  const backupCard = `<div class="card form-card backup-card">
    <div class="backup-summary">
      <div>
        <h3>Backup criptografado</h3>
        <p class="help">O arquivo <code>.pfbk</code> usa AES-256-GCM com chave derivada por PBKDF2 (310.000 iterações). Guarde a senha no seu gerenciador de senhas: sem ela, o backup é inutilizável e não há recuperação.</p>
        <p class="backup-status" data-testid="backup-status">${lastBackup
          ? `Último backup exportado em <strong>${esc(formatDateTime(lastBackup))}</strong>.`
          : '<strong>Você ainda não exportou um backup.</strong> Exporte agora para não depender só deste navegador.'}</p>
      </div>
      <button type="button" class="btn btn-primary" data-action="open-export-backup">${icon('download', 18)} Exportar backup</button>
    </div>
    <hr class="divider">
    ${restorePanel(ui)}
  </div>`;

  const dataCard = `<div class="card form-card">
    <h3>Dados neste dispositivo</h3>
    <p class="help">Resumo do documento atual: ${summary.categories} categoria(s), ${summary.cards} cartão(ões), ${summary.entries} lançamento(s), ${summary.purchases} compra(s) parcelada(s), ${summary.recurring} recorrência(s), ${summary.receivables} recebível(is), ${summary.goals} objetivo(s) e ${summary.assets} investimento(s).</p>
    <div class="data-actions">
      <div class="data-action-row">
        <div>
          <strong>Carregar dados de exemplo</strong>
          <p class="help">Substitui os dados atuais por um cenário sintético completo (mês, compras, recorrências, reembolsáveis, reservas e rendimento). Um snapshot local é guardado antes.</p>
        </div>
        <button type="button" class="btn" data-action="load-demo">Carregar exemplo</button>
      </div>
      <div class="data-action-row">
        <div>
          <strong>Reiniciar dados</strong>
          <p class="help">Deixa o documento vazio, mantendo as categorias padrão. Um snapshot local é guardado antes; ainda assim, exporte um backup se quiser guardar o histórico fora do navegador.</p>
        </div>
        <button type="button" class="btn btn-danger-outline" data-action="reset-data">Reiniciar dados</button>
      </div>
    </div>
  </div>`;

  const privacyNote = `<p class="privacy-note">${icon('shield', 18)} <span>O app não faz requisições externas: scripts, fontes e dados ficam no seu dispositivo. A senha do backup não é armazenada. Este navegador é a fronteira de segurança dos dados em repouso.</span></p>`;

  return `${head}
    <section class="section" aria-labelledby="backup-title">
      ${sectionHead({ id: 'backup-title', title: 'Backup e restauração', subtitle: 'Exporte para um arquivo criptografado ou restaure a partir de um backup seu.' })}
      ${backupCard}
    </section>

    <section class="section" aria-labelledby="data-title">
      ${sectionHead({ id: 'data-title', title: 'Dados de exemplo e reinício', subtitle: 'Para testar ou recomeçar sem tocar em backup.' })}
      ${dataCard}
      ${privacyNote}
    </section>

    <section class="section" aria-labelledby="registry-title">
      ${sectionHead({ id: 'registry-title', title: 'Cadastros', subtitle: 'Categorias, cartões, devedores e regras de classificação.' })}
      <div class="manage-grid">
        ${categoriesCard(state)}
        ${cardsCard(state)}
        ${debtorsCard(state)}
        ${rulesCard(state)}
      </div>
    </section>`;
}

export { formatBRL, emptyState };
