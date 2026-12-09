/**
 * YouTube Organizer PRO - Main Application
 * Gestão de 100+ canais com Kanban, alertas, biblioteca e equipe
 */
(function() {
'use strict';

// ============================================
// Constants
// ============================================
const STORAGE_KEYS = {
  channels: 'yt_organizer_channels',
  scripts: 'yt_organizer_scripts',
  assets: 'yt_organizer_assets',
  team: 'yt_organizer_team',
  settings: 'yt_organizer_settings'
};

const STATUS_LABELS = {
  idea: 'Ideia', scripting: 'Roteiro', filming: 'Narração', media: 'Seleção de Mídias',
  editing: 'Edição', thumbnail: 'Thumbnail', review: 'Revisão', adjustments: 'Ajustes',
  approved: 'Aprovado', ready: 'Agendado', published: 'Publicado'
};

const CHANNEL_STATUS_LABELS = {
  active: '🟢 Ativo',
  growing: '📈 Crescimento',
  monetized: '💰 Monetizado',
  paused: '⏸️ Pausado',
  sold: 'Vendido', archived: 'Arquivado'
};

const ROLE_LABELS = {
  manager: '👔 Gestor',
  scriptwriter: '✏️ Roteirista',
  editor: '✂️ Editor',
  designer: '🎨 Designer',
  uploader: '📤 Uploader',
  strategist: '📊 Estrategista'
};

const ASSET_TYPE_LABELS = {
  prompts: '🤖 Prompt IA',
  ctas: '📣 CTA Padrão',
  templates: '🎨 Template',
  links: '🔗 Link Útil'
};

let state = {
  channels: [],
  scripts: [],
  assets: [],
  team: [],
  settings: {},
  rpmSettings: {},
  snapshots: [],
  alerts: [],
  currentView: 'dashboard',
  editingScriptId: null,
  currentAssetTab: 'prompts'
};

const M = window.OrganizerMetrics;
let serverRevision = 0, csrf = '', connection = {}, saving = Promise.resolve(), pendingWrites = 0, saveFailed = false;
let period = 30, channelPage = 1, channelMode = 'table', selectedChannel = null, detailTab = 'overview';
let calendarDate = new Date(), calendarMode = 'month';
const $ = id => document.getElementById(id);
const num = value => value === null || value === undefined || value === '' ? '—' : new Intl.NumberFormat('pt-BR', {notation: Number(value) >= 100000 ? 'compact' : 'standard', maximumFractionDigits: 1}).format(Number(value));
const money = value => value === null || value === undefined ? 'Dados insuficientes' : new Intl.NumberFormat('pt-BR',{style:'currency',currency:'USD'}).format(value);
function generateId() { return crypto.randomUUID(); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function safeUrl(value) { try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } }
function dateKey(date = new Date()) { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(date); }
function formatDate(value) { if (!value) return '—'; const date = new Date(value.length === 10 ? value + 'T12:00:00-03:00' : value); return Number.isNaN(+date) ? '—' : date.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}); }
function timestamp(value) { return value ? new Date(value).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}) : 'Sem coleta'; }
function daysSince(value) { if (!value) return null; return Math.max(0, Math.floor((Date.now() - new Date(value.length === 10 ? value+'T12:00:00-03:00' : value))/M.DAY)); }
function isOverdue(project) { return !!project.deadline && project.deadline < dateKey() && project.status !== 'published'; }
function updateStorageStatus(ok) { if ($('storageStatus')) { $('storageStatus').textContent = ok ? '✓ Gravado no servidor local' : 'Alterações não gravadas'; $('storageStatus').style.color = ok ? 'var(--color-success)' : 'var(--color-danger)'; } }
async function api(path, options = {}) {
  const response = await fetch(path, { credentials:'same-origin', ...options, headers: {'Content-Type':'application/json','X-CSRF-Token':csrf,...options.headers} });
  let data;
  try { data = await response.json(); } catch { throw new Error('Servidor indisponível. Inicie com python -m server.app.'); }
  if (!response.ok) { const error = new Error(data.error || 'Falha na requisição'); error.status = response.status; throw error; }
  return data;
}
function serializedState() { return { channels:state.channels, scripts:state.scripts, assets:state.assets, team:state.team, settings:state.settings, rpmSettings:state.rpmSettings, alerts:state.alerts }; }
function adopt(data) { for (const key of ['channels','scripts','assets','team','settings','rpmSettings','snapshots','alerts','syncRuns','audit','youtubeVideos']) state[key] = data[key] || (['settings','rpmSettings'].includes(key) ? {} : []); serverRevision = data.revision; }
function saveData() {
  if (saveFailed) return Promise.resolve(false);
  const payload = structuredClone(serializedState()); pendingWrites++;
  $('storageStatus').textContent = 'Gravando…';
  saving = saving.then(async () => {
    if (saveFailed) return false;
    try {
      const data = await api('/api/state',{method:'PUT',body:JSON.stringify({state:payload, revision:serverRevision})});
      serverRevision = data.revision;
      return true;
    } catch (error) {
      saveFailed = true; updateStorageStatus(false);
      $('saveError').classList.remove('hidden');
      $('saveError').innerHTML = `<div><strong>Não foi possível gravar.</strong> ${escapeHtml(error.message)}<br>Exporte suas alterações antes de recarregar.</div><button id="recoverExport" class="btn btn-secondary">Exportar alterações</button><button id="recoverReload" class="btn btn-secondary">Recarregar servidor</button>`;
      $('recoverExport').onclick = exportBackup; $('recoverReload').onclick = () => { if (confirm('Recarregar descarta as alterações não gravadas. Já exportou o backup?')) location.reload(); };
      document.querySelectorAll('form:not(#authForm) input,form:not(#authForm) select,form:not(#authForm) textarea,form:not(#authForm) button,.kanban-card').forEach(el => { el.disabled = true; el.draggable = false; });
      showToast('Falha ao gravar. Use a faixa de recuperação.', 'error');
      return false;
    } finally { pendingWrites--; if (!pendingWrites && !saveFailed) updateStorageStatus(true); }
  });
  return saving;
}
async function loadData() {
  const form = $('authForm');
  let session;
  try { session = await api('/api/session'); }
  catch (error) { $('authTitle').textContent = 'Inicie o servidor local'; $('authDescription').textContent = 'Execute Iniciar.ps1 ou python -m server.app nesta pasta e acesse http://127.0.0.1:8765.'; $('authError').textContent = error.message; throw error; }
  if (!session.authenticated) {
    $('authTitle').textContent = session.setupRequired ? 'Configure seu administrador' : 'Bem-vindo de volta';
    $('authDescription').textContent = session.setupRequired ? 'Crie uma senha com pelo menos 12 caracteres para proteger sua operação local.' : 'Entre para acessar seus canais e projetos.';
    $('confirmPasswordGroup').classList.toggle('hidden',!session.setupRequired);
    $('adminConfirmPassword').required = session.setupRequired;
    $('adminPassword').autocomplete = session.setupRequired ? 'new-password' : 'current-password';
    $('authSubmit').disabled = false; $('authSubmit').textContent = session.setupRequired ? 'Criar administrador' : 'Entrar';
    session = await new Promise(resolve => {
      form.onsubmit = async event => {
        event.preventDefault(); $('authSubmit').disabled = true; $('authError').textContent = '';
        try { const result = await api(session.setupRequired ? '/api/setup' : '/api/login',{method:'POST',body:JSON.stringify({password:$('adminPassword').value,confirmPassword:$('adminConfirmPassword').value})}); form.reset(); resolve(result); }
        catch(error) { $('authError').textContent = error.message; $('authSubmit').disabled = false; }
      };
    });
  }
  csrf = session.csrf;
  adopt(await api('/api/state'));
  connection = await api('/api/status');
  $('authGate').classList.add('hidden');
  $('authGate').setAttribute('aria-hidden','true');
  document.querySelector('.app-container').removeAttribute('inert');
  updateStorageStatus(true);
}
function recordHistory(project, action, from, to) {
  project.history = [...(project.history || []),{id:generateId(),action,from,to,at:new Date().toISOString(),actor:'Administrador'}].slice(-500);
}


// ============================================
// Toast
// ============================================
function showToast(message, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast ' + type;
  toast.classList.remove('hidden');
  void toast.offsetWidth;
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.classList.add('hidden'), 300);
  }, 3000);
}

// ============================================
// Navigation
// ============================================
function initNavigation() {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      switchView(view);
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      item.classList.add('active');
    });
  });
}

function switchView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === viewName || (viewName === 'channel-detail' && n.dataset.view === 'channels')));
  document.getElementById('breadcrumb').textContent = document.querySelector('.nav-item.active .nav-label')?.textContent || 'Canal';
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(viewName);
  if (target) target.classList.add('active');
  refreshCurrentView();
}

function refreshCurrentView() {
  switch (state.currentView) {
    case 'dashboard': renderDashboard(); break;
    case 'channels': populateChannelFilters(); renderChannels(); break;
    case 'kanban': renderKanban(); populateKanbanFilters(); break;
    case 'editor':
      if (!pendingWrites && !saveFailed) {
        api('/api/state').then(fresh => {
          if (fresh && fresh.revision !== serverRevision) { adopt(fresh); }
          renderEditorPortal();
        }).catch(() => renderEditorPortal());
      } else {
        renderEditorPortal();
      }
      break;
    case 'creation': populateCreationSelects(); break;
    case 'scripts': renderScriptsList(); populateScriptFilters(); break;
    case 'assets': renderAssets(); break;
    case 'team': renderTeam(); break;
    case 'financial': renderFinancial(); break;
    case 'calendar': renderCalendar(); break;
    case 'alerts': renderAlertsView(); break;
    case 'analytics': renderAnalytics(); break;
    case 'channel-detail': renderChannelDetail(); break;
    case 'automation': renderAutomation(); break;
    case 'jarvis': window.JarvisPanel?.open(state.channels); break;
    case 'settings': renderSettingsStatus(); break;
  }
}

// ============================================
// Dashboard
// ============================================
function initChannelModal() {
  const modal = document.getElementById('channelModal');
  const form = document.getElementById('channelForm');
  const overlay = modal.querySelector('.modal-overlay');

  const closeModal = () => {
    modal.classList.add('hidden');
    form.reset();
    document.getElementById('channelId').value = '';
    document.getElementById('deleteChannelBtn').style.display = 'none';
  };

  document.getElementById('addChannelBtn').addEventListener('click', () => {
    document.getElementById('channelModalTitle').textContent = 'Novo Canal';
    populateManagerSelect();
    modal.classList.remove('hidden');
  });

  document.getElementById('closeChannelModal').addEventListener('click', closeModal);
  document.getElementById('cancelChannelBtn').addEventListener('click', closeModal);
  overlay.addEventListener('click', closeModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await saveChannel()) closeModal();
  });

  document.getElementById('deleteChannelBtn').addEventListener('click', async () => {
    const id = document.getElementById('channelId').value;
    if (confirm('Arquivar este canal? Projetos e histórico serão preservados.')) {
      const channel = state.channels.find(c => c.id === id);
      if (channel) channel.status = 'archived';
      if (!await saveData()) return;
      showToast('Canal arquivado', 'success');
      closeModal();
      renderChannels();
    }
  });
}

function populateManagerSelect() {
  const select = document.getElementById('channelManager');
  const current = select.value;
  select.innerHTML = '<option value="">Selecione...</option>' +
    state.team.map(m => `<option value="${m.id}">${escapeHtml(m.name)} (${escapeHtml(ROLE_LABELS[m.role] || m.role)})</option>`).join('');
  if (current) select.value = current;
}

function openChannelModal(channelId) {
  const channel = state.channels.find(c => c.id === channelId);
  if (!channel) return;
  populateManagerSelect();
  document.getElementById('channelId').value = channel.id;
  document.getElementById('channelName').value = channel.name;
  document.getElementById('channelAccount').value = channel.account || '';
  document.getElementById('channelBrandAccount').value = channel.brandAccount || '';
  document.getElementById('channelNiche').value = channel.niche || '';
  document.getElementById('channelCategory').value = channel.category || '';
  document.getElementById('channelManager').value = channel.manager || '';
  document.getElementById('channelStatus').value = channel.status || 'active';
  document.getElementById('channelMonthlyGoal').value = channel.monthlyGoal || '';
  document.getElementById('channelLastPost').value = channel.lastPost || '';
  document.getElementById('channelUrl').value = channel.url || '';
  document.getElementById('channelNotes').value = channel.notes || '';
  for (const [el,field] of [['channelYoutubeId','channelId'],['channelLanguage','language'],['channelCountry','country'],['channelFrequency','frequency'],['channelMonetization','monetization']]) document.getElementById(el).value = channel[field] || (field === 'monetization' ? 'unknown' : '');
  document.getElementById('channelModalTitle').textContent = 'Editar Canal';
  document.getElementById('deleteChannelBtn').style.display = 'inline-flex';
  document.getElementById('channelModal').classList.remove('hidden');
}

async function saveChannel() {
  const id = document.getElementById('channelId').value;
  const data = {
    name: document.getElementById('channelName').value.trim(),
    account: document.getElementById('channelAccount').value.trim(),
    brandAccount: document.getElementById('channelBrandAccount').value.trim(),
    niche: document.getElementById('channelNiche').value.trim(),
    category: document.getElementById('channelCategory').value.trim(),
    manager: document.getElementById('channelManager').value,
    status: document.getElementById('channelStatus').value,
    monthlyGoal: document.getElementById('channelMonthlyGoal').value,
    lastPost: document.getElementById('channelLastPost').value,
    url: document.getElementById('channelUrl').value.trim(),
    notes: document.getElementById('channelNotes').value.trim(),
    channelId: document.getElementById('channelYoutubeId').value.trim(), language: document.getElementById('channelLanguage').value.trim(), country: document.getElementById('channelCountry').value.trim(), frequency: document.getElementById('channelFrequency').value.trim(), monetization: document.getElementById('channelMonetization').value
  };

  if (!data.name) {
    showToast('Nome é obrigatório', 'error');
    return;
  }

  if (data.channelId && !/^UC[\w-]{22}$/.test(data.channelId)) return showToast('YouTube Channel ID inválido', 'error');
  if (data.channelId && state.channels.some(c => c.id !== id && c.channelId === data.channelId)) return showToast('Channel ID já cadastrado', 'error');
  if (data.url && !safeUrl(data.url)) return showToast('URL inválida', 'error');
  if (id) {
    const idx = state.channels.findIndex(c => c.id === id);
    if (idx !== -1) {
      state.channels[idx] = { ...state.channels[idx], ...data };

    }
  } else {
    state.channels.push({ id: generateId(), ...data, createdAt: new Date().toISOString() });

  }
  if (!await saveData()) return false;
  showToast('Dados gravados no servidor', 'success');
  refreshCurrentView();
  return true;
}

