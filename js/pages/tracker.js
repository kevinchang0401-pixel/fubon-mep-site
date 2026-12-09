import { PROJECT } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas, syncFromCloud, getCloudApiStatus } from '../api.js';
import { escapeHtml, toast, openModal, closeModal, nowTimestamp, exportWorkbook, todayIso } from '../utils.js';

const ui = {
  tab: 'todos', // meetings | todos | groups
  deptFilter: 'ALL',
  ownerFilter: 'ALL',
  statusFilter: 'ACTIVE', // ACTIVE | OVERDUE | CLOSED | ALL
  search: ''
};

export function renderTracker(container, state) {
  const todos = state.todos || [];
  const owners = Array.from(new Set(todos.map((t) => t.owner).filter(Boolean)));
  const activeCount = todos.filter((t) => t.status !== '已結案').length;
  const overdueCount = todos.filter((t) => t.status !== '已結案' && Number(t.overdueDays || 0) > 0).length;
  const closedCount = todos.filter((t) => t.status === '已結案').length;

  let bodyHtml = '';

  if (ui.tab === 'meetings') {
    bodyHtml = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${(state.meetings || []).map((m) => `
          <div class="card">
            <div class="card-header">
              <div>
                <div style="font-size:0.75rem;color:var(--text-muted);" class="mono">${escapeHtml(m.date)} · 主辦單位：${escapeHtml(m.host)}</div>
                <h3 class="card-title">🗓 ${escapeHtml(m.title)}</h3>
              </div>
              <span class="pill pill-blue">${(m.topics || []).length + (m.blockers || []).length} 項討論重點</span>
            </div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
              ${(m.topics || []).map((tp) => `
                <div style="padding:8px 10px;background:var(--bg-muted);border-left:3px solid var(--brand-ark);border-radius:6px;font-size:0.86rem;">
                  ${escapeHtml(tp)}
                </div>
              `).join('')}
              ${(m.blockers || []).map((bk) => `
                <div style="padding:8px 10px;background:#fef2f2;border-left:3px solid var(--status-red);border-radius:6px;font-size:0.86rem;color:#991b1b;">
                  <strong>⚠ ${escapeHtml(bk)}</strong>
                </div>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else if (ui.tab === 'groups') {
    bodyHtml = `
      ${(state.todayHighlights || []).length ? `
        <div class="card" style="margin-bottom:14px;border-left:4px solid var(--brand-ark);">
          <div class="card-header"><h3 class="card-title">⚡ 今日現場關鍵節點彙報</h3></div>
          <div class="card-body">
            <ul style="margin:0;padding-left:18px;font-size:0.86rem;display:flex;flex-direction:column;gap:6px;">
              ${state.todayHighlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
            </ul>
          </div>
        </div>
      ` : ''}
      <div class="launcher-grid">
        ${(state.groupUpdates || []).map((g) => `
          <div class="card">
            <div class="card-header">
              <h3 class="card-title" style="font-size:0.92rem;">💬 ${escapeHtml(g.group)}</h3>
            </div>
            <div class="card-body">
              <div style="font-weight:700;font-size:0.88rem;margin-bottom:6px;">主題：${escapeHtml(g.topic)}</div>
              <div style="font-size:0.83rem;color:var(--text-secondary);background:var(--bg-muted);padding:8px 10px;border-radius:8px;">
                <strong>結論／進料時間：</strong>${escapeHtml(g.conclusion)}
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else {
    const filtered = todos.filter((t) => {
      if (ui.statusFilter === 'ACTIVE' && t.status === '已結案') return false;
      if (ui.statusFilter === 'OVERDUE' && (t.status === '已結案' || Number(t.overdueDays || 0) <= 0)) return false;
      if (ui.statusFilter === 'CLOSED' && t.status !== '已結案') return false;
      if (ui.deptFilter !== 'ALL' && t.dept !== ui.deptFilter) return false;
      if (ui.ownerFilter !== 'ALL' && t.owner !== ui.ownerFilter) return false;
      if (ui.search) {
        const q = ui.search.toLowerCase();
        if (!`${t.owner} ${t.systemGroup} ${t.vendor} ${t.title} ${t.latestUpdate}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    bodyHtml = `
      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row">
            <button type="button" class="chip-btn ${ui.statusFilter === 'ACTIVE' ? 'active' : ''}" data-td-st="ACTIVE">追蹤中 (${activeCount})</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'OVERDUE' ? 'active' : ''}" data-td-st="OVERDUE">⏰ 逾期事項 (${overdueCount})</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'CLOSED' ? 'active' : ''}" data-td-st="CLOSED">✓ 已結案 (${closedCount})</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'ALL' ? 'active' : ''}" data-td-st="ALL">全部 (${todos.length})</button>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm btn-success" id="btn-td-xlsx">📊 匯出待辦 Excel</button>
          </div>
        </div>
        <div class="filter-row">
          <select id="td-dept" class="select">
            <option value="ALL">全部部門</option>
            <option value="工程部（施工與品管）" ${ui.deptFilter === '工程部（施工與品管）' ? 'selected' : ''}>工程部（施工與品管）</option>
            <option value="設計部" ${ui.deptFilter === '設計部' ? 'selected' : ''}>設計部</option>
          </select>
          <select id="td-owner" class="select">
            <option value="ALL">全部單一主辦 (${owners.length} 位)</option>
            ${owners.map((o) => `<option value="${escapeHtml(o)}" ${ui.ownerFilter === o ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
          </select>
          <input id="td-search" class="input" style="min-width:240px;flex:1;max-width:340px;" placeholder="搜尋議題、廠商、樓層或關鍵字..." value="${escapeHtml(ui.search)}" />
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;">
        ${filtered.length ? filtered.map((t) => {
          const isClosed = t.status === '已結案';
          const pillCls = isClosed ? 'pill-green' : Number(t.overdueDays || 0) > 0 ? 'pill-red' : 'pill-amber';
          return `
            <div class="card" style="border-left:4px solid ${isClosed ? 'var(--status-green)' : Number(t.overdueDays || 0) > 0 ? 'var(--status-red)' : 'var(--status-amber)'};">
              <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                  <div>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                      <span class="pill pill-dark">${escapeHtml(t.owner)}</span>
                      <span class="pill pill-blue">${escapeHtml(t.systemGroup)}</span>
                      <span style="font-size:0.76rem;color:var(--text-muted);">廠商：${escapeHtml(t.vendor)}</span>
                    </div>
                    <div style="font-weight:800;font-size:0.95rem;">${escapeHtml(t.title)}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span class="pill ${pillCls}">
                      ${isClosed ? '✓ 已結案' : (Number(t.overdueDays || 0) > 0 ? `逾期 ${t.overdueDays} 天` : t.status)}
                    </span>
                    <button type="button" class="btn btn-sm btn-primary no-print" data-td-edit="${escapeHtml(t.id)}">✎ 更新 / 結案</button>
                  </div>
                </div>
                <div style="font-size:0.84rem;background:var(--bg-muted);padding:8px 10px;border-radius:8px;color:var(--text-primary);">
                  <strong>最新現況：</strong>${escapeHtml(t.latestUpdate || t.process || '—')}
                </div>
                <div style="font-size:0.75rem;color:var(--text-muted);">
                  提出日：${escapeHtml(t.raiseDate)} ｜ ${escapeHtml(t.dept)} ${t.closedAt ? `｜ 結案日：${escapeHtml(t.closedAt)}` : ''}（更新者：${escapeHtml(t.updatedBy || '系統彙整')}）
                </div>
              </div>
            </div>
          `;
        }).join('') : `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無符合篩選條件的待辦事項</div></div>`}
      </div>
    `;
  }

  const cloudStatus = getCloudApiStatus();
  const gmailMeta = state.settings.gmailSyncMeta || {};
  const isAdmin = Boolean(state.settings.isAdminUnlocked);

  container.innerHTML = `
    <div class="card" style="margin-bottom:12px;border-left:4px solid ${cloudStatus === 'connected' ? 'var(--status-green)' : 'var(--brand-ark)'};">
      <div class="card-body" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.82rem;">
          <span class="pill ${cloudStatus === 'connected' ? 'pill-green' : 'pill-blue'}">
            ${cloudStatus === 'connected' ? '🟢 即時試算表已連線' : '📑 已指定官方試算表（內建快照）'}
          </span>
          <a href="${escapeHtml(PROJECT.sheetUrl)}" target="_blank" rel="noopener" style="font-weight:700;color:var(--brand-navy);">
            📑 試算表：台北富邦_工地現況看板 ↗
          </a>
          ${gmailMeta.lastSyncAt ? `<span class="pill pill-gray mono" style="font-size:0.74rem;">📧 寄信自動更新：${escapeHtml(gmailMeta.lastSyncAt)}</span>` : ''}
          ${gmailMeta.triggerEnabledAt ? `<span class="pill pill-green" style="font-size:0.74rem;">⚡ 每10分鐘自動偵測中</span>` : ''}
        </div>
        <div class="chips-row no-print">
          <button type="button" class="btn btn-sm" id="btn-tk-sync">↻ 同步試算表</button>
          ${isAdmin ? `<button type="button" class="btn btn-sm btn-primary" id="btn-tk-gmail-sync">📥 偵測新寄信</button>` : ''}
        </div>
      </div>
    </div>

    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.tab === 'todos' ? 'active' : ''}" data-tk-tab="todos">📌 主辦待辦事項（分主辦/分群組）</button>
      <button type="button" class="tab-btn ${ui.tab === 'meetings' ? 'active' : ''}" data-tk-tab="meetings">🗓 會議內容記錄（分會議列主題）</button>
      <button type="button" class="tab-btn ${ui.tab === 'groups' ? 'active' : ''}" data-tk-tab="groups">💬 每日群組動態與叫料</button>
    </div>
    ${bodyHtml}
  `;

  document.getElementById('btn-tk-sync')?.addEventListener('click', async () => {
    toast('正在同步 Google 試算表最新會議與待辦...', 'info', 1800);
    const res = await syncFromCloud({ nocache: true });
    if (res.ok) {
      toast(`已同步試算表 (${res.syncedAt})`, 'success');
      renderTracker(container, getState());
    } else if (res.reason === 'pending_upgrade') {
      toast('Apps Script 尚未原地更新新版 Code.gs，目前顯示內建最新快照。', 'info', 4200);
    } else {
      toast(`同步失敗：${res.error || res.reason}`, 'error');
    }
  });

  document.getElementById('btn-tk-gmail-sync')?.addEventListener('click', async () => {
    toast('正在偵測最新寄信報告並更新試算表...', 'info', 2400);
    const res = await postToGas({ action: 'adminSyncGmailReports' }, { queueOnFailure: false });
    if (res.ok) {
      await syncFromCloud({ nocache: true });
      toast(
        `已完成寄信同步（會議 ${res.meetingsUpdated || 0} 場、待辦 ${res.todosMerged || 0} 筆、群組 ${res.groupRowsUpdated || 0} 筆）`,
        'success',
        4200
      );
      renderTracker(container, getState());
    } else {
      toast(res.error || '請先於試算表 Apps Script 原地更新新版 Code.gs', 'warn', 4200);
    }
  });

  container.querySelectorAll('[data-tk-tab]').forEach((b) => {
    b.addEventListener('click', () => { ui.tab = b.dataset.tkTab; renderTracker(container, getState()); });
  });

  if (ui.tab === 'todos') {
    container.querySelectorAll('[data-td-st]').forEach((b) => b.addEventListener('click', () => { ui.statusFilter = b.dataset.tdSt; renderTracker(container, getState()); }));
    document.getElementById('td-dept')?.addEventListener('change', (e) => { ui.deptFilter = e.target.value; renderTracker(container, getState()); });
    document.getElementById('td-owner')?.addEventListener('change', (e) => { ui.ownerFilter = e.target.value; renderTracker(container, getState()); });
    document.getElementById('td-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderTracker(container, getState()); });

    document.getElementById('btn-td-xlsx')?.addEventListener('click', () => {
      const rows = [
        ['ID', '部門', '主辦', '系統群組', '廠商', '提出日', '待辦議題', '逾期天數', '狀態', '最新現況', '結案時間', '更新者'],
        ...todos.map((t) => [t.id, t.dept, t.owner, t.systemGroup, t.vendor, t.raiseDate, t.title, t.overdueDays, t.status, t.latestUpdate, t.closedAt, t.updatedBy])
      ];
      exportWorkbook([{ name: '主辦待辦事項', rows }], `YKE_台北富邦Y2225701_主辦待辦總表_${todayIso()}.xlsx`);
    });

    container.querySelectorAll('[data-td-edit]').forEach((b) => {
      b.addEventListener('click', () => {
        const todo = getState().todos.find((x) => x.id === b.dataset.tdEdit);
        if (!todo) return;
        openModal({
          title: `📌 更新待辦進度 — ${todo.owner}`,
          maxWidth: '540px',
          bodyHtml: `
            <div style="margin-bottom:10px;font-weight:700;font-size:0.94rem;">${escapeHtml(todo.title)}</div>
            <div class="form-grid" style="grid-template-columns:1fr 1fr;margin-bottom:10px;">
              <div class="field">
                <label for="td-m-status">辦理狀態</label>
                <select id="td-m-status" class="select">
                  ${['進行中', '待回覆', '逾期追蹤', '已結案'].map((s) => `<option ${todo.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="td-m-who">更新人員</label>
                <input id="td-m-who" class="input" value="${escapeHtml(state.settings.userName || todo.owner)}" />
              </div>
            </div>
            <div class="field">
              <label for="td-m-note">最新現況／處理說明</label>
              <textarea id="td-m-note" class="textarea" rows="4">${escapeHtml(todo.latestUpdate || '')}</textarea>
            </div>
          `,
          footerHtml: `
            <button type="button" class="btn" id="td-m-cancel">取消</button>
            <button type="button" class="btn btn-success" id="td-m-close-now">✓ 一鍵直接結案</button>
            <button type="button" class="btn btn-primary" id="td-m-save">💾 儲存更新</button>
          `,
          onMount: () => {
            const commit = async (forceClose = false) => {
              const status = forceClose ? '已結案' : document.getElementById('td-m-status').value;
              const note = document.getElementById('td-m-note').value.trim();
              const who = document.getElementById('td-m-who').value.trim() || '現場人員';
              const closedAt = status === '已結案' ? (todo.closedAt || nowTimestamp()) : '';
              const updated = { ...todo, status, latestUpdate: note, closedAt, updatedBy: who };

              saveState((prev) => ({
                ...prev,
                todos: prev.todos.map((x) => x.id === todo.id ? updated : x)
              }), 'todo-update');
              closeModal();
              renderTracker(container, getState());

              const res = await postToGas({ action: 'updateTodoStatus', todo: updated });
              toast(
                res.localOnly ? `已更新待辦（本機）：${status}` : (res.queued ? '已離線暫存待辦更新' : `已同步試算表：${todo.owner}（${status}）`),
                res.queued ? 'warn' : 'success'
              );
            };
            document.getElementById('td-m-cancel')?.addEventListener('click', closeModal);
            document.getElementById('td-m-save')?.addEventListener('click', () => commit(false));
            document.getElementById('td-m-close-now')?.addEventListener('click', () => commit(true));
          }
        });
      });
    });
  }
}