function initChannelFilters() {
  document.getElementById('channelFilterNiche')?.addEventListener('change', renderChannels);
  document.getElementById('channelFilterStatus')?.addEventListener('change', renderChannels);
}

// ============================================
// Kanban
// ============================================
function populateKanbanFilters() {
  const chFilter = document.getElementById('kanbanFilterChannel');
  const asFilter = document.getElementById('kanbanFilterAssignee');
  const curCh = chFilter.value;
  const curAs = asFilter.value;

  chFilter.innerHTML = '<option value="">Todos os Canais</option>' +
    state.channels.filter(c => c.status !== 'archived' || state.editingScriptId).map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  asFilter.innerHTML = '<option value="">Todos os Responsáveis</option>' +
    state.team.map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('');

  if (curCh) chFilter.value = curCh;
  if (curAs) asFilter.value = curAs;
}

function renderKanban() {
  const chFilter = document.getElementById('kanbanFilterChannel')?.value || '';
  const asFilter = document.getElementById('kanbanFilterAssignee')?.value || '';

  let scripts = [...state.scripts];
  if (chFilter) scripts = scripts.filter(s => s.channelId === chFilter);
  if (asFilter) scripts = scripts.filter(s => s.assignee === asFilter);

  const statuses = ['idea', 'scripting', 'filming', 'media', 'editing', 'thumbnail', 'review', 'adjustments', 'approved', 'ready', 'published'];
  statuses.forEach(status => {
    const container = document.getElementById('kanban-' + status);
    const countEl = document.getElementById('count-' + status);
    const items = scripts.filter(s => s.status === status);
    countEl.textContent = items.length;

    container.innerHTML = items.map(s => {
      const ch = state.channels.find(c => c.id === s.channelId);
      const assignee = state.team.find(m => m.id === s.assignee);
      const overdue = s.deadline && isOverdue(s) && s.status !== 'published';
      const priorityClass = s.priority === 'urgent' ? 'priority-urgent' : s.priority === 'high' ? 'priority-high' : '';

      return `<div class="kanban-card ${priorityClass}" draggable="true" data-script-id="${s.id}">
        <div class="kanban-card-title">${escapeHtml(s.title)}</div>
        <div class="kanban-card-meta">
          <span class="kanban-card-channel">📺 ${ch ? escapeHtml(ch.name) : '?'}</span>
          ${s.deadline ? `<span class="${overdue ? 'kanban-card-deadline' : ''}">🎯 ${formatDate(s.deadline)}${overdue ? ' (ATRASADO)' : ''}</span>` : ''}
          ${assignee ? `<span class="kanban-card-assignee">👤 ${escapeHtml(assignee.name)}</span>` : ''}
        </div>
      </div>`;
    }).join('');
  });

  initDragAndDrop();
}

function initDragAndDrop() {
  const cards = document.querySelectorAll('.kanban-card');
  const columns = document.querySelectorAll('.kanban-cards');

  cards.forEach(card => {
    card.addEventListener('dragstart', (e) => {
      card.classList.add('dragging');
      e.dataTransfer.setData('text/plain', card.dataset.scriptId);
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('click', () => openScriptModal(card.dataset.scriptId));
  });

  columns.forEach(col => {
    if (col.dataset.bound) return;
    col.dataset.bound = 'true';
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const scriptId = e.dataTransfer.getData('text/plain');
      const newStatus = col.closest('.kanban-column').dataset.status;
      const script = state.scripts.find(s => s.id === scriptId);
      if (script && script.status !== newStatus) {
        recordHistory(script, 'Etapa alterada', script.status, newStatus);
        script.status = newStatus;
        script.updatedAt = new Date().toISOString();
        if (newStatus === 'published') {
          const ch = state.channels.find(c => c.id === script.channelId);
          if (ch) {
            ch.lastPost = dateKey();
          }
        }
        if (!await saveData()) return;
        renderKanban();
        showToast(`Movido para ${STATUS_LABELS[newStatus]}`, 'success');
      }
    });
  });
}

function initKanbanFilters() {
  document.getElementById('kanbanFilterChannel')?.addEventListener('change', renderKanban);
  document.getElementById('kanbanFilterAssignee')?.addEventListener('change', renderKanban);
}

// ============================================
// Creation Form
// ============================================
function populateCreationSelects() {
  const chSelect = document.getElementById('videoChannel');
  const asSelect = document.getElementById('videoAssignee');
  const curCh = chSelect.value;
  const curAs = asSelect.value;

  chSelect.innerHTML = '<option value="">Selecione um canal</option>' +
    state.channels.filter(c => c.status !== 'archived' || state.editingScriptId).map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  asSelect.innerHTML = '<option value="">Selecione...</option>' +
    state.team.map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('');

  if (curCh) chSelect.value = curCh;
  if (curAs) asSelect.value = curAs;
}

function initCreationForm() {
  const form = document.getElementById('creationForm');
  document.getElementById('clearFormBtn').addEventListener('click', () => {
    form.reset();
    state.editingScriptId = null;
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    saveScript();
  });
}

async function saveScript() {
  const data = {
    title: document.getElementById('videoTitle').value.trim(),
    channelId: document.getElementById('videoChannel').value,
    account: document.getElementById('videoAccount').value.trim(),
    assignee: document.getElementById('videoAssignee').value,
    priority: document.getElementById('videoPriority').value,
    tags: document.getElementById('videoTags').value.split(',').map(t => t.trim()).filter(Boolean),
    description: document.getElementById('videoDescription').value.trim(),
    script: document.getElementById('videoScript').value.trim(),
    language: document.getElementById('videoLanguage').value.trim(), expectedDuration: document.getElementById('videoDuration').value, audioUrl: document.getElementById('videoAudioUrl').value.trim(), thumbnailUrl: document.getElementById('videoThumbnailUrl').value.trim(), materialsUrl: document.getElementById('videoMaterialsUrl').value.trim(),
    status: document.getElementById('videoStatus').value,
    scheduledDate: document.getElementById('videoDate').value || null,
    deadline: document.getElementById('videoDeadline').value || null,
    checklist: {
      thumbnail: document.getElementById('checkThumbnail').checked,
      tags: document.getElementById('checkTags').checked,
      description: document.getElementById('checkDescription').checked,
      endscreen: document.getElementById('checkEndscreen').checked
    }
  };

  if (!data.title || !data.channelId) {
    showToast('Título e canal são obrigatórios', 'error');
    return;
  }

  if ([data.audioUrl,data.thumbnailUrl,data.materialsUrl].some(v => v && !safeUrl(v))) return showToast('Use links HTTP ou HTTPS válidos', 'error');
  if (state.editingScriptId) {
    const idx = state.scripts.findIndex(s => s.id === state.editingScriptId);
    if (idx !== -1) {
      recordHistory(state.scripts[idx], 'Projeto atualizado', state.scripts[idx].status, data.status);
      state.scripts[idx] = { ...state.scripts[idx], ...data, updatedAt: new Date().toISOString() };

    }
    state.editingScriptId = null;
  } else {
    state.scripts.push({ id: generateId(), ...data, createdAt: new Date().toISOString() });

  }

  if (data.status === 'published') { const ch = state.channels.find(c => c.id === data.channelId); if (ch) ch.lastPost = data.scheduledDate && data.scheduledDate <= dateKey() ? data.scheduledDate : dateKey(); }
  if (!await saveData()) return false;
  showToast('Dados gravados no servidor', 'success');
  document.getElementById('creationForm').reset();
  switchView('kanban');
  return true;
}

function loadScriptForEditing(scriptId) {
  const s = state.scripts.find(x => x.id === scriptId);
  if (!s) return;
  populateCreationSelects();
  state.editingScriptId = scriptId;
  document.getElementById('videoTitle').value = s.title;
  document.getElementById('videoChannel').value = s.channelId;
  document.getElementById('videoAccount').value = s.account || '';
  document.getElementById('videoAssignee').value = s.assignee || '';
  document.getElementById('videoPriority').value = s.priority || 'normal';
  document.getElementById('videoTags').value = (s.tags || []).join(', ');
  document.getElementById('videoDescription').value = s.description || '';
  document.getElementById('videoScript').value = s.script || '';
  for (const [el,field] of [['videoLanguage','language'],['videoDuration','expectedDuration'],['videoAudioUrl','audioUrl'],['videoThumbnailUrl','thumbnailUrl'],['videoMaterialsUrl','materialsUrl']]) document.getElementById(el).value = s[field] || '';
  document.getElementById('videoStatus').value = s.status || 'idea';
  document.getElementById('videoDate').value = s.scheduledDate || '';
  document.getElementById('videoDeadline').value = s.deadline || '';
  document.getElementById('checkThumbnail').checked = s.checklist?.thumbnail || false;
  document.getElementById('checkTags').checked = s.checklist?.tags || false;
  document.getElementById('checkDescription').checked = s.checklist?.description || false;
  document.getElementById('checkEndscreen').checked = s.checklist?.endscreen || false;
  switchView('creation');
}

// ============================================
// Scripts List
// ============================================
function populateScriptFilters() {
  const chFilter = document.getElementById('filterChannel');
  const cur = chFilter.value;
  chFilter.innerHTML = '<option value="">Todos os Canais</option>' +
    state.channels.filter(c => c.status !== 'archived' || state.editingScriptId).map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  if (cur) chFilter.value = cur;
}

function renderScriptsList() {
  const container = document.getElementById('scriptsList');
  const chFilter = document.getElementById('filterChannel').value;
  const stFilter = document.getElementById('filterStatus').value;

  let filtered = [...state.scripts];
  if (chFilter) filtered = filtered.filter(s => s.channelId === chFilter);
  if (stFilter) filtered = filtered.filter(s => s.status === stFilter);
  filtered.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));

  if (filtered.length === 0) {
    container.innerHTML = '<p class="empty-state">Nenhum roteiro encontrado</p>';
    return;
  }

  container.innerHTML = filtered.map(s => {
    const ch = state.channels.find(c => c.id === s.channelId);
    const assignee = state.team.find(m => m.id === s.assignee);
    return `<div class="script-card status-${s.status}" data-script-id="${s.id}">
      <div class="script-card-header">
        <span class="script-title">${escapeHtml(s.title)}</span>
        <span class="script-status">${escapeHtml(STATUS_LABELS[s.status] || s.status)}</span>
      </div>
      <div class="script-meta">
        <span>📺 ${ch ? escapeHtml(ch.name) : '?'}</span>
        <span>📅 ${formatDate(s.updatedAt || s.createdAt)}</span>
        ${assignee ? `<span>👤 ${escapeHtml(assignee.name)}</span>` : ''}
        ${s.priority === 'urgent' ? '<span>🚨 Urgente</span>' : ''}
        ${s.deadline ? `<span>🎯 ${formatDate(s.deadline)}</span>` : ''}
      </div>
    </div>`;
  }).join('');

  container.querySelectorAll('.script-card').forEach(card => {
    card.addEventListener('click', () => openScriptModal(card.dataset.scriptId));
  });
}

function initScriptFilters() {
  document.getElementById('filterChannel')?.addEventListener('change', renderScriptsList);
  document.getElementById('filterStatus')?.addEventListener('change', renderScriptsList);
}

// ============================================
// Script Modal
// ============================================
function initScriptModal() {
  const modal = document.getElementById('scriptModal');
  const overlay = modal.querySelector('.modal-overlay');
  const close = () => modal.classList.add('hidden');

  document.getElementById('closeScriptModal').addEventListener('click', close);
  document.getElementById('closeScriptViewBtn').addEventListener('click', close);
  overlay.addEventListener('click', close);

  document.getElementById('editScriptBtn').addEventListener('click', () => {
    const id = modal.dataset.scriptId;
    close();
    loadScriptForEditing(id);
  });

  document.getElementById('deleteScriptBtn').addEventListener('click', async () => {
    const id = modal.dataset.scriptId;
    if (confirm('Excluir este roteiro?')) {
      state.scripts = state.scripts.filter(s => s.id !== id);
      if (!await saveData()) return;
      showToast('Roteiro excluído', 'success');
      close();
      refreshCurrentView();
    }
  });
}

function openScriptModal(scriptId) {
  const s = state.scripts.find(x => x.id === scriptId);
  if (!s) return;
  const modal = document.getElementById('scriptModal');
  const body = document.getElementById('scriptModalBody');
  const ch = state.channels.find(c => c.id === s.channelId);
  const assignee = state.team.find(m => m.id === s.assignee);

  modal.dataset.scriptId = scriptId;
  document.getElementById('scriptModalTitle').textContent = s.title;

  const tagsHtml = s.tags?.length > 0
    ? `<div class="tags-list">${s.tags.map(t => `<span class="tag-item">${escapeHtml(t)}</span>`).join('')}</div>`
    : '<span style="color:var(--color-text-muted)">Sem tags</span>';

  const checklistHtml = s.checklist ? `
    <div class="checklist-item ${s.checklist.thumbnail ? 'checked' : 'unchecked'}">${s.checklist.thumbnail ? '✅' : '⬜'} Thumbnail pronta</div>
    <div class="checklist-item ${s.checklist.tags ? 'checked' : 'unchecked'}">${s.checklist.tags ? '✅' : '⬜'} Tags otimizadas</div>
    <div class="checklist-item ${s.checklist.description ? 'checked' : 'unchecked'}">${s.checklist.description ? '✅' : '⬜'} Descrição com links</div>
    <div class="checklist-item ${s.checklist.endscreen ? 'checked' : 'unchecked'}">${s.checklist.endscreen ? '✅' : '⬜'} Endscreen configurado</div>
  ` : '';

  body.innerHTML = `
    <div class="script-detail-section"><div class="script-detail-label">Status</div><div class="script-detail-value">${escapeHtml(STATUS_LABELS[s.status] || s.status)}</div></div>
    <div class="script-detail-section"><div class="script-detail-label">Canal</div><div class="script-detail-value">${ch ? escapeHtml(ch.name) : '?'}</div></div>
    ${assignee ? `<div class="script-detail-section"><div class="script-detail-label">Responsável</div><div class="script-detail-value">${escapeHtml(assignee.name)}</div></div>` : ''}
    ${s.priority && s.priority !== 'normal' ? `<div class="script-detail-section"><div class="script-detail-label">Prioridade</div><div class="script-detail-value">${s.priority === 'urgent' ? '🚨 Urgente' : '⚡ Alta'}</div></div>` : ''}
    ${s.account ? `<div class="script-detail-section"><div class="script-detail-label">Conta</div><div class="script-detail-value">${escapeHtml(s.account)}</div></div>` : ''}
    ${s.scheduledDate ? `<div class="script-detail-section"><div class="script-detail-label">Data de Publicação</div><div class="script-detail-value">${formatDate(s.scheduledDate)}</div></div>` : ''}
    ${s.deadline ? `<div class="script-detail-section"><div class="script-detail-label">Prazo de Entrega</div><div class="script-detail-value">${formatDate(s.deadline)}</div></div>` : ''}
    <div class="script-detail-section"><div class="script-detail-label">Tags</div><div class="script-detail-value">${tagsHtml}</div></div>
    ${s.checklist ? `<div class="script-detail-section"><div class="script-detail-label">Checklist de Qualidade</div><div class="script-detail-value">${checklistHtml}</div></div>` : ''}
    ${s.description ? `<div class="script-detail-section"><div class="script-detail-label">Descrição</div><div class="script-detail-value preformatted">${escapeHtml(s.description)}</div></div>` : ''}
    ${s.script ? `<div class="script-detail-section"><div class="script-detail-label">Roteiro</div><div class="script-detail-value preformatted">${escapeHtml(s.script)}</div></div>` : ''}
    <div class="script-detail-section"><div class="script-detail-label">Criado em</div><div class="script-detail-value">${formatDate(s.createdAt)}</div></div>
    ${s.updatedAt ? `<div class="script-detail-section"><div class="script-detail-label">Atualizado</div><div class="script-detail-value">${formatDate(s.updatedAt)}</div></div>` : ''}
  `;
  renderProjectExtras(s, body);
  modal.classList.remove('hidden');
}

// ============================================
// Assets Library
// ============================================
function initAssets() {
  document.querySelectorAll('.asset-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.asset-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      state.currentAssetTab = tab.dataset.tab;
      renderAssets();
    });
  });

  const modal = document.getElementById('assetModal');
  const form = document.getElementById('assetForm');
  const overlay = modal.querySelector('.modal-overlay');
  const close = () => { modal.classList.add('hidden'); form.reset(); document.getElementById('assetId').value = ''; };

  document.getElementById('addAssetBtn').addEventListener('click', () => {
    document.getElementById('assetModalTitle').textContent = 'Novo Ativo';
    document.getElementById('assetType').value = state.currentAssetTab;
    modal.classList.remove('hidden');
  });
  document.getElementById('closeAssetModal').addEventListener('click', close);
  document.getElementById('cancelAssetBtn').addEventListener('click', close);
  overlay.addEventListener('click', close);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await saveAsset()) close();
  });
}

function renderAssets() {
  const container = document.getElementById('assetsContainer');
  const filtered = state.assets.filter(a => a.type === state.currentAssetTab);

  if (filtered.length === 0) {
    container.innerHTML = '<p class="empty-state">Nenhum ativo nesta categoria</p>';
    return;
  }

  container.innerHTML = filtered.map(a => `
    <div class="asset-card" data-asset-id="${a.id}">
      <div class="asset-card-type">${escapeHtml(ASSET_TYPE_LABELS[a.type] || a.type)}</div>
      <div class="asset-card-name">${escapeHtml(a.name)}</div>
      <div class="asset-card-preview">${escapeHtml(a.content)}</div>
      ${a.tags?.length > 0 ? `<div class="asset-card-tags">${a.tags.map(t => `<span class="asset-tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
    </div>
  `).join('');

  container.querySelectorAll('.asset-card').forEach(card => {
    card.addEventListener('click', () => openAssetModal(card.dataset.assetId));
  });
}

function openAssetModal(assetId) {
  const a = state.assets.find(x => x.id === assetId);
  if (!a) return;
  document.getElementById('assetId').value = a.id;
  document.getElementById('assetType').value = a.type;
  document.getElementById('assetName').value = a.name;
  document.getElementById('assetContent').value = a.content;
  document.getElementById('assetTags').value = (a.tags || []).join(', ');
  document.getElementById('assetModalTitle').textContent = 'Editar Ativo';
  document.getElementById('assetModal').classList.remove('hidden');
}

async function saveAsset() {
  const id = document.getElementById('assetId').value;
  const data = {
    type: document.getElementById('assetType').value,
    name: document.getElementById('assetName').value.trim(),
    content: document.getElementById('assetContent').value.trim(),
    tags: document.getElementById('assetTags').value.split(',').map(t => t.trim()).filter(Boolean)
  };

  if (!data.name || !data.content) {
    showToast('Nome e conteúdo obrigatórios', 'error');
    return;
  }

  if (id) {
    const idx = state.assets.findIndex(a => a.id === id);
    if (idx !== -1) {
      state.assets[idx] = { ...state.assets[idx], ...data };

    }
  } else {
    state.assets.push({ id: generateId(), ...data, createdAt: new Date().toISOString() });

  }
  if (!await saveData()) return false;
  showToast('Dados gravados no servidor', 'success');
  state.currentAssetTab = data.type;
  document.querySelectorAll('.asset-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === data.type);
  });
  renderAssets();
  return true;
}

// ============================================
// Team
// ============================================
function initTeam() {
  const modal = document.getElementById('memberModal');
  const form = document.getElementById('memberForm');
  const overlay = modal.querySelector('.modal-overlay');
  const close = () => { modal.classList.add('hidden'); form.reset(); document.getElementById('memberId').value = ''; };

  document.getElementById('addMemberBtn').addEventListener('click', () => {
    document.getElementById('memberModalTitle').textContent = 'Novo Membro';
    modal.classList.remove('hidden');
  });
  document.getElementById('closeMemberModal').addEventListener('click', close);
  document.getElementById('cancelMemberBtn').addEventListener('click', close);
  overlay.addEventListener('click', close);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await saveMember()) close();
  });
}

function renderTeam() {
  const container = document.getElementById('teamGrid');
  $('teamOperations')?.remove();
  if (state.team.length === 0) {
    container.innerHTML = '<p class="empty-state">Nenhum membro cadastrado</p>';
    return;
  }

  container.innerHTML = state.team.map(m => {
    const channelsCount = state.channels.filter(c => c.manager === m.id).length;
    const scriptsCount = state.scripts.filter(s => s.assignee === m.id).length;
    const initial = m.name.charAt(0).toUpperCase();
    return `<div class="member-card" data-member-id="${m.id}">
      <div class="member-avatar">${escapeHtml(initial)}</div>
      <div class="member-name">${escapeHtml(m.name)}</div>
      <div class="member-role">${escapeHtml(ROLE_LABELS[m.role] || m.role)}</div>
      <div class="member-stats">
        <div><span class="member-stat-value">${channelsCount}</span>canais</div>
        <div><span class="member-stat-value">${scriptsCount}</span>tarefas</div>
      </div>
    </div>`;
  }).join('');

  const operations = document.createElement('div');operations.id='teamOperations';operations.className='dashboard-secondary';
  const workload = Object.fromEntries(state.team.map(m=>[m.name,state.scripts.filter(s=>s.assignee===m.id&&s.status!=='published').length]));
  const activity=state.scripts.flatMap(p=>(p.history||[]).map(h=>({...h,title:p.title,projectId:p.id}))).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,12);
  operations.innerHTML=panel('Projetos pendentes por colaborador',bars(workload,'projetos pendentes'))+panel('Atividade registrada',activity.length?activity.map(h=>`<div class="activity-row"><button class="text-button" data-project="${h.projectId}">${escapeHtml(h.title)}</button> · ${escapeHtml(h.action)}<small>${timestamp(h.at)} · Administrador</small></div>`).join(''):empty('Sem atividade registrada'));
  container.after(operations);bindEntities(operations);icons();
  container.querySelectorAll('.member-card').forEach(card => {
    card.addEventListener('click', () => openMemberModal(card.dataset.memberId));
  });
}

function openMemberModal(memberId) {
  const m = state.team.find(x => x.id === memberId);
  if (!m) return;
  document.getElementById('memberId').value = m.id;
  document.getElementById('memberName').value = m.name;
  document.getElementById('memberRole').value = m.role;
  document.getElementById('memberEmail').value = m.email || '';
  document.getElementById('memberChannels').value = m.channelsCount || '';
  document.getElementById('memberModalTitle').textContent = 'Editar Membro';
  document.getElementById('memberModal').classList.remove('hidden');
}

async function saveMember() {
  const id = document.getElementById('memberId').value;
  const data = {
    name: document.getElementById('memberName').value.trim(),
    role: document.getElementById('memberRole').value,
    email: document.getElementById('memberEmail').value.trim(),
    channelsCount: document.getElementById('memberChannels').value
  };

  if (!data.name) {
    showToast('Nome obrigatório', 'error');
    return;
  }

  if (id) {
    const idx = state.team.findIndex(m => m.id === id);
    if (idx !== -1) {
      state.team[idx] = { ...state.team[idx], ...data };

    }
  } else {
    state.team.push({ id: generateId(), ...data, createdAt: new Date().toISOString() });

  }
  if (!await saveData()) return false;
  showToast('Dados gravados no servidor', 'success');
  renderTeam();
  return true;
}

// Administrative evolution. All charts and estimates use persisted records.
function formatNumber(value) { return num(value); }
function activeChannels() { return state.channels.filter(c => !['archived','sold','paused'].includes(c.status)); }
function monitoredChannels() { return state.channels.filter(c => c.status !== 'archived' && c.status !== 'sold'); }
function estimates(days = period, end = Date.now()) { return monitoredChannels().map(channel => ({channel,...M.estimate(channel,state.snapshots,state.rpmSettings,days,end)})); }
function summary(days = period, end) {
  const rows = estimates(days,end), measured = rows.filter(r => r.sufficient), priced = rows.filter(r => r.revenue !== null);
  return { rows, measured, priced, views: measured.length ? measured.reduce((s,r)=>s+r.views,0) : null, revenue: priced.length ? priced.reduce((s,r)=>s+r.revenue,0) : null };
}
function kpi(label, value, detail, icon='chart', tone='blue') { return `<article class="stat-card kpi"><span class="kpi-icon ${tone}" data-icon="${icon}"></span><div><div class="stat-label">${label}</div><div class="stat-value ${String(value).length > 17 ? 'small-value' : ''}">${value}</div><small>${detail || ''}</small></div></article>`; }
function empty(message, detail='') { return `<div class="empty-state"><span class="empty-symbol" data-icon="chart"></span><strong>${message}</strong><small>${detail}</small></div>`; }
function panel(title, body, action='') { return `<article class="panel"><div class="panel-heading"><h3>${title}</h3>${action}</div>${body}</article>`; }
function stamp() { const dates=state.snapshots.map(s=>s.collectedAt).sort(); return dates.length ? timestamp(dates.at(-1)) : 'Nenhuma coleta realizada'; }
function bars(group, label='canais') {
  const rows=Object.entries(group).sort((a,b)=>b[1]-a[1]), max=Math.max(...rows.map(r=>r[1]),1);
  if (!rows.length) return empty('Sem dados cadastrados');
  return `<div class="bars">${rows.slice(0,8).map(([name,value],i)=>`<div class="bar-row"><span>${escapeHtml(name)}</span><div class="bar-track"><i style="width:${value/max*100}%;--bar-color:${['#448cff','#9166f5','#28c5ae','#eeaa54','#ec719c'][i%5]}"></i></div><strong title="${label}">${num(value)}</strong></div>`).join('')}</div>`;
}
function groupChannels(field) { const group=Object.create(null); monitoredChannels().forEach(c=>{const key=c[field] || 'Não informado'; group[key]=(group[key]||0)+1;});return group; }
function historyChart(channelId) {
  const from=Date.now()-period*M.DAY;
  const rows=state.snapshots.filter(s=>(!channelId || s.channelId===channelId) && Date.parse(s.collectedAt)>=from);
  if (rows.length<2) return empty('Histórico em formação','O gráfico aparecerá após duas coletas reais.');
  // One series per channel. No addition of mismatched snapshots or fabricated daily values.
  const ids=[...new Set(rows.map(s=>s.channelId))].slice(0,5), palette=['#448cff','#9e77ff','#24c8a4','#f4b05a','#ef759f'];
  const series=ids.map(id=>{const r=rows.filter(s=>s.channelId===id).sort((a,b)=>Date.parse(a.collectedAt)-Date.parse(b.collectedAt));return {id,rows:r,base:Number(r[0].viewCount)};}).filter(s=>s.rows.length>=2);
  if(!series.length) return empty('Histórico em formação','São necessárias duas coletas do mesmo canal.');
  const minT=Math.min(...series.flatMap(s=>s.rows.map(r=>Date.parse(r.collectedAt)))), maxT=Math.max(...series.flatMap(s=>s.rows.map(r=>Date.parse(r.collectedAt))));
  const all=series.flatMap(s=>s.rows.map(r=>Number(r.viewCount)-s.base)), minV=Math.min(0,...all),maxV=Math.max(1,...all);
  const x=r=>55+(Date.parse(r.collectedAt)-minT)/Math.max(1,maxT-minT)*700, y=(v)=>205-(v-minV)/(maxV-minV)*175;
  return `<div class="chart-note">Variação desde a primeira coleta visível de cada canal • até 5 canais • passe sobre os pontos</div><svg class="metric-chart" viewBox="0 0 800 250" role="img" aria-label="Variação de visualizações entre coletas reais">${[0,.25,.5,.75,1].map(f=>`<line x1="55" x2="755" y1="${30+f*175}" y2="${30+f*175}" class="chart-grid"/><text x="48" y="${34+f*175}" text-anchor="end">${num(maxV-f*(maxV-minV))}</text>`).join('')}${series.map((s,i)=>`<polyline fill="none" stroke="${palette[i]}" stroke-width="2.5" points="${s.rows.map(r=>`${x(r)},${y(Number(r.viewCount)-s.base)}`).join(' ')}"/>${s.rows.map(r=>`<circle cx="${x(r)}" cy="${y(Number(r.viewCount)-s.base)}" r="4" fill="${palette[i]}"><title>${escapeHtml(state.channels.find(c=>c.id===s.id)?.name)} • ${timestamp(r.collectedAt)} • ${num(Number(r.viewCount)-s.base)} views acumuladas desde ${timestamp(s.rows[0].collectedAt)}</title></circle>`).join('')}`).join('')}<text x="55" y="235">${formatDate(new Date(minT).toISOString())}</text><text x="755" y="235" text-anchor="end">${formatDate(new Date(maxT).toISOString())}</text></svg><div class="chart-legend">${series.map((s,i)=>`<span><i style="background:${palette[i]}"></i>${escapeHtml(state.channels.find(c=>c.id===s.id)?.name || s.id)}</span>`).join('')}</div>`;
}
function rowsTable(rows) {
  if(!rows.length) return empty('Nenhum canal com dados neste período','Configure a API e acompanhe a cobertura das coletas.');
  return `<div class="table-scroll"><table><thead><tr><th>Canal</th><th>Views · ${period}d</th><th>Receita estimada</th><th>Cobertura</th></tr></thead><tbody>${rows.map(r=>`<tr><td><button class="text-button" data-channel="${r.channel.id}">${escapeHtml(r.channel.name)}</button><small>${escapeHtml(r.channel.niche || 'Sem nicho')}</small></td><td>${r.sufficient ? num(r.views) : '—'}</td><td>${r.revenue === null ? '<span class="muted">'+r.reason+'</span>' : money(r.revenue)}</td><td><span class="badge ${r.sufficient ? 'green' : ''}" title="${r.first ? `${timestamp(r.first)} a ${timestamp(r.last)}` : ''}">${r.sufficient ? 'Janela coberta ≈' : r.anomaly ? 'Anomalia' : 'Insuficiente'}</span></td></tr>`).join('')}</tbody></table></div>`;
}
function projectRows(projects) {
  return projects.length ? `<div class="task-list">${projects.map(s=>`<button class="task-row" data-project="${s.id}"><span class="task-marker ${isOverdue(s)?'late':''}"></span><span><strong>${escapeHtml(s.title)}</strong><small>${escapeHtml(state.channels.find(c=>c.id===s.channelId)?.name || '')} · ${escapeHtml(state.team.find(m=>m.id===s.assignee)?.name || 'Sem responsável')}</small></span><span class="badge ${isOverdue(s)?'orange':''}">${escapeHtml(STATUS_LABELS[s.status]||s.status)}</span><small>${formatDate(s.deadline || s.scheduledDate)}</small></button>`).join('')}</div>` : empty('Nenhum projeto neste período','Crie um projeto para organizar a produção.');
}
function renderDashboard() {
  const data=summary(), alerts=generatedAlerts(), delayed=state.scripts.filter(isOverdue).length;
  const ranked=data.rows.filter(r=>r.sufficient).sort((a,b)=>b.views-a.views).slice(0,5);
  const next=state.scripts.filter(s=>s.status!=='published' && (s.deadline||s.scheduledDate)).sort((a,b)=>(a.deadline||a.scheduledDate).localeCompare(b.deadline||b.scheduledDate)).slice(0,5);
  const day=summary(1), monthDays=(Date.now()-new Date(dateKey().slice(0,7)+'-01T00:00:00-03:00'))/M.DAY;
  const month=summary(monthDays);
  $('dashboardContent').innerHTML=`<div class="coverage-strip"><span class="status-dot ${connection.youtubeConfigured?'green':''}"></span>${connection.youtubeConfigured ? 'YouTube configurado' : 'YouTube não configurado'}<span>Última coleta: ${stamp()}</span><span>${data.measured.length}/${data.rows.length} canais com janela de ${period} dias</span></div><div class="stats-grid command-kpis">${kpi('Canais cadastrados',num(state.channels.length),`${activeChannels().length} ativos · ${state.channels.filter(c=>c.monetization==='confirmed').length} monetizados informados`,'channels')}${kpi('Visualizações · '+period+' dias',data.views===null?'Dados insuficientes':num(data.views),`Deltas aproximados · cobertura ${data.measured.length}/${data.rows.length}`,'chart','purple')}${kpi('Receita estimada · '+period+' dias',money(data.revenue),`${data.priced.length}/${data.rows.length} canais com histórico e RPM`,'wallet','green')}${kpi('Vídeos em produção',num(state.scripts.filter(s=>s.status!=='published').length),`${delayed} com prazo vencido`,'video','orange')}</div><div class="dashboard-main"><div>${panel('Crescimento de visualizações',historyChart())}</div><div>${panel('Distribuição por nicho',bars(groupChannels('niche')))}</div></div><div class="dashboard-secondary">${panel('Canais em destaque',rowsTable(ranked),'<button class="text-button" data-go="channels">Ver todos →</button>')}${panel('Próximas entregas e postagens',projectRows(next),'<button class="text-button" data-go="calendar">Ver calendário →</button>')}</div><div class="dashboard-tertiary">${panel('Idiomas dos canais',bars(groupChannels('language')))}${panel('Produção da operação',bars(Object.fromEntries(Object.entries(STATUS_LABELS).map(([key,label])=>[label,state.scripts.filter(s=>s.status===key).length])),'projetos'))}${panel('Alertas importantes',alerts.length?alerts.slice(0,4).map(a=>`<button class="alert-row" data-alert-target="${escapeHtml(a.id)}"><span class="status-dot ${a.severity==='critical'?'red':'orange'}"></span><span>${escapeHtml(a.message)}</span></button>`).join(''):empty('Nenhum alerta ativo'),'<button class="text-button" data-go="alerts">Ver todos →</button>')}</div><div class="operational-summary"><span>${num(state.scripts.filter(s=>s.status==='published').length)} vídeos publicados no sistema</span><span>Views públicas acumuladas: ${monitoredChannels().some(c=>c.totalViews!=null) ? num(monitoredChannels().reduce((sum,c)=>sum+Number(c.totalViews||0),0)) : 'Sem coleta'}</span><span>Estimativa · 24h: ${money(day.revenue)}</span><span>Estimativa no mês: ${money(month.revenue)}</span></div>`;
  bindEntities($('dashboardContent')); icons();
}
function options(id, values, placeholder) {
  const select=$(id), current=select.value;
  select.innerHTML=`<option value="">${placeholder}</option>`+values.map(v=>typeof v==='string'?`<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`:`<option value="${escapeHtml(v.id)}">${escapeHtml(v.name)}</option>`).join('');
  select.value=current;
}
function populateChannelFilters() {
  for(const [id,field,label] of [['channelFilterNiche','niche','Todos os nichos'],['channelFilterCountry','country','Todos os países'],['channelFilterLanguage','language','Todos os idiomas']]) options(id,[...new Set(state.channels.map(c=>c[field]).filter(Boolean))].sort(),label);
  options('channelFilterManager',state.team,'Todos os responsáveis');
}
function filteredChannels() {
  const query=$('channelSearch').value.trim().toLowerCase(), sub=$('channelSubniche').value.trim().toLowerCase();
  const e=new Map(estimates().map(r=>[r.channel.id,r]));
  const filters=[['channelFilterNiche','niche'],['channelFilterStatus','status'],['channelFilterCountry','country'],['channelFilterLanguage','language'],['channelFilterManager','manager']];
  const monetization=$('channelFilterMonetization').value;
  const rows=state.channels.filter(c=>(!query || [c.name,c.url,c.channelId].some(v=>String(v||'').toLowerCase().includes(query))) && (!sub || String(c.category||'').toLowerCase().includes(sub)) && filters.every(([id,field])=>!$(id).value || c[field]===$(id).value) && (!monetization || (c.monetization==='confirmed')===(monetization==='confirmed')));
  const sort=$('channelSort').value;
  rows.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):sort==='recent'?String(b.createdAt||'').localeCompare(String(a.createdAt||'')):sort==='revenue'?(e.get(b.id)?.revenue??-Infinity)-(e.get(a.id)?.revenue??-Infinity):sort==='worst'?(e.get(a.id)?.views??Infinity)-(e.get(b.id)?.views??Infinity):(e.get(b.id)?.views??-Infinity)-(e.get(a.id)?.views??-Infinity));
  return rows;
}
function avatar(c) { const url=safeUrl(c.thumbnail); return url?`<img class="channel-avatar" src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:`<span class="channel-avatar avatar">${escapeHtml(c.name.slice(0,2).toUpperCase())}</span>`; }
function renderChannels() {
  const filtered=filteredChannels(), pages=Math.max(1,Math.ceil(filtered.length/25)); channelPage=Math.min(channelPage,pages);
  const rows=filtered.slice((channelPage-1)*25,channelPage*25), data=new Map(estimates().map(r=>[r.channel.id,r]));
  $('channelsCount').textContent=`${filtered.length} canais encontrados · ${state.channels.length} cadastrados`;
  $('tableModeBtn').setAttribute('aria-pressed',channelMode==='table'); $('cardsModeBtn').setAttribute('aria-pressed',channelMode==='cards');
  $('channelsGrid').className=channelMode==='cards'?'channels-grid':'table-shell';
  if(!rows.length) $('channelsGrid').innerHTML=empty('Nenhum canal encontrado','Cadastre um canal ou ajuste os filtros.');
  else if(channelMode==='table') $('channelsGrid').innerHTML=`<div class="table-scroll"><table><thead><tr><th>Canal</th><th>Nicho / Idioma</th><th>País / Responsável</th><th>Inscritos</th><th>Views · ${period}d</th><th>Estimativa USD</th><th>Status / Monetização</th><th>Última publicação</th><th>Última coleta</th></tr></thead><tbody>${rows.map(c=>{const e=data.get(c.id);return `<tr><td><button class="channel-cell text-button" data-channel="${c.id}">${avatar(c)}<span><strong>${escapeHtml(c.name)}</strong><small>${escapeHtml(c.channelId||'Channel ID não configurado')}</small></span></button></td><td>${escapeHtml(c.niche||'—')}<small>${escapeHtml(c.language||'Idioma não informado')}${c.category?' · '+escapeHtml(c.category):''}</small></td><td>${escapeHtml(c.country||'—')}<small>${escapeHtml(state.team.find(m=>m.id===c.manager)?.name||'Sem responsável')}</small></td><td>${num(c.subscribers)}</td><td>${e?.sufficient?num(e.views):'Dados insuficientes'}</td><td>${e?money(e.revenue):'Dados insuficientes'}<small>Estimativa · RPM ${e?.rpm?e.rpm.avg:'não configurado'}</small></td><td><span class="badge ${['active','growing'].includes(c.status)?'green':''}">${escapeHtml(CHANNEL_STATUS_LABELS[c.status]||c.status||'Ativo')}</span><small>${c.monetization==='confirmed'?'Monetização informada':'Sem confirmação'}</small></td><td>${formatDate(c.lastPost)}<small>${c.lastPostAt?new Date(c.lastPostAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}):''}${c.lastPostSource?.startsWith('YouTube')?' · YouTube':''}</small></td><td><small>${timestamp(c.metricsUpdatedAt)}</small>${c.syncError?'<span class="badge orange">Falha na coleta</span>':''}</td></tr>`;}).join('')}</tbody></table></div>`;
  else $('channelsGrid').innerHTML=rows.map(c=>{const e=data.get(c.id);return `<article class="channel-card"><div class="channel-card-header">${avatar(c)}<div><h3>${escapeHtml(c.name)}</h3><small>${escapeHtml(c.channelId||'Sem Channel ID')}</small></div></div><div class="tag-list"><span class="badge">${escapeHtml(c.niche||'Sem nicho')}</span><span class="badge">${escapeHtml(c.language||'Sem idioma')}</span><span class="badge green">${escapeHtml(CHANNEL_STATUS_LABELS[c.status]||c.status)}</span></div><div class="card-metrics"><div><strong>${num(c.subscribers)}</strong><small>Inscritos públicos</small></div><div><strong>${e?.sufficient?num(e.views):'—'}</strong><small>Views · ${period}d</small></div></div><p class="muted">Estimativa: ${e?money(e.revenue):'Dados insuficientes'}</p><button class="btn btn-secondary" data-channel="${c.id}">Ver detalhes →</button></article>`;}).join('');
  $('channelsPagination').innerHTML=`<span>Exibindo ${filtered.length?((channelPage-1)*25+1):0}–${Math.min(channelPage*25,filtered.length)} de ${filtered.length}</span><button id="channelPrev" class="btn btn-secondary" ${channelPage===1?'disabled':''}>← Anterior</button><span>${channelPage} / ${pages}</span><button id="channelNext" class="btn btn-secondary" ${channelPage===pages?'disabled':''}>Próxima →</button>`;
  $('channelPrev').onclick=()=>{channelPage=Math.max(1,channelPage-1);renderChannels();};$('channelNext').onclick=()=>{channelPage=Math.min(pages,channelPage+1);renderChannels();};
  bindEntities($('channelsGrid')); icons();
}
function openChannelDetail(id) {selectedChannel=id;detailTab='overview';switchView('channel-detail');}
function renderChannelDetail() {
  const c=state.channels.find(c=>c.id===selectedChannel);if(!c){switchView('channels');return;}
  const e=M.estimate(c,state.snapshots,state.rpmSettings,period), projects=state.scripts.filter(s=>s.channelId===c.id);
  let content='';
  if(detailTab==='overview')content=`<div class="stats-grid">${kpi('Inscritos públicos',num(c.subscribers),'Pode ser ocultado pelo canal','users')}${kpi('Visualizações · '+period+'d',e.sufficient?num(e.views):'Dados insuficientes',e.first?`${formatDate(e.first)} a ${formatDate(e.last)}`:'Sem baseline','chart','purple')}${kpi('Receita estimada',money(e.revenue),e.rpm?'RPM: '+e.rpm.avg+' · '+e.rpm.source:'Configurar RPM','wallet','green')}${kpi('Vídeos públicos',num(c.videoCount),timestamp(c.metricsUpdatedAt),'video')}</div>${panel('Histórico público',historyChart(c.id))}<div class="dashboard-secondary">${panel('Informações operacionais',`<dl><dt>Responsável</dt><dd>${escapeHtml(state.team.find(m=>m.id===c.manager)?.name||'Sem responsável')}</dd><dt>Frequência</dt><dd>${escapeHtml(c.frequency||'Não informada')}</dd><dt>Última publicação conhecida</dt><dd>${formatDate(c.lastPost)}</dd><dt>Monetização</dt><dd>${c.monetization==='confirmed'?'Confirmada manualmente pelo administrador':'Não confirmada'}</dd><dt>Views acumuladas</dt><dd>${num(c.totalViews)}</dd><dt>Sincronização</dt><dd>${escapeHtml(c.syncError||'Sem erro registrado')}</dd></dl>`)}${panel('Projetos próximos',projectRows(projects.filter(p=>p.status!=='published').slice(0,5)))}</div>`;
  if(detailTab==='production')content=panel('Projetos e vídeos registrados',projectRows(projects))+panel('Uploads públicos do YouTube',`<p class="muted">${c.publicVideosImportedCount||0} vídeos públicos importados. Exibindo os 10 mais recentes. Cache de consulta de 24h. Última consulta: ${timestamp(c.publicVideosUpdatedAt)}</p><button id="fetchPublicVideos" class="btn btn-secondary">Consultar uploads públicos</button><div id="publicVideosStatus" role="status"></div>${(c.publicVideos||[]).map(v=>`<div class="activity-row"><a href="${escapeHtml(safeUrl(v.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(v.title)}</a><small>${formatDate(v.publishedAt)}</small></div>`).join('')}`);
  if(detailTab==='finance')content=panel('Estimativa e RPM do canal',`<p class="muted">Receita estimada = views da janela ÷ 1.000 × RPM. ${e.sufficient?'Janela coberta aproximadamente.':'Dados insuficientes para a janela selecionada.'}</p><p class="financial-total">${money(e.revenue)}</p><p>${e.rpm?`RPM aplicado: ${e.rpm.avg} USD · ${e.rpm.source}`:'RPM não configurado'}</p>${rpmForm(c.id)}`);
  if(detailTab==='schedule')content=panel('Prazos e publicações internas',projectRows(projects.filter(s=>s.deadline||s.scheduledDate).sort((a,b)=>(a.scheduledDate||a.deadline).localeCompare(b.scheduledDate||b.deadline))));
  if(detailTab==='notes')content=panel('Anotações administrativas',`<p class="preformatted">${escapeHtml(c.notes||'Sem anotações.')}</p><h4>Histórico de projetos</h4>${projects.flatMap(p=>(p.history||[]).map(h=>({...h,title:p.title}))).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,30).map(h=>`<div class="activity-row"><strong>${escapeHtml(h.title)}</strong> · ${escapeHtml(h.action)}<small>${timestamp(h.at)}</small></div>`).join('')||'<p class="muted">Sem movimentações registradas.</p>'}`);
  $('channelDetailContent').innerHTML=`<div class="detail-breadcrumb"><button class="text-button" data-go="channels">Meus Canais</button><span> / ${escapeHtml(c.name)}</span></div><header class="channel-hero">${avatar(c)}<div><h2>${escapeHtml(c.name)}</h2><p class="muted">${escapeHtml(c.channelId||'Channel ID não configurado')}</p><div class="tag-list"><span class="badge">${escapeHtml(c.niche||'Sem nicho')}</span><span class="badge">${escapeHtml(c.language||'Sem idioma')}</span><span class="badge">${escapeHtml(c.country||'Sem país')}</span><span class="badge green">${escapeHtml(CHANNEL_STATUS_LABELS[c.status]||c.status)}</span></div></div><div class="header-actions">${safeUrl(c.url)?`<a class="btn btn-secondary" href="${escapeHtml(safeUrl(c.url))}" target="_blank" rel="noopener noreferrer">Ver no YouTube ↗</a>`:''}<button id="detailEdit" class="btn btn-secondary">Editar canal</button><button id="detailProject" class="btn btn-primary">+ Projeto</button></div></header><div class="detail-tabs">${[['overview','Visão geral'],['production','Vídeos e produção'],['finance','Estimativa financeira'],['schedule','Cronograma'],['notes','Anotações e histórico']].map(([id,label])=>`<button data-detail-tab="${id}" class="${id===detailTab?'active':''}">${label}</button>`).join('')}</div>${content}`;
  $('detailEdit').onclick=()=>openChannelModal(c.id);$('detailProject').onclick=()=>{state.editingScriptId=null;$('creationForm').reset();switchView('creation');$('videoChannel').value=c.id;};
  $('channelDetailContent').querySelectorAll('[data-detail-tab]').forEach(b=>b.onclick=()=>{detailTab=b.dataset.detailTab;renderChannelDetail();});
  if($('fetchPublicVideos'))$('fetchPublicVideos').onclick=async()=>{const button=$('fetchPublicVideos');button.disabled=true;try{await saving;if(saveFailed)return;await api('/api/youtube/videos',{method:'POST',body:JSON.stringify({channelId:c.id})});if(!pendingWrites){adopt(await api('/api/state'));renderChannelDetail();}else $('publicVideosStatus').textContent='Uploads consultados. Recarregue após concluir as gravações.';}catch(error){$('publicVideosStatus').textContent=error.message;}finally{button.disabled=false;}};
  bindEntities($('channelDetailContent'));bindRpmForm();icons();
}
function rpmForm(channelId='') {
  const value=channelId?state.rpmSettings[channelId]:state.rpmSettings.default;
  const triple=typeof value==='number'?{min:value,avg:value,max:value}:value||{};
  return `<form id="rpmForm" class="rpm-form" data-rpm-channel="${channelId}">${!channelId?'<label for="rpmScope">Prioridade: canal → nicho → país → idioma → padrão</label><select id="rpmScope"><option value="default">Padrão explícito</option><option value="niche">Nicho</option><option value="country">País</option><option value="language">Idioma</option></select><label for="rpmScopeValue">Nicho, país ou idioma (texto exato do cadastro)</label><input id="rpmScopeValue" placeholder="Deixe vazio para padrão">':''}<div class="form-grid">${[['min','Mínimo'],['avg','Médio'],['max','Máximo']].map(([key,label])=>`<div class="form-group"><label for="rpm-${key}">${label} · USD/1.000 views</label><input id="rpm-${key}" type="number" min="0" max="10000" step="0.01" value="${triple[key]??''}" required></div>`).join('')}</div><div class="form-actions"><button class="btn btn-primary">Salvar RPM</button>${channelId?'<button type="button" id="removeChannelRpm" class="btn btn-secondary">Usar regra genérica</button>':''}</div></form>`;
}
function bindRpmForm() {
  const form=$('rpmForm');if(!form)return;
  form.onsubmit=async event=>{event.preventDefault();const value={min:Number($('rpm-min').value),avg:Number($('rpm-avg').value),max:Number($('rpm-max').value)};
    if(value.min>value.avg || value.avg>value.max)return showToast('Use mínimo ≤ médio ≤ máximo','error');
    const cid=form.dataset.rpmChannel, scope=$('rpmScope')?.value||'default', key=$('rpmScopeValue')?.value.trim();
    if(cid)state.rpmSettings[cid]=value;else if(scope==='default')state.rpmSettings.default=value;else {if(!key || ['__proto__','constructor','prototype'].includes(key))return showToast('Informe um valor válido para a regra','error');state.rpmSettings[scope]||={};state.rpmSettings[scope][key]=value;}
    if(await saveData()){showToast('RPM gravado no servidor','success');refreshCurrentView();}
  };
  if($('removeChannelRpm'))$('removeChannelRpm').onclick=async()=>{delete state.rpmSettings[form.dataset.rpmChannel];if(await saveData())renderChannelDetail();};
}
function dailyRevenueChart(){
  const todayStart=new Date(dateKey()+'T00:00:00-03:00').getTime(), points=[];
  for(let i=period-1;i>=0;i--){const start=todayStart-i*M.DAY,end=Math.min(start+M.DAY,Date.now()),data=summary((end-start)/M.DAY,end);points.push({start,data});}
  const available=points.filter(p=>p.data.priced.length);
  if(!available.length)return empty('Dados insuficientes para receita diária','As janelas diárias precisam de snapshots próximos às duas extremidades e RPM configurado.');
  const max=Math.max(...available.map(p=>p.data.revenue),.001);
  return `<p class="chart-note">Dias no fuso America/Sao_Paulo · hoje é parcial · barras apenas com cobertura disponível</p><div class="revenue-bars">${points.map(p=>`<div class="revenue-column" title="${formatDate(new Date(p.start).toISOString())} · ${p.data.priced.length?money(p.data.revenue):'Dados insuficientes'} · ${p.data.priced.length}/${p.data.rows.length} canais"><i style="height:${p.data.priced.length?Math.max(2,p.data.revenue/max*145):0}px"></i><small>${new Date(p.start).toLocaleDateString('pt-BR',{day:'2-digit',timeZone:'America/Sao_Paulo'})}</small></div>`).join('')}</div><p class="muted">${available.length}/${period} dias com estimativa. Valores parciais quando apenas parte dos canais tem cobertura.</p>`;
}
function renderFinancial() {
  const data=summary(), day=summary(1), measured=data.rows.filter(r=>r.revenue!==null).sort((a,b)=>b.revenue-a.revenue);
  $('financialKpis').innerHTML=kpi('Estimativa · '+period+' dias',money(data.revenue),`Cobertura: ${data.priced.length}/${data.rows.length} canais`,'wallet','green')+kpi('Estimativa · últimas 24h',money(day.revenue),`Cobertura: ${day.priced.length}/${day.rows.length}`,'calendar')+kpi('Views · '+period+' dias',data.views===null?'Dados insuficientes':num(data.views),`${data.measured.length}/${data.rows.length} com janela coberta`,'chart','purple');
  const by=(field)=>{const group=Object.create(null);measured.forEach(r=>{const key=r.channel[field]||'Não informado';group[key]=(group[key]||0)+r.revenue;});return group;};
  const low=measured.length?measured.reduce((s,r)=>s+r.low,0):null, high=measured.length?measured.reduce((s,r)=>s+r.high,0):null;
  const rate=Number(state.settings.exchangeRate), hasRate=rate>0 && state.settings.exchangeDate && state.settings.exchangeSource;
  $('financialContent').innerHTML=panel('Receita estimada por dia',dailyRevenueChart())+panel('Cobertura e origem',`<p class="muted">Fonte: snapshots públicos persistidos. Tolerância das extremidades: 6 horas. Última coleta: ${stamp()}.</p><p class="muted">Não há separação de Shorts e vídeos longos porque as coletas atuais não permitem atribuir as views dos canais a cada formato.</p>`)+panel('Estimativas por canal',rowsTable([...data.rows].sort((a,b)=>(b.revenue??-1)-(a.revenue??-1))))+panel('Regras de RPM',rpmForm()+`<details><summary>Regras configuradas</summary><pre>${escapeHtml(JSON.stringify(state.rpmSettings,null,2))}</pre></details>`)+panel('Estimativa por país do canal',bars(by('country'),'USD estimados'))+panel('Estimativa por nicho',bars(by('niche'),'USD estimados'))+panel('Cenários para as views observadas',`<div class="scenario"><span>RPM mínimo<strong>${money(low)}</strong></span><span>RPM médio<strong>${money(data.revenue)}</strong></span><span>RPM máximo<strong>${money(high)}</strong></span></div><p class="muted">Cenários baseados no mesmo período observado. Não são previsão de pagamento. Receita parcial quando apenas alguns canais têm cobertura.</p>`)+panel('Conversão USD / BRL',`<p>${hasRate&&data.revenue!==null?new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(data.revenue*rate):'Configure uma taxa manual com data e fonte.'}</p><form id="exchangeForm"><label for="exchangeRate">Taxa manual · BRL por USD</label><input id="exchangeRate" type="number" min="0.001" max="1000" step="0.001" required value="${escapeHtml(state.settings.exchangeRate||'')}"><label for="exchangeDate">Data da taxa</label><input id="exchangeDate" type="date" required value="${escapeHtml(state.settings.exchangeDate||'')}"><label for="exchangeSource">Fonte / observação</label><input id="exchangeSource" required value="${escapeHtml(state.settings.exchangeSource||'')}"><button class="btn btn-secondary">Salvar taxa manual</button></form><small class="muted">${hasRate?`Taxa manual ${rate} · ${formatDate(state.settings.exchangeDate)} · ${escapeHtml(state.settings.exchangeSource)}`:'Nenhuma taxa aplicada.'}</small>`);
  $('exportFinancialCsvBtn').onclick=exportFinancialCsv;bindRpmForm();bindEntities($('financialContent'));icons();
  $('exchangeForm').onsubmit=async event=>{event.preventDefault();state.settings.exchangeRate=Number($('exchangeRate').value);state.settings.exchangeDate=$('exchangeDate').value;state.settings.exchangeSource=$('exchangeSource').value.trim();if(await saveData())renderFinancial();};
}
function download(name, content, type='application/json') {const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function csvDownload(name, rows){download(name,'\uFEFF'+rows.map(row=>row.map(M.csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8');}
function exportFinancialCsv(){csvDownload('estimativas-'+period+'d.csv',[['Canal','ID','Período dias','Views','RPM USD','Fonte RPM','Estimativa USD','Situação','Início coleta','Fim coleta'],...estimates().map(r=>[r.channel.name,r.channel.id,period,r.sufficient?r.views:'',r.rpm?.avg??'',r.rpm?.source??'',r.revenue??'',r.revenue===null?r.reason:'ESTIMATIVA APROXIMADA',r.first||'',r.last||''])]);}
function renderAnalytics(){const data=summary();$('analyticsContent').innerHTML=`<div class="coverage-strip">Fonte: YouTube Data API v3 · Última coleta ${stamp()} · Período ${period} dias · ${data.measured.length}/${data.rows.length} canais com cobertura</div>${panel('Evolução de views observadas',historyChart())}<div class="dashboard-secondary">${panel('Canais por país cadastrado',bars(groupChannels('country')))}${panel('Canais por idioma',bars(groupChannels('language')))}</div>${panel('Comparação dos canais',rowsTable(data.rows.sort((a,b)=>(b.views??-1)-(a.views??-1))))}`;bindEntities($('analyticsContent'));icons();}

function calendarEvents(){
  const result=[],publicVideos=state.youtubeVideos||[];
  const publicIds=new Set(publicVideos.map(v=>v.id));
  state.scripts.forEach(s=>{
    if(s.deadline)result.push({date:s.deadline,kind:'Entrega',project:s});
    const linked=s.youtubeVideoId||String(s.publishedUrl||'').match(/(?:youtu\.be\/|[?&]v=)([A-Za-z0-9_-]{11})/)?.[1];
    if(s.scheduledDate && !publicIds.has(linked))result.push({date:s.scheduledDate,kind:'Publicação interna',project:s});
  });
  publicVideos.forEach(v=>result.push({date:v.publishedDate||dateKey(new Date(v.publishedAt)),kind:'Publicado no YouTube',project:{...v,status:'published'},youtubeVideo:v}));
  return result;
}
function openPublicVideo(id){
  const video=(state.youtubeVideos||[]).find(v=>v.id===id);if(!video)return;
  $('publicVideoTitle').textContent=video.title;
  const channel=state.channels.find(c=>c.id===video.channelId);
  $('publicVideoBody').innerHTML=`<p><span class="badge green">Publicado no YouTube</span></p><h4>${escapeHtml(channel?.name||'Canal')}</h4><p>Publicação: ${timestamp(video.publishedAt)} · America/Sao_Paulo</p><p class="muted">Fonte: YouTube Data API v3 · ID ${escapeHtml(video.id)}</p><p class="preformatted">${escapeHtml(video.description||'Sem descrição pública.')}</p><a class="btn btn-primary" href="https://www.youtube.com/watch?v=${escapeHtml(video.id)}" target="_blank" rel="noopener noreferrer">Abrir vídeo no YouTube ↗</a>`;
  $('publicVideoModal').classList.remove('hidden');
}

function renderCalendar(){
  options('calendarFilterChannel',state.channels,'Todos os canais');options('calendarFilterStatus',Object.entries(STATUS_LABELS).map(([id,name])=>({id,name})),'Todas as etapas');
  let events=calendarEvents().filter(e=>(!$('calendarFilterChannel').value||e.project.channelId===$('calendarFilterChannel').value)&&(!$('calendarFilterStatus').value||e.project.status===$('calendarFilterStatus').value));
  const language=$('calendarLanguage')?.value||'';
  if(language)events=events.filter(e=>(e.project.language||state.channels.find(c=>c.id===e.project.channelId)?.language)===language);
  const year=calendarDate.getFullYear(), month=calendarDate.getMonth(), date=calendarDate.getDate();
  const first=calendarMode==='month'?new Date(year,month,1):new Date(year,month,date),start=new Date(first);
  if(calendarMode!=='day')start.setDate(start.getDate()-start.getDay());
  const length=calendarMode==='month'?Math.ceil((new Date(year,month,1).getDay()+new Date(year,month+1,0).getDate())/7)*7:calendarMode==='week'?7:1;
  const key=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const eventHtml=e=>`<button data-status="${escapeHtml(e.project.status)}" class="calendar-event ${isOverdue(e.project)?'overdue':''}" ${e.youtubeVideo?`data-public-video="${e.youtubeVideo.id}"`:`data-project="${e.project.id}"`}><span>${escapeHtml(e.kind)} · ${escapeHtml(STATUS_LABELS[e.project.status]||e.project.status)}</span><strong>${escapeHtml(e.project.title)}</strong><small>${escapeHtml(state.channels.find(c=>c.id===e.project.channelId)?.name||'')}${e.youtubeVideo?' · '+new Date(e.youtubeVideo.publishedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}):' · '+escapeHtml(state.team.find(m=>m.id===e.project.assignee)?.name||'Sem responsável')}</small></button>`;
  $('calendarSummary').textContent=`${(state.youtubeVideos||[]).length} vídeos publicados importados do YouTube · ${state.scripts.length} projetos internos`;
  $('calendarContainer').innerHTML=`<div class="calendar-toolbar"><div class="header-actions"><button id="calendarPrev" class="btn btn-secondary" aria-label="Período anterior">←</button><h3>${calendarDate.toLocaleDateString('pt-BR',{month:'long',year:'numeric',...(calendarMode!=='month'?{day:'numeric'}:{})})}</h3><button id="calendarNext" class="btn btn-secondary" aria-label="Próximo período">→</button><button id="calendarToday" class="btn btn-secondary">Hoje</button></div><div class="header-actions">${[['month','Mês'],['week','Semana'],['day','Dia']].map(([id,label])=>`<button class="btn ${calendarMode===id?'btn-primary':'btn-secondary'}" data-calendar-mode="${id}">${label}</button>`).join('')}<select id="calendarLanguage" aria-label="Idioma do calendário"><option value="">Todos os idiomas</option>${[...new Set(state.channels.map(c=>c.language).filter(Boolean))].map(v=>`<option value="${escapeHtml(v)}" ${language===v?'selected':''}>${escapeHtml(v)}</option>`).join('')}</select></div></div><p class="chart-note">Fuso: America/Sao_Paulo • Prazos valem até o final do dia • Publicados no YouTube vêm da API; publicações internas são planejamento</p><div class="calendar-scroll"><div class="calendar-grid ${calendarMode==='day'?'single-day':''}">${calendarMode!=='day'?['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(d=>`<div class="calendar-weekday">${d}</div>`).join(''):''}${Array.from({length},(_,i)=>{const d=new Date(start);d.setDate(d.getDate()+i);const day=key(d);return `<div class="calendar-cell ${day===dateKey()?'today':''} ${d.getMonth()!==month?'other-month':''}"><span class="calendar-day">${d.getDate()}</span>${events.filter(e=>e.date===day).map(eventHtml).join('')}</div>`;}).join('')}</div></div>`;
  $('calendarPrev').onclick=()=>shiftCalendar(-1);$('calendarNext').onclick=()=>shiftCalendar(1);$('calendarToday').onclick=()=>{calendarDate=new Date();renderCalendar();};
  $('calendarContainer').querySelectorAll('[data-calendar-mode]').forEach(b=>b.onclick=()=>{calendarMode=b.dataset.calendarMode;renderCalendar();});$('calendarLanguage').onchange=renderCalendar;bindEntities($('calendarContainer'));
}
function shiftCalendar(n){if(calendarMode==='month'){calendarDate.setDate(1);calendarDate.setMonth(calendarDate.getMonth()+n);}else calendarDate.setDate(calendarDate.getDate()+n*(calendarMode==='week'?7:1));renderCalendar();}
function generatedAlerts(){
  const alerts=[], now=Date.now(), inactive=Number(state.settings.inactiveDays||7), stale=Number(state.settings.staleHours||6), drop=Number(state.settings.dropPercent||30);
  activeChannels().forEach(c=>{
    if(c.lastPost && daysSince(c.lastPost)>inactive)alerts.push({id:'inactive-'+c.id+'-'+c.lastPost,severity:'warning',channelId:c.id,message:`${c.name}: sem publicação há ${daysSince(c.lastPost)} dias (última data informada).`});
    if(c.videoSyncError)alerts.push({id:'video-sync-'+c.id+'-'+c.videoSyncErrorAt,severity:'warning',channelId:c.id,message:`${c.name}: falha ao importar publicações — ${c.videoSyncError}`});
    if(c.syncError)alerts.push({id:'sync-'+c.id+'-'+c.syncErrorAt,severity:'critical',channelId:c.id,message:`${c.name}: ${c.syncError}`});
    else if(c.metricsUpdatedAt && now-Date.parse(c.metricsUpdatedAt)>stale*3600000)alerts.push({id:'stale-'+c.id+'-'+c.metricsUpdatedAt,severity:'warning',channelId:c.id,message:`${c.name}: métricas sem coleta há mais de ${stale} horas.`});
    const current=M.windowDelta(state.snapshots,c.id,7,now),previous=M.windowDelta(state.snapshots,c.id,7,now-7*M.DAY);
    if(current.anomaly)alerts.push({id:'anomaly-'+c.id,severity:'warning',channelId:c.id,message:`${c.name}: contador público revisado; estimativa suspensa para a janela.`});
    if(current.sufficient && previous.sufficient && previous.views>0 && current.views<previous.views*(1-drop/100))alerts.push({id:'drop-'+c.id+'-'+dateKey(),severity:'warning',channelId:c.id,message:`${c.name}: queda de ${Math.round((1-current.views/previous.views)*100)}% nas views em janelas comparáveis de 7 dias.`});
  });
  state.scripts.filter(s=>s.status!=='published').forEach(s=>{
    if(isOverdue(s))alerts.push({id:'overdue-'+s.id+'-'+s.deadline,severity:'critical',scriptId:s.id,message:`${s.title}: entrega atrasada desde ${formatDate(s.deadline)}.`});
    if(!s.assignee)alerts.push({id:'unassigned-'+s.id,severity:'info',scriptId:s.id,message:`${s.title}: projeto sem responsável.`});
    if(s.status==='review')alerts.push({id:'review-'+s.id+'-'+(s.updatedAt||s.createdAt),severity:'warning',scriptId:s.id,message:`${s.title}: aguardando aprovação.`});
  });
  if(!connection.youtubeConfigured)alerts.push({id:'no-youtube-config',severity:'info',message:'YouTube não configurado. Cadastre sua chave em Configurações → YouTube Data API.',view:'settings'});
  const acknowledged=new Set(state.alerts.map(a=>a.id));return alerts.filter(a=>!acknowledged.has(a.id));
}
function navigateAlert(id){const alert=generatedAlerts().find(a=>a.id===id);if(alert?.channelId)openChannelDetail(alert.channelId);else if(alert?.scriptId)openScriptModal(alert.scriptId);else switchView(alert?.view||'alerts');}
function renderAlertsView(){const severity=$('alertsFilterSeverity').value,alerts=generatedAlerts().filter(a=>!severity||a.severity===severity);$('alertsList').innerHTML=alerts.length?alerts.map(a=>`<div class="alert ${a.severity==='critical'?'alert-danger':a.severity==='warning'?'alert-warning':'alert-info'}"><button class="text-button" data-alert-target="${escapeHtml(a.id)}">${escapeHtml(a.message)}</button><button class="btn btn-secondary" data-ack="${escapeHtml(a.id)}">Reconhecer</button></div>`).join(''):empty('Nenhum alerta ativo neste filtro');$('alertsList').querySelectorAll('[data-ack]').forEach(b=>b.onclick=async()=>{state.alerts.push({id:b.dataset.ack,acknowledgedAt:new Date().toISOString()});if(await saveData())renderAlertsView();});bindEntities($('alertsList'));icons();}

function renderProjectExtras(project,body){
  body.insertAdjacentHTML('beforeend',`<div class="script-detail-section"><h4>Materiais de trabalho</h4>${[['Narração',project.audioUrl],['Thumbnail',project.thumbnailUrl],['Materiais',project.materialsUrl]].map(([label,url])=>safeUrl(url)?`<a class="btn btn-secondary" href="${escapeHtml(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`:'').join('')||'<p class="muted">Sem links cadastrados.</p>'}</div><div class="review-actions"><button id="approveProject" class="btn btn-primary">Aprovar entrega</button><button id="requestRevision" class="btn btn-secondary">Solicitar ajustes</button></div><div class="script-detail-section"><h4>Comentários e revisão</h4><div>${(project.comments||[]).map(c=>`<div class="activity-row"><p>${escapeHtml(c.text)}</p><small>Administrador · ${timestamp(c.at)}</small></div>`).join('')||'<p class="muted">Sem comentários.</p>'}</div><label for="projectComment">Comentário ou solicitação de revisão</label><textarea id="projectComment" rows="3"></textarea><button id="addProjectComment" class="btn btn-secondary">Adicionar comentário</button></div><div class="script-detail-section"><h4>Histórico de alterações</h4>${(project.history||[]).slice().reverse().slice(0,30).map(h=>`<div class="activity-row">${escapeHtml(h.action)}${h.to?' · '+escapeHtml(STATUS_LABELS[h.to]||h.to):''}<small>${timestamp(h.at)}</small></div>`).join('')||'<p class="muted">Sem alterações registradas após a migração.</p>'}</div>`);
  const comment=()=>{const text=$('projectComment').value.trim();if(text)project.comments=[...(project.comments||[]),{id:generateId(),text,at:new Date().toISOString(),actor:'Administrador'}];return text;};
  $('addProjectComment').onclick=async()=>{if(!comment())return;recordHistory(project,'Comentário adicionado');if(await saveData())openScriptModal(project.id);};
  $('approveProject').disabled=!['review','adjustments'].includes(project.status);$('approveProject').title='Aprovação disponível para projetos em revisão ou ajustes';$('requestRevision').disabled=project.status==='published';
  $('approveProject').onclick=async()=>{recordHistory(project,'Entrega aprovada',project.status,'approved');project.status='approved';project.approvedAt=new Date().toISOString();project.updatedAt=project.approvedAt;comment();if(await saveData()){openScriptModal(project.id);refreshCurrentView();}};
  $('requestRevision').onclick=async()=>{if(!comment())return showToast('Descreva o ajuste necessário','error');recordHistory(project,'Ajustes solicitados',project.status,'adjustments');project.status='adjustments';project.updatedAt=new Date().toISOString();if(await saveData()){openScriptModal(project.id);refreshCurrentView();}};
}
async function renderAutomation(){options('automationProject',state.scripts.filter(s=>s.script?.trim()).map(s=>({id:s.id,name:s.title})),'Selecione um projeto');$('automationJobs').innerHTML=empty('Carregando preparações…');try{const {jobs}=await api('/api/automation');$('automationJobs').innerHTML=jobs.length?jobs.map(job=>panel(escapeHtml(job.data.title),`<div class="coverage-strip"><span class="badge orange">Revisão de cenas pendente</span><span>${job.data.scenes.length} cenas</span><span>Duração: ainda não medida</span><span>Custo: não calculado</span><span>Preparação: ${job.data.progress}%</span></div><p class="muted">${escapeHtml(job.data.progressScope)}</p><p class="muted">${job.data.blockers.map(escapeHtml).join(' · ')}</p><details><summary>Inspecionar plano de cenas</summary>${job.data.scenes.map(s=>`<div class="scene-row"><strong>Cena ${s.index}</strong><p>${escapeHtml(s.narration)}</p><small>Mídia, licença, alinhamento e validação semântica pendentes.</small></div>`).join('')}</details><button class="btn btn-secondary" data-manifest="${job.id}">Exportar manifesto JSON</button>`)).join(''):empty('Nenhum roteiro preparado','Selecione um projeto com roteiro para criar seu plano de cenas.');$('automationJobs').querySelectorAll('[data-manifest]').forEach(b=>b.onclick=()=>download('plano-'+b.dataset.manifest+'.json',JSON.stringify(jobs.find(j=>j.id===b.dataset.manifest).data,null,2)));icons();}catch(error){$('automationJobs').innerHTML=`<p class="alert alert-danger">${escapeHtml(error.message)}</p>`;}}

async function syncAllMetrics(){await saving;if(saveFailed)return;const button=$('syncAllMetricsBtn');button.disabled=true;$('syncStatus').textContent='Iniciando coleta no servidor…';try{await api('/api/youtube/sync',{method:'POST',body:'{}'});$('syncStatus').textContent='Coleta em andamento. Você pode continuar usando o painel.';pollSync();}catch(error){$('syncStatus').textContent=error.message;}finally{button.disabled=false;}}
let syncTimer;
function syncStatusLabel(status){return {running:'em andamento',completed:'concluída',partial:'parcial',failed:'com falha',interrupted:'interrompida'}[status]||status;}
function pollSync(){clearTimeout(syncTimer);syncTimer=setTimeout(async()=>{try{if(pendingWrites){pollSync();return;}const data=await api('/api/state');if(!pendingWrites && !saveFailed){adopt(data);refreshCurrentView();renderSettingsStatus();}const run=data.syncRuns[0];const message=run?run.data.kind==='videos'?`Importação ${syncStatusLabel(run.status)}: ${run.data.processed||0}/${run.data.total||0} canais · ${run.data.added||0} vídeos novos · ${run.data.failed||0} falhas.`:`Coleta ${syncStatusLabel(run.status)}: ${run.data.success||0} canais atualizados · ${run.data.videosAdded||0} vídeos novos · ${run.data.failed||0} falhas de métricas · ${run.data.videoFailures||0} falhas de vídeos.`:'Nenhuma coleta.';$('syncStatus').textContent=message;$('calendarSyncStatus').textContent=message;if(run?.status==='running')pollSync();$('importYoutubeVideosBtn').disabled=run?.status==='running';}catch(error){$('syncStatus').textContent=error.message;}},2500);}
function renderSettingsStatus(){if(!$('integrationStatus'))return;$('integrationStatus').textContent=`${connection.youtubeConfigured?'Configurado'+(connection.youtubeKeySource==='panel'?' pelo painel':' no ambiente do servidor'):'Não configurado — cadastre sua chave abaixo'} · Coleta horária: ${connection.autoSync?'ativada enquanto servidor estiver aberto':'desativada'} · Limite local: ${connection.requestLimit} requisições/dia UTC.`;for(const [id,value] of [['inactiveDays',7],['staleHours',6],['dropPercent',30]])$(id).value=state.settings[id]||value;$('syncRuns').innerHTML=(state.syncRuns||[]).slice(0,5).map(r=>`<div class="activity-row">${escapeHtml(r.status)} · ${timestamp(r.started_at)}<small>${r.data.success||0} atualizados · ${r.data.failed||0} falhas</small></div>`).join('');}
async function importChannelFromUrl(){const preview=$('importPreview'),button=$('importChannelBtn');preview.classList.remove('hidden');preview.textContent='Consultando YouTube…';button.disabled=true;try{const data=await api('/api/youtube/preview',{method:'POST',body:JSON.stringify({input:$('importChannelUrl').value})});preview.innerHTML=`<div class="channel-cell">${avatar(data)}<div><strong>${escapeHtml(data.name)}</strong><small>${escapeHtml(data.channelId)}</small><p>${num(data.subscribers)} inscritos · ${num(data.totalViews)} views públicas acumuladas</p></div></div><button id="confirmImportBtn" class="btn btn-primary">Importar cadastro</button>`;$('confirmImportBtn').onclick=async()=>{if(state.channels.some(c=>c.channelId===data.channelId))return showToast('Este Channel ID já está cadastrado','error');state.channels.push({...data,id:generateId(),status:'active',monetization:'unknown',url:'https://www.youtube.com/channel/'+data.channelId,createdAt:new Date().toISOString()});if(await saveData()){preview.classList.add('hidden');$('importChannelUrl').value='';showToast('Cadastro importado. Sincronize para iniciar o histórico.','success');}};}catch(error){preview.textContent=error.message;}finally{button.disabled=false;}}
async function exportBackup(){try{const stored=await api('/api/export');download('yt-organizer-backup-'+dateKey()+'.json',JSON.stringify({...serializedState(),snapshots:stored.snapshots,youtubeVideos:stored.youtubeVideos,version:'2.0',exportedAt:new Date().toISOString()},null,2));}catch(error){download('yt-organizer-recuperacao-'+dateKey()+'.json',JSON.stringify({...serializedState(),snapshots:state.snapshots,youtubeVideos:state.youtubeVideos,version:'2.0',partialHistory:true,exportedAt:new Date().toISOString()},null,2));showToast('Exportadas alterações locais com histórico parcial. O histórico completo permanece no SQLite.','info');}}
async function mergeBackup(data){await saving;if(saveFailed)return;const result=await api('/api/import',{method:'POST',body:JSON.stringify({backup:data,revision:serverRevision})});adopt(await api('/api/state'));$('backupStatus').textContent=`${result.added} registros adicionados; ${result.skipped} existentes preservados. Backup SQLite criado antes da importação.`;refreshCurrentView();showToast('Importação gravada no servidor','success');return result;}
function initSettings(){
  $('youtubeApiForm').onsubmit=async event=>{
    event.preventDefault(); const button=$('saveYoutubeApiBtn'),input=$('youtubeApiKey');button.disabled=true;
    $('apiStatus').textContent='Salvando chave no servidor…';
    try{
      await api('/api/youtube/config',{method:'POST',body:JSON.stringify({apiKey:input.value.trim()})});
      input.value='';connection=await api('/api/status');renderSettingsStatus();
      $('apiStatus').textContent='Chave salva. Clique em Testar conexão para validar com o YouTube.';
      showToast('Chave salva no servidor','success');
    }catch(error){$('apiStatus').textContent=error.message;}
    finally{button.disabled=false;}
  };

  $('testApiBtn').onclick=async()=>{const b=$('testApiBtn');b.disabled=true;$('apiStatus').textContent='Testando…';try{const r=await api('/api/youtube/test',{method:'POST',body:'{}'});$('apiStatus').textContent=r.ok?'Conexão verificada com o YouTube.':'Resposta sem canal público.';}catch(error){$('apiStatus').textContent=error.message;}finally{b.disabled=false;}};
  $('syncAllMetricsBtn').onclick=syncAllMetrics;$('importChannelBtn').onclick=importChannelFromUrl;$('exportBackupBtn').onclick=exportBackup;
  $('importBackupInput').onchange=async event=>{const file=event.target.files[0];event.target.value='';if(!file)return;try{if(file.size>10*1024*1024)throw new Error('Arquivo maior que 10 MB.');const data=JSON.parse(await file.text());const count=['channels','scripts','assets','team'].reduce((n,k)=>n+(Array.isArray(data[k])?data[k].length:0),0);if(confirm(`Importar ${count} registros? IDs existentes serão preservados e será criado backup SQLite.`))await mergeBackup(data);}catch(error){$('backupStatus').textContent=error.message;showToast(error.message,'error');}};
  $('sqliteBackupBtn').onclick=async()=>{try{const r=await api('/api/backup',{method:'POST',body:'{}'});$('backupStatus').textContent='Backup criado em data/backups/'+r.file;}catch(error){showToast(error.message,'error');}};
  $('alertRulesForm').onsubmit=async event=>{event.preventDefault();for(const id of ['inactiveDays','staleHours','dropPercent'])state.settings[id]=Number($(id).value);if(await saveData())showToast('Regras gravadas','success');};renderSettingsStatus();
}
function initEnhancements(){
  if(connection.qaMode){const banner=document.createElement('div');banner.className='qa-banner';banner.textContent='DEMONSTRAÇÃO / QA • dados sintéticos • banco temporário separado da operação real';document.querySelector('.topbar').after(banner);}
  document.addEventListener('submit',event=>{const form=event.target;if(['authForm','youtubeApiForm','jarvisForm'].includes(form.id))return;if(form.dataset.saving==='true'){event.preventDefault();event.stopImmediatePropagation();return;}form.dataset.saving='true';const buttons=[...form.querySelectorAll('button[type=submit],button:not([type])')];buttons.forEach(b=>b.disabled=true);Promise.resolve().then(()=>saving).finally(()=>{form.dataset.saving='false';if(!saveFailed)buttons.forEach(b=>b.disabled=false);});},true);
  window.addEventListener('beforeunload',event=>{if(pendingWrites||saveFailed){event.preventDefault();event.returnValue='';}});
  $('scriptTextInput').onchange=async event=>{const file=event.target.files[0];event.target.value='';if(!file)return;if(file.size>1024*1024)return showToast('Roteiro maior que 1 MB','error');$('videoScript').value=await file.text();showToast('Roteiro carregado. Salve o projeto para persistir.');};
  $('todayLabel').textContent=new Date().toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric',timeZone:'America/Sao_Paulo'});
  $('globalPeriod').onchange=()=>{period=Number($('globalPeriod').value);refreshCurrentView();};$('topAlertsBtn').onclick=()=>switchView('alerts');
  $('logoutBtn').onclick=async()=>{await saving;if(saveFailed && !confirm('Existem alterações não gravadas. Sair mesmo assim?'))return;try{await api('/api/logout',{method:'POST',body:'{}'});location.reload();}catch(error){showToast(error.message,'error');}};
  document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>switchView(b.dataset.go));
  for(const id of ['channelSearch','channelSubniche','channelFilterCountry','channelFilterLanguage','channelFilterManager','channelFilterMonetization','channelSort'])$(id).addEventListener(['channelSearch','channelSubniche'].includes(id)?'input':'change',()=>{channelPage=1;renderChannels();});
  $('tableModeBtn').onclick=()=>{channelMode='table';renderChannels();};$('cardsModeBtn').onclick=()=>{channelMode='cards';renderChannels();};
  $('exportChannelsBtn').onclick=()=>{const keys=['id','name','channelId','url','language','country','niche','category','status','monetization','manager','frequency','notes'];csvDownload('canais.csv',[keys,...filteredChannels().map(c=>keys.map(k=>c[k]||''))]);};
  $('channelCsvInput').onchange=async event=>{const file=event.target.files[0];event.target.value='';if(!file)return;const target=$('csvPreview');target.classList.remove('hidden');try{if(file.size>5*1024*1024)throw new Error('CSV maior que 5 MB.');const rows=M.parseCsv(await file.text());if(rows.length>20000)throw new Error('Máximo 20.000 linhas.');const allowed=['id','name','channelId','url','language','country','niche','category','status','monetization','manager','frequency','notes'];const channels=rows.map(r=>({...Object.fromEntries(allowed.filter(k=>r[k]).map(k=>[k,r[k]])),id:r.id||generateId(),name:r.name,status:r.status||'active'}));target.innerHTML=`<h3>Prévia de importação CSV</h3><p>${channels.length} canais. Existentes por ID/Channel ID serão preservados. Validação completa no servidor antes de gravar.</p><pre>${escapeHtml(channels.slice(0,5).map(c=>c.name+' · '+(c.channelId||'Sem Channel ID')).join('\n'))}</pre><button id="confirmCsv" class="btn btn-primary">Validar e importar</button><button id="cancelCsv" class="btn btn-secondary">Cancelar</button>`;$('cancelCsv').onclick=()=>target.classList.add('hidden');$('confirmCsv').onclick=async()=>{try{await mergeBackup({channels});target.classList.add('hidden');}catch(error){showToast(error.message,'error');}};}catch(error){target.textContent=error.message;}};
  $('closePublicVideoModal').onclick=()=>$('publicVideoModal').classList.add('hidden');$('publicVideoModal').querySelector('.modal-overlay').onclick=()=>$('publicVideoModal').classList.add('hidden');
  $('importYoutubeVideosBtn').onclick=async()=>{const button=$('importYoutubeVideosBtn');button.disabled=true;try{await saving;if(saveFailed)return;await api('/api/youtube/import-videos',{method:'POST',body:'{}'});$('calendarSyncStatus').textContent='Importando uploads públicos dos canais cadastrados…';pollSync();}catch(error){$('calendarSyncStatus').textContent=error.message;button.disabled=false;}};
  $('calendarFilterChannel').onchange=renderCalendar;$('calendarFilterStatus').onchange=renderCalendar;$('alertsFilterSeverity').onchange=renderAlertsView;
  $('ackAllAlertsBtn').onclick=async()=>{const severity=$('alertsFilterSeverity').value;state.alerts.push(...generatedAlerts().filter(a=>!severity||a.severity===severity).map(a=>({id:a.id,acknowledgedAt:new Date().toISOString()})));if(await saveData())renderAlertsView();};
  $('automationForm').onsubmit=async event=>{event.preventDefault();const button=event.target.querySelector('button');button.disabled=true;try{await saving;if(saveFailed)return;await api('/api/automation/prepare',{method:'POST',body:JSON.stringify({projectId:$('automationProject').value})});await renderAutomation();}catch(error){showToast(error.message,'error');}finally{button.disabled=false;}};
  $('globalSearch').oninput=()=>{const query=$('globalSearch').value.trim().toLowerCase();if(!query){$('globalResults').classList.add('hidden');return;}const channels=state.channels.filter(c=>[c.name,c.channelId,c.url].some(v=>String(v||'').toLowerCase().includes(query))).slice(0,8),projects=state.scripts.filter(s=>s.title.toLowerCase().includes(query)).slice(0,8);$('globalResults').innerHTML=`<strong>Resultados da busca</strong>`+channels.map(c=>`<button data-channel="${c.id}">Canal · ${escapeHtml(c.name)}</button>`).join('')+projects.map(s=>`<button data-project="${s.id}">Projeto · ${escapeHtml(s.title)}</button>`).join('')+(!channels.length&&!projects.length?'<p>Nenhum resultado.</p>':'');$('globalResults').classList.remove('hidden');bindEntities($('globalResults'));};
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){document.querySelectorAll('.modal').forEach(m=>m.classList.add('hidden'));$('globalResults').classList.add('hidden');}if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){event.preventDefault();$('globalSearch').focus();}});
  // In-origin legacy data only. Do not touch other browser profiles/origins or delete source records.
  let legacy={};try{for(const key of ['channels','scripts','assets','team'])legacy[key]=JSON.parse(localStorage.getItem(STORAGE_KEYS[key])||'[]');}catch{showToast('Dados locais antigos inválidos; exporte um backup na versão anterior.','error');}
  if(Object.values(legacy).some(v=>Array.isArray(v)&&v.length)){$('legacyBanner').classList.remove('hidden');$('migrateLocalBtn').onclick=async()=>{if(!confirm('Mesclar dados locais preservando registros existentes?'))return;try{await mergeBackup(legacy);$('legacyBanner').classList.add('hidden');}catch(error){showToast(error.message,'error');}};}
  if((state.syncRuns||[]).some(r=>r.status==='running'))pollSync();
  initModalAccessibility();
  icons();
}
function initModalAccessibility(){
  document.querySelectorAll('.modal').forEach(modal=>{
    const title=modal.querySelector('h3'); modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');if(title?.id)modal.setAttribute('aria-labelledby',title.id);
    let previous;
    new MutationObserver(()=>{if(!modal.classList.contains('hidden')){previous=document.activeElement;modal.querySelector('input:not([type=hidden]),select,textarea,button')?.focus();}else previous?.focus();}).observe(modal,{attributes:true,attributeFilter:['class']});
    modal.addEventListener('keydown',event=>{if(event.key!=='Tab')return;const elements=[...modal.querySelectorAll('button,input:not([type=hidden]),select,textarea,a[href]')].filter(el=>!el.disabled&&el.getClientRects().length);const first=elements[0],last=elements.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}});
  });
}
function bindEntities(container){container.querySelectorAll('[data-public-video]').forEach(b=>b.onclick=()=>openPublicVideo(b.dataset.publicVideo));container.querySelectorAll('[data-channel]').forEach(b=>b.onclick=()=>{$('globalResults').classList.add('hidden');openChannelDetail(b.dataset.channel);});container.querySelectorAll('[data-project]').forEach(b=>b.onclick=()=>{$('globalResults').classList.add('hidden');openScriptModal(b.dataset.project);});container.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>switchView(b.dataset.go));container.querySelectorAll('[data-alert-target]').forEach(b=>b.onclick=()=>navigateAlert(b.dataset.alertTarget));}
function icons(){const shapes={dashboard:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',channels:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3Z"/>',video:'<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',wallet:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M16 13h5v4h-5Z"/>',chart:'<path d="M4 3v17h17M8 16v-5M13 16V6M18 16v-8"/>',users:'<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 4a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/>',folder:'<path d="M3 7V5a2 2 0 0 1 2-2h5l3 4h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',settings:'<path d="m9 3-1 3-3 1 1 4-2 2 2 4 3-1 3 2 3-2 3 1 2-4-2-2 1-4-3-1-1-3Z"/><circle cx="12" cy="11" r="3"/>',plus:'<path d="M12 4v16M4 12h16"/>',file:'<path d="M14 2H5v20h14V7ZM14 2v6h5M8 12h8M8 16h8"/>',spark:'<path d="m12 3 3 6 6 3-6 3-3 6-3-6-6-3 6-3ZM20 2v4M18 4h4"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',logout:'<path d="M9 4H4v16h5M13 8l4 4-4 4M8 12h13"/>'};document.querySelectorAll('[data-icon]').forEach(el=>{el.innerHTML=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[el.dataset.icon]||shapes.chart}</svg>`;});}
function initEditorPortal() {
  const chSel = $('editorFilterChannel');
  const stSel = $('editorFilterStatus');
  if (!chSel || !stSel) return;
  chSel.onchange = renderEditorPortal;
  stSel.onchange = renderEditorPortal;
  $('editorImportOpenBtn').onclick = () => {
    const box = $('editorImportBox');
    box.classList.toggle('hidden');
    $('editorImportChannel').innerHTML = state.channels.filter(c => c.status !== 'archived').map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  };
  $('editorImportCancel').onclick = () => $('editorImportBox').classList.add('hidden');
  $('editorImportFile').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    const lines = (await file.text()).replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length) {
      $('editorImportTitle').value = lines[0];
      $('editorImportScript').value = lines.slice(1).join('\n\n');
    }
  };
  $('editorImportSave').onclick = async () => {
    const channelId = $('editorImportChannel').value;
    const title = $('editorImportTitle').value.trim();
    const script = $('editorImportScript').value.trim();
    if (!channelId || !title) return showToast('Escolha o canal e informe o título', 'error');
    const now = new Date().toISOString();
    const wordCount = script ? script.split(/\s+/).length : 0;
    const item = {
      id: generateId(), title, channelId, script, status: 'editing', priority: 'normal',
      expectedDuration: wordCount ? `~${Math.max(1, Math.round(wordCount / 135))} min` : '',
      tags: [], comments: [], history: [{ id: generateId(), action: 'Enviado para o Editor', from: '', to: 'editing', at: now, actor: 'Administrador' }],
      createdAt: now, updatedAt: now
    };
    state.scripts.push(item);
    state.selectedEditorScriptId = item.id;
    if (await saveData()) {
      $('editorImportBox').classList.add('hidden');
      $('editorImportTitle').value = '';
      $('editorImportScript').value = '';
      $('editorImportFile').value = '';
      showToast('Vídeo enviado para o Painel do Editor!');
      renderEditorPortal();
    }
  };
}

function renderEditorPortal() {
  const chFilter = $('editorFilterChannel');
  const stFilter = $('editorFilterStatus');
  const queueEl = $('editorQueue');
  const docEl = $('editorDocPane');
  if (!chFilter || !queueEl || !docEl) return;

  const curCh = chFilter.value;
  chFilter.innerHTML = '<option value="">Todos os Canais</option>' +
    state.channels.filter(c => c.status !== 'archived').map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  if (curCh) chFilter.value = curCh;

  const mode = stFilter.value || 'queue';
  let items = state.scripts.filter(s => !chFilter.value || s.channelId === chFilter.value);
  if (mode === 'queue') items = items.filter(s => ['scripting', 'filming', 'media', 'editing', 'adjustments'].includes(s.status));
  else if (mode === 'editing') items = items.filter(s => s.status === 'editing');
  else if (mode === 'review') items = items.filter(s => ['review', 'adjustments'].includes(s.status));
  items.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));

  if (!items.length) {
    queueEl.innerHTML = '<p class="empty-state">Nenhum vídeo na fila do editor.</p>';
    docEl.innerHTML = '<p class="empty-state">Nenhum roteiro selecionado. Use "+ Importar Título + Roteiro (.txt)" ou peça ao assistente para enviar um vídeo para um canal.</p>';
    return;
  }

  if (!state.selectedEditorScriptId || !items.some(x => x.id === state.selectedEditorScriptId)) {
    state.selectedEditorScriptId = items[0].id;
  }

  queueEl.innerHTML = items.map(s => {
    const ch = state.channels.find(c => c.id === s.channelId);
    const words = (s.script || '').trim() ? s.script.trim().split(/\s+/).length : 0;
    const active = s.id === state.selectedEditorScriptId ? 'active' : '';
    return `<button type="button" class="editor-queue-item ${active}" data-ed-id="${s.id}">
      <div class="editor-queue-meta"><span>${escapeHtml(ch ? ch.name : 'Canal')}</span><span>${escapeHtml(STATUS_LABELS[s.status] || s.status)}</span></div>
      <span class="editor-queue-title">${escapeHtml(s.title)}</span>
      <div class="editor-queue-meta"><span>${words} palavras</span><span>${s.deadline ? 'Prazo: ' + s.deadline : ''}</span></div>
    </button>`;
  }).join('');

  queueEl.querySelectorAll('[data-ed-id]').forEach(btn => {
    btn.onclick = () => { state.selectedEditorScriptId = btn.dataset.edId; renderEditorPortal(); };
  });

  const sel = items.find(x => x.id === state.selectedEditorScriptId) || items[0];
  const ch = state.channels.find(c => c.id === sel.channelId);
  const words = (sel.script || '').trim() ? sel.script.trim().split(/\s+/).length : 0;
  const estMin = words ? `~${Math.max(1, Math.round(words / 135))} min` : '—';
  const linksHtml = [
    sel.audioUrl ? `<a class="btn btn-secondary" href="${escapeHtml(sel.audioUrl)}" target="_blank" rel="noopener">Abrir Áudio</a>` : '',
    sel.materialsUrl ? `<a class="btn btn-secondary" href="${escapeHtml(sel.materialsUrl)}" target="_blank" rel="noopener">Materiais / Drive</a>` : '',
    sel.thumbnailUrl ? `<a class="btn btn-secondary" href="${escapeHtml(sel.thumbnailUrl)}" target="_blank" rel="noopener">Thumbnail</a>` : ''
  ].filter(Boolean).join('');

  docEl.innerHTML = `
    <div class="editor-doc-header">
      <div>
        <span class="eyebrow">${escapeHtml(ch ? ch.name : 'Canal')} · ${escapeHtml(STATUS_LABELS[sel.status] || sel.status)} · ${words} palavras (${estMin})</span>
        <h3 class="editor-doc-title">${escapeHtml(sel.title)}</h3>
        ${sel.description ? `<p class="muted" style="margin-top:4px">Obs: ${escapeHtml(sel.description)}</p>` : ''}
      </div>
      <div class="header-actions">
        <button id="edCopyTitleBtn" class="btn btn-secondary" type="button">Copiar Título</button>
        <button id="edCopyScriptBtn" class="btn btn-primary" type="button">Copiar Roteiro</button>
        <button id="edDownloadTxtBtn" class="btn btn-secondary" type="button">Baixar .TXT</button>
      </div>
    </div>
    <div class="editor-doc-actions">
      <button id="edStatusEditingBtn" class="btn btn-secondary" type="button">✂️ Em Edição</button>
      <button id="edStatusReviewBtn" class="btn btn-secondary" type="button">✅ Enviar p/ Revisão</button>
      <button id="edStatusApprovedBtn" class="btn btn-secondary" type="button">🚀 Marcar Aprovado</button>
      <button id="edOpenModalBtn" class="btn btn-secondary" type="button">Detalhes / Comentários</button>
      ${linksHtml}
    </div>
    <div class="editor-doc-body" id="edDocBody">${escapeHtml(sel.script || '(Sem texto de roteiro cadastrado)')}</div>
  `;

  $('edCopyTitleBtn').onclick = async () => { await navigator.clipboard.writeText(sel.title || ''); showToast('Título copiado!'); };
  $('edCopyScriptBtn').onclick = async () => { await navigator.clipboard.writeText(sel.script || ''); showToast('Roteiro copiado!'); };
  $('edDownloadTxtBtn').onclick = () => {
    const blob = new Blob([`${sel.title}\n\n${sel.script || ''}`], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(sel.title || 'roteiro').replace(/[^a-zA-Z0-9À-ÿ _-]+/g, '').slice(0, 60)}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const setStatus = async newSt => {
    if (sel.status === newSt) return;
    recordHistory(sel, 'Etapa alterada (Painel do Editor)', sel.status, newSt);
    sel.status = newSt;
    sel.updatedAt = new Date().toISOString();
    if (await saveData()) { showToast(`Status atualizado para ${STATUS_LABELS[newSt] || newSt}`); renderEditorPortal(); }
  };
  $('edStatusEditingBtn').onclick = () => setStatus('editing');
  $('edStatusReviewBtn').onclick = () => setStatus('review');
  $('edStatusApprovedBtn').onclick = () => setStatus('approved');
  $('edOpenModalBtn').onclick = () => openScriptModal(sel.id);
}

async function init(){document.querySelector('.app-container').setAttribute('inert','');try{await loadData();}catch(error){$('authError').textContent=error.message;return;}initNavigation();initChannelModal();initChannelFilters();initCreationForm();initScriptModal();initScriptFilters();initKanbanFilters();initEditorPortal();initAssets();initTeam();initSettings();initEnhancements();const initialView=new URLSearchParams(location.search).get('view');if(initialView&&document.getElementById(initialView))switchView(initialView);else renderDashboard();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();

})();
