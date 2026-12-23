import { PROJECT } from '../config.js';
import { getState, saveState, todoDedupeKey } from '../storage.js';
import { postToGas, syncFromCloud, getCloudApiStatus, getPendingEntityKeys } from '../api.js';
import { openSyncGuideModal } from '../app.js';
import { escapeHtml, toast, openModal, closeModal, nowTimestamp, exportWorkbook, todayIso, openReadOnlyDocViewer } from '../utils.js';
import { GEMINI_FAST_MODELS, getAdminGeminiConfig, saveAdminGeminiConfig, executeTodoCommandWithGemini } from '../gemini-client.js';

const ui = {
  tab: 'todos', // todos | person_list | meetings | groups
  deptFilter: 'ALL',
  ownerFilter: 'ALL',
  systemFilter: 'ALL',
  statusFilter: 'ACTIVE', // ACTIVE | OVERDUE | CLOSED | ALL
  search: '',
  statsMode: 'owner', // owner | system | hidden
  visibleLimit: 40,
  selectedMeetingId: 'ALL',
  mtgSearch: '',
  expandAllMtgItems: true,
  selectedIds: new Set(),
  personOwner: '',
  personPrimarySys: 'AUTO',
  aiPrompt: '',
  aiResult: null,
  aiBusy: false
};

export function renderTracker(container, state) {
  const todos = state.todos || [];
  const depts = Array.from(new Set(todos.map((t) => t.dept).filter(Boolean)));
  const activeDepts = Array.from(new Set(todos.filter((t) => t.status !== '已結案').map((t) => t.dept).filter(Boolean)));
  const ownerCounts = new Map();
  const sysCounts = new Map();
  todos.forEach((t) => {
    const o = t.owner || '待指派';
    if (!ownerCounts.has(o)) ownerCounts.set(o, { name: o, dept: t.dept || '', total: 0, active: 0, overdue: 0, closed: 0 });
    const oc = ownerCounts.get(o);
    oc.total += 1;
    if (t.status === '已結案') oc.closed += 1;
    else {
      oc.active += 1;
      if (Number(t.overdueDays || 0) > 0) oc.overdue += 1;
    }

    const sg = t.systemGroup || '綜合';
    if (!sysCounts.has(sg)) sysCounts.set(sg, { name: sg, total: 0, active: 0, overdue: 0, closed: 0 });
    const sc = sysCounts.get(sg);
    sc.total += 1;
    if (t.status === '已結案') sc.closed += 1;
    else {
      sc.active += 1;
      if (Number(t.overdueDays || 0) > 0) sc.overdue += 1;
    }
  });

  const ownerList = Array.from(ownerCounts.values()).sort((a, b) => b.active - a.active || b.total - a.total);
  const sysList = Array.from(sysCounts.values()).sort((a, b) => b.active - a.active || b.total - a.total);
  const activeOwnerList = ownerList.filter((o) => o.active > 0);
  const activeSysList = sysList.filter((s) => s.active > 0);
  const activeCount = todos.filter((t) => t.status !== '已結案').length;
  const overdueCount = todos.filter((t) => t.status !== '已結案' && Number(t.overdueDays || 0) > 0).length;
  const closedCount = todos.filter((t) => t.status === '已結案').length;
  const isAdmin = Boolean(state.settings?.isAdminUnlocked);

  let bodyHtml = '';

  if (ui.tab === 'meetings') {
    const meetings = state.meetings || [];
    const filteredMtgs = meetings.filter((m) => {
      if (ui.selectedMeetingId !== 'ALL' && m.id !== ui.selectedMeetingId) return false;
      if (ui.mtgSearch) {
        const q = ui.mtgSearch.toLowerCase();
        const hay = `${m.title} ${m.host} ${m.summary} ${(m.topics || []).join(' ')} ${(m.items || []).map((i) => `${i.owner} ${i.title} ${i.latestUpdate}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    bodyHtml = `
      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row scroll-strip">
            <button type="button" class="chip-btn ${ui.selectedMeetingId === 'ALL' ? 'active' : ''}" data-mtg-pick="ALL">全部會議 (${meetings.length} 場)</button>
            ${meetings.map((m) => {
              const cnt = (m.items || []).length || (m.topics || []).length;
              const shortLabel = m.title.length > 18 ? m.title.slice(0, 18) + '…' : m.title;
              return `
                <button type="button" class="chip-btn ${ui.selectedMeetingId === m.id ? 'active' : ''}" data-mtg-pick="${escapeHtml(m.id)}">
                  ${m.id.includes('WEEKLY') ? '📊 ' : ''}${escapeHtml(shortLabel)} (${cnt})
                </button>
              `;
            }).join('')}
          </div>
        </div>
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row" style="flex:1;">
            <select id="mtg-select" class="select" style="max-width:340px;">
              <option value="ALL">切換檢視特定會議（目前：全部 ${meetings.length} 場）</option>
              ${meetings.map((m) => `<option value="${escapeHtml(m.id)}" ${ui.selectedMeetingId === m.id ? 'selected' : ''}>${escapeHtml(m.date)} · ${escapeHtml(m.title)}</option>`).join('')}
            </select>
            <input id="mtg-search" class="input" style="min-width:220px;max-width:300px;" placeholder="搜尋會議討論議題、主辦、內容..." value="${escapeHtml(ui.mtgSearch)}" />
          </div>
          <button type="button" class="btn btn-sm" id="btn-mtg-toggle-expand">
            ${ui.expandAllMtgItems ? '▼ 收合詳細歷程' : '▶ 展開全部歷程'}
          </button>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:14px;">
        ${filteredMtgs.length ? filteredMtgs.map((m) => {
          const fullItems = Array.isArray(m.items) && m.items.length ? m.items : [];
          const totalTopicCnt = fullItems.length || (m.topics || []).length;
          return `
            <div class="card" style="${m.id.includes('WEEKLY') ? 'border-left:4px solid var(--brand-ark);' : ''}">
              <div class="card-header">
                <div>
                  <div style="font-size:0.75rem;color:var(--text-muted);" class="mono">${escapeHtml(m.date)} · 主辦單位：${escapeHtml(m.host)}</div>
                  <h3 class="card-title">🗓 ${escapeHtml(m.title)}</h3>
                </div>
                <div class="chips-row">
                  <span class="pill pill-blue">全列 ${totalTopicCnt} 項討論與追蹤議題</span>
                  ${m.docUrl ? `<button type="button" class="btn btn-sm btn-primary" data-mtg-view-doc="${escapeHtml(m.id)}">👁️ 線上唯讀檢視週報</button>` : ''}
                </div>
              </div>
              <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
                ${(m.topics || []).slice(0, fullItems.length ? 1 : 20).map((tp) => `
                  <div style="padding:8px 10px;background:var(--bg-muted);border-left:3px solid var(--brand-ark);border-radius:6px;font-size:0.86rem;">
                    ${escapeHtml(tp)}
                  </div>
                `).join('')}
                ${(m.blockers || []).map((bk) => `
                  <div style="padding:8px 10px;background:#fef2f2;border-left:3px solid var(--status-red);border-radius:6px;font-size:0.86rem;color:#991b1b;">
                    <strong>⚠ ${escapeHtml(bk)}</strong>
                  </div>
                `).join('')}

                ${fullItems.length ? `
                  <div style="margin-top:4px;display:flex;flex-direction:column;gap:8px;">
                    ${fullItems.map((it, idx) => `
                      <div style="border:1px solid var(--border);border-radius:9px;padding:10px 12px;background:#ffffff;">
                        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                          <div style="font-weight:800;font-size:0.9rem;color:var(--brand-navy);">
                            <span class="mono" style="color:var(--brand-ark-dark);">#${idx + 1}</span>
                            <span class="pill pill-dark" style="margin:0 4px;">${escapeHtml(it.owner)}</span>
                            ${escapeHtml(it.title)}
                          </div>
                          <div class="chips-row">
                            <span class="mono" style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(it.date)}</span>
                            <span class="pill ${/逾期|已過|不合規|卡點/.test(it.status) ? 'pill-red' : 'pill-blue'}">${escapeHtml(it.status || '追蹤中')}</span>
                          </div>
                        </div>
                        ${ui.expandAllMtgItems && it.process && it.process !== it.title ? `
                          <div style="font-size:0.81rem;color:var(--text-secondary);margin-top:6px;">${escapeHtml(it.process)}</div>
                        ` : ''}
                        ${it.latestUpdate ? `
                          <div style="font-size:0.82rem;background:var(--bg-muted);padding:6px 9px;border-radius:6px;margin-top:6px;">
                            <strong>➔ 最新狀態／應對：</strong>${escapeHtml(it.latestUpdate)}
                          </div>
                        ` : ''}
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            </div>
          `;
        }).join('') : `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無符合篩選條件之會議紀錄</div></div>`}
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
  } else if (ui.tab === 'person_list') {
    if (!ui.personOwner || !activeOwnerList.some((o) => o.name === ui.personOwner)) {
      ui.personOwner = activeOwnerList[0]?.name || ownerList[0]?.name || '';
    }
    const personItems = todos.filter((t) => t.status !== '已結案' && (t.owner || '待指派') === ui.personOwner);
    const sysFreq = new Map();
    personItems.forEach((t) => {
      const sg = t.systemGroup || '綜合';
      sysFreq.set(sg, (sysFreq.get(sg) || 0) + 1);
    });
    const autoPrimarySys = Array.from(sysFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const primarySys = (ui.personPrimarySys && ui.personPrimarySys !== 'AUTO') ? ui.personPrimarySys : autoPrimarySys;
    const allPersonSystems = Array.from(new Set([...sysList.map((s) => s.name), ...Array.from(sysFreq.keys())]));

    const groupedMap = new Map();
    personItems.forEach((t) => {
      const sg = t.systemGroup || '綜合';
      if (!groupedMap.has(sg)) groupedMap.set(sg, []);
      groupedMap.get(sg).push(t);
    });
    const dateKey = (t) => String(t.dueDate || t.raiseDate || '9999/99/99').replace(/-/g, '/');
    const sortedGroups = Array.from(groupedMap.entries())
      .map(([sg, list]) => [sg, [...list].sort((a, b) => dateKey(a).localeCompare(dateKey(b)))])
      .sort((a, b) => {
        if (a[0] === primarySys && b[0] !== primarySys) return -1;
        if (b[0] === primarySys && a[0] !== primarySys) return 1;
        return b[1].length - a[1].length;
      });

    bodyHtml = `
      <div class="card" style="margin-bottom:14px;border-top:3px solid var(--brand-ark);">
        <div class="card-header" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h3 class="card-title">👤 個人待辦條列總覽（依系統群組分類・負責系統置頂・依要求日期排序）</h3>
            <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:2px;">
              選擇任一主辦人員，系統自動將其主要負責系統排在最前方，並依要求／提出日期由早到晚條列顯示。
            </div>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm btn-primary" id="btn-pl-copy-line">📋 複製純條列文字（LINE 群組用）</button>
          </div>
        </div>
        <div class="card-body" style="padding:10px 14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;border-top:1px solid var(--border);">
          <div class="field" style="min-width:190px;margin:0;">
            <label for="tk-person-select" style="font-size:0.74rem;">選擇人員（追蹤中 ${activeOwnerList.length} 人）</label>
            <select id="tk-person-select" class="select">
              ${activeOwnerList.map((o) => `<option value="${escapeHtml(o.name)}" ${ui.personOwner === o.name ? 'selected' : ''}>${escapeHtml(o.name)} (${o.active} 項${o.overdue ? ` / 逾${o.overdue}` : ''})</option>`).join('')}
            </select>
          </div>
          <div class="field" style="min-width:190px;margin:0;">
            <label for="tk-person-primary-sys" style="font-size:0.74rem;">優先置頂負責系統</label>
            <select id="tk-person-primary-sys" class="select">
              <option value="AUTO" ${ui.personPrimarySys === 'AUTO' ? 'selected' : ''}>自動置頂（最多項：${escapeHtml(autoPrimarySys || '無')}）</option>
              ${allPersonSystems.map((sg) => `<option value="${escapeHtml(sg)}" ${ui.personPrimarySys === sg ? 'selected' : ''}>${escapeHtml(sg)}</option>`).join('')}
            </select>
          </div>
          <div style="font-size:0.82rem;color:var(--text-secondary);">
            目前共 <strong class="mono">${personItems.length}</strong> 筆追蹤中待辦，分屬 <strong>${sortedGroups.length}</strong> 個系統群組
          </div>
        </div>
      </div>

      ${sortedGroups.length ? sortedGroups.map(([sg, list]) => {
        const isPrimary = sg === primarySys;
        return `
          <div class="card" style="margin-bottom:12px;border-left:4px solid ${isPrimary ? 'var(--brand-ark-dark)' : 'var(--brand-navy)'};">
            <div class="card-header" style="padding:8px 14px;">
              <h3 class="card-title" style="font-size:0.92rem;">
                ${isPrimary ? '⭐ 負責系統優先：' : '🧩 '}${escapeHtml(sg)}（${list.length} 項）
              </h3>
              <span style="font-size:0.74rem;color:var(--text-muted);">依要求／提出日期由早到晚排序</span>
            </div>
            <div class="card-body" style="padding:8px 14px;">
              <ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px;">
                ${list.map((t) => `
                  <li style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:#fff;">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                      <div style="flex:1;min-width:220px;">
                        <div style="font-weight:800;font-size:0.88rem;color:var(--brand-navy);">
                          ${escapeHtml(t.title)}
                        </div>
                        <div style="font-size:0.77rem;color:var(--text-secondary);margin-top:3px;">
                          <span class="pill ${Number(t.overdueDays || 0) > 0 ? 'pill-red' : 'pill-amber'} mono" style="font-size:0.7rem;">
                            ${t.dueDate ? `要求日：${escapeHtml(t.dueDate)}` : `提出日：${escapeHtml(t.raiseDate || '-')}`}
                            ${Number(t.overdueDays || 0) > 0 ? `（逾期 ${t.overdueDays} 天）` : ''}
                          </span>
                          ${t.vendor ? ` ｜ 廠商/區域：<strong>${escapeHtml(t.vendor)}</strong>` : ''}
                          ${t.latestUpdate ? ` ｜ 進度：${escapeHtml(t.latestUpdate)}` : ''}
                        </div>
                      </div>
                      <div class="chips-row no-print">
                        <button type="button" class="btn btn-sm btn-success" data-pl-close="${escapeHtml(t.id)}">✓ 結案</button>
                        <button type="button" class="btn btn-sm" data-td-edit="${escapeHtml(t.id)}">✎ 編輯</button>
                      </div>
                    </div>
                  </li>
                `).join('')}
              </ol>
            </div>
          </div>
        `;
      }).join('') : `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);padding:24px;">${escapeHtml(ui.personOwner)} 目前無追蹤中待辦事項</div></div>`}
    `;
  } else {
    const filtered = todos.filter((t) => {
      if (ui.statusFilter === 'ACTIVE' && t.status === '已結案') return false;
      if (ui.statusFilter === 'OVERDUE' && (t.status === '已結案' || Number(t.overdueDays || 0) <= 0)) return false;
      if (ui.statusFilter === 'CLOSED' && t.status !== '已結案') return false;
      if (ui.deptFilter !== 'ALL' && t.dept !== ui.deptFilter) return false;
      if (ui.ownerFilter !== 'ALL' && t.owner !== ui.ownerFilter) return false;
      if (ui.systemFilter !== 'ALL' && t.systemGroup !== ui.systemFilter) return false;
      if (ui.search) {
        const q = ui.search.toLowerCase();
        if (!`${t.owner} ${t.dept} ${t.systemGroup} ${t.vendor} ${t.title} ${t.latestUpdate} ${t.process}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    const showAllInStat = ui.statusFilter === 'CLOSED' || ui.statusFilter === 'ALL';
    const shownOwnerList = showAllInStat ? ownerList : activeOwnerList;
    const shownSysList = showAllInStat ? sysList : activeSysList;
    const shownDepts = showAllInStat ? depts : activeDepts;
    const shownTodos = filtered.slice(0, ui.visibleLimit);
    const statRows = ui.statsMode === 'system' ? shownSysList : shownOwnerList;

    const gCfg = getAdminGeminiConfig();
    const adminAiHtml = isAdmin ? `
      <div class="card" style="margin-bottom:14px;border-left:4px solid #6366f1;" id="tk-admin-ai-card">
        <div class="card-header" style="padding:8px 14px;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h3 class="card-title" style="font-size:0.94rem;">🤖 管理者專屬 AI 待辦指揮官（${escapeHtml(gCfg.model)} · 僅您可使用）</h3>
            <span class="pill ${gCfg.apiKey ? 'pill-green' : 'pill-amber'}" style="font-size:0.72rem;">
              ${gCfg.apiKey ? '🔑 Google API 已設定（本機儲存）' : '⚠️ 尚未設定 Google API Key'}
            </span>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm" id="btn-tk-ai-cfg">🔑 設定 Google API Key / 模型</button>
          </div>
        </div>
        <div class="card-body" style="padding:10px 14px;">
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-bottom:6px;">
            支援四種自然語言指令：<strong>① 新增匯入待辦</strong>（貼上需求/LINE對話）｜<strong>② 改派移動給別人</strong>（例如「把 15F 空調箱移交給張之謙」）｜<strong>③ 對話直接消除結案</strong>（例如「我已完成 15F 配電盤送審，幫我消除」）｜<strong>④ 快速查找</strong>。一般同仁僅使用下方本地關鍵字搜尋，不會耗用您的 API 流量。
          </div>
          <div style="display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap;">
            <textarea id="tk-ai-input" class="textarea" rows="2" style="flex:1;min-width:260px;" placeholder="輸入待辦需求、改派指令、已完成消除說明或查找問題...">${escapeHtml(ui.aiPrompt)}</textarea>
            <button type="button" class="btn btn-primary" id="btn-tk-ai-run" ${ui.aiBusy ? 'disabled' : ''}>
              ${ui.aiBusy ? '⏳ AI 解析中...' : '⚡ AI 解析執行'}
            </button>
          </div>
          ${ui.aiResult ? `
            <div style="margin-top:10px;padding:10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <strong style="font-size:0.84rem;color:var(--brand-navy);">🧠 AI 判讀結果：${escapeHtml(ui.aiResult.summary)}</strong>
                <div class="chips-row">
                  ${ui.aiResult.operations.some((op) => op.op !== 'find')
                    ? `<button type="button" class="btn btn-sm btn-success" id="btn-tk-ai-apply">✅ 確認套用並同步試算表</button>`
                    : ''}
                  <button type="button" class="btn btn-sm" id="btn-tk-ai-clear">清除</button>
                </div>
              </div>
              <ul style="margin:0;padding-left:18px;font-size:0.8rem;display:flex;flex-direction:column;gap:4px;">
                ${ui.aiResult.operations.map((op) => {
                  if (op.op === 'add') return `<li><strong>➕ 新增待辦：</strong>[${escapeHtml(op.owner)}｜${escapeHtml(op.systemGroup)}] ${escapeHtml(op.title)} ${op.dueDate ? `(期限 ${escapeHtml(op.dueDate)})` : ''}</li>`;
                  if (op.op === 'reassign') return `<li><strong>🔄 改派給別人：</strong>${escapeHtml(op.todoId)} → 移交給 <strong>${escapeHtml(op.newOwner)}</strong> ${op.note ? `(${escapeHtml(op.note)})` : ''}</li>`;
                  if (op.op === 'close') return `<li><strong>✅ 消除結案：</strong>${escapeHtml(op.todoId)} ${op.note ? `(${escapeHtml(op.note)})` : ''}</li>`;
                  return `<li><strong>🔍 查找：</strong>${escapeHtml(op.answer || (op.todoIds || []).join(', '))}</li>`;
                }).join('')}
              </ul>
            </div>
          ` : ''}
        </div>
      </div>
    ` : '';

    bodyHtml = `
      ${adminAiHtml}
      <div class="card" style="margin-bottom:14px;">
        <div class="card-header">
          <div>
            <h3 class="card-title">📊 待辦統計總表（追蹤中 ${activeCount} 項｜${activeOwnerList.length} 位主辦｜逾期 ${overdueCount} 項）</h3>
            <div style="font-size:0.73rem;color:var(--text-muted);margin-top:2px;">已結案事項滿 1 天自動清理，僅顯示尚有待辦之主辦與數量，維持版面精簡。</div>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="chip-btn ${ui.statsMode === 'owner' ? 'active' : ''}" data-stat-mode="owner">👤 依主辦 (${shownOwnerList.length})</button>
            <button type="button" class="chip-btn ${ui.statsMode === 'system' ? 'active' : ''}" data-stat-mode="system">🧩 依系統群組 (${shownSysList.length})</button>
            <button type="button" class="btn btn-sm" id="btn-stat-toggle">${ui.statsMode === 'hidden' ? '展開統計表' : '收合'}</button>
          </div>
        </div>
        ${ui.statsMode !== 'hidden' ? `
          <div class="table-scroll-wrap" style="max-height:270px;border:none;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${ui.statsMode === 'system' ? '系統群組' : '主辦人／單位'}</th>
                  ${ui.statsMode === 'owner' ? '<th>分類</th>' : ''}
                  <th>追蹤中</th>
                  <th>逾期</th>
                  <th>今日已結案</th>
                  <th>完成率</th>
                </tr>
              </thead>
              <tbody>
                ${statRows.map((row) => {
                  const pct = row.total ? Math.round((row.closed / row.total) * 100) : 0;
                  const isSel = ui.statsMode === 'system' ? (ui.systemFilter === row.name) : (ui.ownerFilter === row.name);
                  return `
                    <tr data-stat-pick="${ui.statsMode}:${escapeHtml(row.name)}" style="cursor:pointer;${isSel ? 'background:var(--brand-ark-soft);' : ''}">
                      <td><strong>${escapeHtml(row.name)}</strong></td>
                      ${ui.statsMode === 'owner' ? `<td style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(row.dept)}</td>` : ''}
                      <td class="mono"><strong>${row.active}</strong></td>
                      <td class="mono">${row.overdue > 0 ? `<span class="pill pill-red">${row.overdue}</span>` : '0'}</td>
                      <td class="mono">${row.closed}</td>
                      <td style="min-width:105px;">
                        <div style="display:flex;align-items:center;gap:6px;">
                          <div style="flex:1;height:6px;background:#e2e8f0;border-radius:99px;overflow:hidden;">
                            <div style="width:${pct}%;height:100%;background:var(--brand-ark-dark);"></div>
                          </div>
                          <span class="mono" style="font-size:0.73rem;">${pct}%</span>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>

      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row scroll-strip">
            <button type="button" class="chip-btn ${ui.statusFilter === 'ACTIVE' ? 'active' : ''}" data-td-st="ACTIVE">追蹤中 (${activeCount})</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'OVERDUE' ? 'active' : ''}" data-td-st="OVERDUE">⏰ 逾期事項 (${overdueCount})</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'CLOSED' ? 'active' : ''}" data-td-st="CLOSED">✓ 已結案 (${closedCount})</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'ALL' ? 'active' : ''}" data-td-st="ALL">全部 (${todos.length})</button>
            ${(ui.ownerFilter !== 'ALL' || ui.systemFilter !== 'ALL' || ui.deptFilter !== 'ALL' || ui.search) ? `<button type="button" class="btn btn-sm" id="btn-td-reset">↺ 重設篩選</button>` : ''}
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm btn-primary" id="btn-td-add">＋ 新增待辦</button>
            ${closedCount > 0 ? `<button type="button" class="btn btn-sm" id="btn-td-purge-closed" title="立即清理已結案項目（系統亦會於結案滿 1 天自動清理）">🧹 清理已結案 (${closedCount})</button>` : ''}
            <button type="button" class="btn btn-sm btn-success" id="btn-td-xlsx">📊 匯出待辦 Excel (${filtered.length}筆)</button>
          </div>
        </div>
        <div class="filter-row">
          <select id="td-dept" class="select">
            <option value="ALL">全部單位類別 (${shownDepts.length})</option>
            ${shownDepts.map((dp) => `<option value="${escapeHtml(dp)}" ${ui.deptFilter === dp ? 'selected' : ''}>${escapeHtml(dp)}</option>`).join('')}
          </select>
          <select id="td-owner" class="select">
            <option value="ALL">全部主辦 (${shownOwnerList.length} 位)</option>
            ${shownOwnerList.map((o) => `<option value="${escapeHtml(o.name)}" ${ui.ownerFilter === o.name ? 'selected' : ''}>${escapeHtml(o.name)} (${o.active} 項${o.overdue ? ` / 逾${o.overdue}` : ''})</option>`).join('')}
          </select>
          <select id="td-sys" class="select">
            <option value="ALL">全部系統群組 (${shownSysList.length})</option>
            ${shownSysList.map((s) => `<option value="${escapeHtml(s.name)}" ${ui.systemFilter === s.name ? 'selected' : ''}>${escapeHtml(s.name)} (${s.active})</option>`).join('')}
          </select>
          <input id="td-search" class="input" style="min-width:220px;flex:1;" placeholder="搜尋議題、廠商、樓層、進度..." value="${escapeHtml(ui.search)}" />
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;padding:8px 12px;background:#f8fafc;border:1px solid var(--border);border-radius:10px;">
        <div style="font-size:0.82rem;color:var(--text-secondary);">
          目前顯示 <strong>${shownTodos.length}</strong> / 共符合 <strong>${filtered.length}</strong> 筆待辦事項
          ${ui.selectedIds.size > 0 ? `<span class="pill pill-blue" style="margin-left:6px;">已勾選 ${ui.selectedIds.size} 筆</span>` : ''}
        </div>
        <div class="chips-row no-print" style="gap:6px;">
          <button type="button" class="btn btn-sm" id="btn-td-select-all">☑️ 全選本頁未結案</button>
          ${ui.selectedIds.size > 0 ? `<button type="button" class="btn btn-sm" id="btn-td-clear-sel">☐ 取消選取</button>` : ''}
          ${ui.selectedIds.size > 0 ? `<button type="button" class="btn btn-sm btn-success" id="btn-td-batch-close">✓ 批次結案已選 (${ui.selectedIds.size} 筆)</button>` : ''}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;">
        ${(() => {
          const pendingKeys = getPendingEntityKeys(state);
          return shownTodos.length ? shownTodos.map((t) => {
            const isClosed = t.status === '已結案';
            const isChecked = ui.selectedIds.has(t.id);
            const nk = `${t.owner || ''}|${t.title || ''}`.replace(/\s+/g, '');
            const isPending = pendingKeys.has(`todo:${nk}`) || pendingKeys.has(`todoId:${String(t.id || '').trim()}`) || t.syncState === 'pending';
            const isSynced = !isPending && t.syncState === 'synced';
            const pillCls = isClosed ? 'pill-green' : Number(t.overdueDays || 0) > 0 ? 'pill-red' : 'pill-amber';
            const syncBadge = isPending
              ? '<span class="pill pill-amber" title="已寫入本機暫存，待 Apps Script 更新新版 Code.gs 後一次寫回試算表">⏳ 待補傳試算表</span>'
              : (isSynced ? '<span class="pill pill-green" title="已寫入 Google 試算表">☁️ 已同步試算表</span>' : '');
            return `
              <div class="card" style="border-left:4px solid ${isClosed ? 'var(--status-green)' : Number(t.overdueDays || 0) > 0 ? 'var(--status-red)' : 'var(--status-amber)'};${isChecked ? 'box-shadow:0 0 0 2px rgba(0,184,148,0.45);background:#f0fdf4;' : ''}">
                <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                    <div style="display:flex;align-items:flex-start;gap:10px;flex:1;min-width:220px;">
                      <input type="checkbox" class="no-print" data-td-chk="${escapeHtml(t.id)}" ${isChecked ? 'checked' : ''} style="width:18px;height:18px;margin-top:3px;accent-color:var(--brand-ark);cursor:pointer;flex-shrink:0;" title="勾選以批次結案" />
                      <div>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                          <span class="pill pill-dark">${escapeHtml(t.owner)}</span>
                          <span class="pill pill-blue">${escapeHtml(t.systemGroup)}</span>
                          <span style="font-size:0.76rem;color:var(--text-muted);">廠商：${escapeHtml(t.vendor)}</span>
                        </div>
                        <div style="font-weight:800;font-size:0.95rem;">${escapeHtml(t.title)}</div>
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <span class="pill ${pillCls}">
                        ${isClosed ? '✓ 已結案' : (Number(t.overdueDays || 0) > 0 ? `逾期 ${t.overdueDays} 天` : t.status)}
                      </span>
                      ${syncBadge}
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
          }).join('') : `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無符合篩選條件的待辦事項</div></div>`;
        })()}
        ${filtered.length > shownTodos.length ? `
          <button type="button" class="btn btn-navy" id="btn-td-more" style="align-self:center;min-width:240px;">
            載入更多待辦（還有 ${filtered.length - shownTodos.length} 筆）
          </button>
        ` : ''}
      </div>
    `;
  }

  const cloudStatus = getCloudApiStatus();
  const gmailMeta = state.settings.gmailSyncMeta || {};

  container.innerHTML = `
    <div class="card" style="margin-bottom:12px;border-left:4px solid ${cloudStatus === 'connected' ? 'var(--status-green)' : (cloudStatus === 'pending_upgrade' ? 'var(--status-amber)' : 'var(--brand-ark)')};">
      <div class="card-body" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.82rem;">
          <span class="pill ${cloudStatus === 'connected' ? 'pill-green' : (cloudStatus === 'pending_upgrade' ? 'pill-amber' : 'pill-blue')}">
            ${cloudStatus === 'connected' ? '🟢 即時試算表已連線' : (cloudStatus === 'pending_upgrade' ? '🟠 待更新 Apps Script（目前僅暫存本機）' : '📑 已匯入 12/15 Gmail 完整彙報')}
          </span>
          ${isAdmin
            ? `<a href="${escapeHtml(PROJECT.sheetUrl)}" target="_blank" rel="noopener" style="font-weight:700;color:var(--brand-navy);">📑 試算表：台北富邦_工地現況看板 ↗</a>`
            : `<span style="font-weight:700;color:var(--brand-navy);">📑 資料庫：台北富邦_工地現況看板（已連動）</span>`}
          ${gmailMeta.lastSyncAt ? `<span class="pill pill-gray mono" style="font-size:0.74rem;">📧 寄信更新：${escapeHtml(gmailMeta.lastSyncAt)}</span>` : ''}
        </div>
        <div class="chips-row no-print">
          ${cloudStatus !== 'connected' ? `<button type="button" class="btn btn-sm btn-primary" id="btn-tk-open-guide">🛠️ 開通即時同步</button>` : ''}
          <button type="button" class="btn btn-sm" id="btn-tk-sync">↻ 同步試算表</button>
          ${isAdmin ? `<button type="button" class="btn btn-sm btn-navy" id="btn-tk-gmail-sync">📥 同步近14日週報＆機電會議</button>` : ''}
        </div>
      </div>
    </div>

    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.tab === 'todos' ? 'active' : ''}" data-tk-tab="todos">📌 主辦待辦總表 (追蹤中 ${activeCount}項/${activeOwnerList.length}人)</button>
      <button type="button" class="tab-btn ${ui.tab === 'person_list' ? 'active' : ''}" data-tk-tab="person_list">👤 個人條列總覽</button>
      <button type="button" class="tab-btn ${ui.tab === 'meetings' ? 'active' : ''}" data-tk-tab="meetings">🗓 會議記錄與週報 (${(state.meetings || []).length}場)</button>
      <button type="button" class="tab-btn ${ui.tab === 'groups' ? 'active' : ''}" data-tk-tab="groups">💬 每日群組動態與叫料</button>
    </div>
    ${bodyHtml}
  `;

  document.getElementById('btn-tk-open-guide')?.addEventListener('click', () => openSyncGuideModal());

  document.getElementById('btn-tk-sync')?.addEventListener('click', async () => {
    toast('正在同步 Google 試算表最新會議與待辦...', 'info', 1800);
    const res = await syncFromCloud({ nocache: true });
    if (res.ok) {
      toast(`已同步試算表 (${res.syncedAt})`, 'success');
      renderTracker(container, getState());
    } else if (res.reason === 'pending_upgrade') {
      toast('試算表 Apps Script 尚未更新新版 Code.gs，目前顯示內建最新實料快照。', 'warn', 4200);
      renderTracker(container, getState());
    } else {
      toast(`同步失敗：${res.error || res.reason}`, 'error');
    }
  });

  document.getElementById('btn-tk-gmail-sync')?.addEventListener('click', async () => {
    toast('正在偵測近 14 日（2 週內）工程週報、每週機電會議紀錄與待辦...', 'info', 2800);
    const res = await postToGas({ action: 'adminSyncGmailReports', days: 14 }, { queueOnFailure: false });
    if (res.ok) {
      await syncFromCloud({ nocache: true });
      toast(`✅ 寄信同步完成（會議 ${res.meetingsUpdated || 0} 場、待辦 ${res.todosMerged || 0} 筆、出工 ${res.laborUpdated || 0} 筆、送審 ${res.submittalsUpdated || 0} 筆）`, 'success', 4800);
      renderTracker(container, getState());
    } else {
      toast(res.error || '請先於試算表 Apps Script 更新新版 Code.gs', 'warn', 4500);
    }
  });

  container.querySelectorAll('[data-tk-tab]').forEach((b) => {
    b.addEventListener('click', () => { ui.tab = b.dataset.tkTab; renderTracker(container, getState()); });
  });

  if (ui.tab === 'person_list') {
    document.getElementById('tk-person-select')?.addEventListener('change', (e) => {
      ui.personOwner = e.target.value;
      ui.personPrimarySys = 'AUTO';
      renderTracker(container, getState());
    });
    document.getElementById('tk-person-primary-sys')?.addEventListener('change', (e) => {
      ui.personPrimarySys = e.target.value;
      renderTracker(container, getState());
    });
    document.getElementById('btn-pl-copy-line')?.addEventListener('click', async () => {
      const personItems = (getState().todos || []).filter((t) => t.status !== '已結案' && (t.owner || '待指派') === ui.personOwner);
      const grp = new Map();
      personItems.forEach((t) => {
        const sg = t.systemGroup || '綜合';
        if (!grp.has(sg)) grp.set(sg, []);
        grp.get(sg).push(t);
      });
      const dk = (t) => String(t.dueDate || t.raiseDate || '9999/99/99').replace(/-/g, '/');
      const lines = [`【${ui.personOwner} 待辦事項清單（共 ${personItems.length} 項）】`];
      Array.from(grp.entries()).forEach(([sg, list]) => {
        lines.push(`\n▸ ${sg}（${list.length}項）`);
        list.sort((a, b) => dk(a).localeCompare(dk(b))).forEach((t, idx) => {
          lines.push(`${idx + 1}. ${t.title}（${t.dueDate ? `要求:${t.dueDate}` : `提出:${t.raiseDate || '-'}`}${t.vendor ? `｜${t.vendor}` : ''}）`);
        });
      });
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        toast('已複製純條列文字，可直接貼上 LINE 群組', 'success');
      } catch (_) {
        toast('複製失敗，請手動選取', 'error');
      }
    });
    container.querySelectorAll('[data-pl-close]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.plClose;
        const todo = (getState().todos || []).find((x) => x.id === id);
        if (!todo) return;
        const now = nowTimestamp();
        const who = getState().settings?.userName || ui.personOwner || '現場人員';
        const updated = { ...todo, status: '已結案', closedAt: now, updatedBy: who, syncState: 'pending' };
        saveState((prev) => ({
          ...prev,
          todos: (prev.todos || []).map((x) => (x.id === id ? updated : x))
        }), 'todo-person-close');
        renderTracker(container, getState());
        toast(`✓ 已結案：${todo.title}`, 'success');
        const res = await postToGas({ action: 'updateTodoStatus', todo: updated });
        if (res.ok) {
          saveState((prev) => ({
            ...prev,
            todos: (prev.todos || []).map((x) => (x.id === id ? { ...x, syncState: 'synced' } : x))
          }), 'todo-person-close-sync');
        }
      });
    });
  }

  if (isAdmin && ui.tab === 'todos') {
    document.getElementById('btn-tk-ai-cfg')?.addEventListener('click', () => {
      const cfg = getAdminGeminiConfig();
      openModal({
        title: '🔑 設定管理者 Google Gemini API（僅存於本機）',
        maxWidth: '480px',
        bodyHtml: `
          <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:10px;">
            API Key 僅儲存於您本人瀏覽器本機 <code>localStorage</code>，不會上傳至公開網頁或讓其他同仁使用。
          </div>
          <div class="field" style="margin-bottom:10px;">
            <label for="ai-cfg-key">Google Gemini API Key</label>
            <input id="ai-cfg-key" type="password" class="input mono" placeholder="AIza..." value="${escapeHtml(cfg.apiKey)}" />
          </div>
          <div class="field">
            <label for="ai-cfg-model">快速模型選擇</label>
            <select id="ai-cfg-model" class="select">
              ${GEMINI_FAST_MODELS.map((m) => `<option value="${escapeHtml(m.id)}" ${cfg.model === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
            </select>
          </div>
        `,
        footerHtml: `
          <button type="button" class="btn" id="ai-cfg-cancel">取消</button>
          <button type="button" class="btn btn-primary" id="ai-cfg-save">💾 儲存設定</button>
        `,
        onMount: () => {
          document.getElementById('ai-cfg-cancel')?.addEventListener('click', closeModal);
          document.getElementById('ai-cfg-save')?.addEventListener('click', () => {
            saveAdminGeminiConfig({
              apiKey: document.getElementById('ai-cfg-key').value,
              model: document.getElementById('ai-cfg-model').value
            });
            closeModal();
            toast('✅ 已儲存管理者 Google Gemini API 設定', 'success');
            renderTracker(container, getState());
          });
        }
      });
    });

    document.getElementById('tk-ai-input')?.addEventListener('input', (e) => { ui.aiPrompt = e.target.value; });
    document.getElementById('btn-tk-ai-clear')?.addEventListener('click', () => { ui.aiResult = null; renderTracker(container, getState()); });

    document.getElementById('btn-tk-ai-run')?.addEventListener('click', async () => {
      const txt = (document.getElementById('tk-ai-input')?.value || '').trim();
      if (!txt) { toast('請先輸入指令或待辦需求', 'warning'); return; }
      ui.aiPrompt = txt;
      ui.aiBusy = true;
      renderTracker(container, getState());
      try {
        ui.aiResult = await executeTodoCommandWithGemini(txt, getState());
        toast('🧠 AI 已完成判讀，請確認預覽結果', 'success');
      } catch (err) {
        toast(err.message, 'error', 4200);
      } finally {
        ui.aiBusy = false;
        renderTracker(container, getState());
      }
    });

    document.getElementById('btn-tk-ai-apply')?.addEventListener('click', async () => {
      if (!ui.aiResult || !Array.isArray(ui.aiResult.operations)) return;
      const now = nowTimestamp();
      const who = getState().settings?.userName || 'Kevin(AI)';
      const toSync = [];
      saveState((prev) => {
        let nextTodos = [...(prev.todos || [])];
        ui.aiResult.operations.forEach((op, idx) => {
          if (op.op === 'add' && op.title) {
            const nt = {
              id: `TD-${Date.now()}-${idx}`,
              dept: op.dept || 'YKE工務',
              owner: op.owner || '待指派',
              systemGroup: op.systemGroup || '綜合',
              vendor: op.vendor || '',
              raiseDate: todayIso().replace(/-/g, '/'),
              dueDate: op.dueDate || '',
              title: op.title,
              overdueDays: 0,
              status: '進行中',
              latestUpdate: op.latestUpdate || '由管理者 AI 指令匯入',
              closedAt: '',
              updatedBy: who,
              syncState: 'pending'
            };
            nextTodos.unshift(nt);
            toSync.push(nt);
          } else if (op.op === 'reassign' && op.todoId && op.newOwner) {
            nextTodos = nextTodos.map((t) => {
              if (t.id !== op.todoId) return t;
              const ut = {
                ...t,
                owner: op.newOwner,
                latestUpdate: op.note ? `[AI改派給 ${op.newOwner}] ${op.note}` : `[AI改派給 ${op.newOwner}] ${t.latestUpdate || ''}`,
                updatedBy: who,
                syncState: 'pending'
              };
              toSync.push(ut);
              return ut;
            });
          } else if (op.op === 'close' && op.todoId) {
            nextTodos = nextTodos.map((t) => {
              if (t.id !== op.todoId) return t;
              const ut = {
                ...t,
                status: '已結案',
                closedAt: t.closedAt || now,
                latestUpdate: op.note || t.latestUpdate || '管理者 AI 對話結案',
                updatedBy: who,
                syncState: 'pending'
              };
              toSync.push(ut);
              return ut;
            });
          }
        });
        return { ...prev, todos: nextTodos };
      }, 'todo-ai-apply');

      ui.aiResult = null;
      ui.aiPrompt = '';
      renderTracker(container, getState());
      toast(`✅ 已套用 ${toSync.length} 筆 AI 指令並同步試算表`, 'success');
      for (const td of toSync) {
        await postToGas({ action: 'updateTodoStatus', todo: td });
      }
    });
  }

  if (ui.tab === 'meetings') {
    container.querySelectorAll('[data-mtg-pick]').forEach((b) => {
      b.addEventListener('click', () => { ui.selectedMeetingId = b.dataset.mtgPick; renderTracker(container, getState()); });
    });
    container.querySelectorAll('[data-mtg-view-doc]').forEach((b) => {
      b.addEventListener('click', () => {
        const m = (state.meetings || []).find((x) => x.id === b.dataset.mtgViewDoc);
        if (m?.docUrl) openReadOnlyDocViewer({ title: m.title, url: m.docUrl, category: '工程週報' });
      });
    });
    document.getElementById('mtg-select')?.addEventListener('change', (e) => { ui.selectedMeetingId = e.target.value; renderTracker(container, getState()); });
    document.getElementById('mtg-search')?.addEventListener('input', (e) => { ui.mtgSearch = e.target.value; renderTracker(container, getState()); });
    document.getElementById('btn-mtg-toggle-expand')?.addEventListener('click', () => { ui.expandAllMtgItems = !ui.expandAllMtgItems; renderTracker(container, getState()); });
    return;
  }

  if (ui.tab === 'todos') {
    container.querySelectorAll('[data-stat-mode]').forEach((b) => b.addEventListener('click', () => { ui.statsMode = b.dataset.statMode; renderTracker(container, getState()); }));
    document.getElementById('btn-stat-toggle')?.addEventListener('click', () => { ui.statsMode = ui.statsMode === 'hidden' ? 'owner' : 'hidden'; renderTracker(container, getState()); });
    container.querySelectorAll('[data-stat-pick]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const [mode, val] = tr.dataset.statPick.split(':');
        if (mode === 'system') ui.systemFilter = ui.systemFilter === val ? 'ALL' : val;
        else ui.ownerFilter = ui.ownerFilter === val ? 'ALL' : val;
        ui.statusFilter = 'ALL';
        ui.visibleLimit = 60;
        renderTracker(container, getState());
      });
    });

    container.querySelectorAll('[data-td-st]').forEach((b) => b.addEventListener('click', () => { ui.statusFilter = b.dataset.tdSt; ui.visibleLimit = 40; renderTracker(container, getState()); }));
    document.getElementById('td-dept')?.addEventListener('change', (e) => { ui.deptFilter = e.target.value; ui.visibleLimit = 40; renderTracker(container, getState()); });
    document.getElementById('td-owner')?.addEventListener('change', (e) => { ui.ownerFilter = e.target.value; ui.visibleLimit = 40; renderTracker(container, getState()); });
    document.getElementById('td-sys')?.addEventListener('change', (e) => { ui.systemFilter = e.target.value; ui.visibleLimit = 40; renderTracker(container, getState()); });
    document.getElementById('td-search')?.addEventListener('input', (e) => { ui.search = e.target.value; ui.visibleLimit = 40; renderTracker(container, getState()); });
    document.getElementById('btn-td-reset')?.addEventListener('click', () => {
      ui.deptFilter = 'ALL'; ui.ownerFilter = 'ALL'; ui.systemFilter = 'ALL'; ui.search = ''; ui.visibleLimit = 40;
      renderTracker(container, getState());
    });
    document.getElementById('btn-td-purge-closed')?.addEventListener('click', () => {
      let purgedCount = 0;
      saveState((prev) => {
        const keySet = new Set(Array.isArray(prev.purgedTodoKeys) ? prev.purgedTodoKeys : []);
        const remain = (prev.todos || []).filter((t) => {
          if (t.status === '已結案' && t.syncState !== 'pending') {
            keySet.add(todoDedupeKey(t));
            purgedCount += 1;
            return false;
          }
          return true;
        });
        return { ...prev, todos: remain, purgedTodoKeys: Array.from(keySet) };
      }, 'todo-purge-closed');
      if (purgedCount > 0) {
        toast(`🧹 已清理 ${purgedCount} 筆已結案待辦，版面已更新`, 'success');
      } else {
        toast('尚有待補傳的結案項目，待同步完成後即可清理', 'info');
      }
      renderTracker(container, getState());
    });
    document.getElementById('btn-td-add')?.addEventListener('click', () => {
      const deptOpts = Array.from(new Set([...depts, 'YKE工務', '業主/顧問', '協力廠商', '設計/BIM']));
      const sysOpts = Array.from(new Set([...sysList.map((s) => s.name), '電力系統', '空調排煙', '消防系統', '給排水', '弱電監控', '綜合']));
      const ownerDatalist = activeOwnerList.map((o) => `<option value="${escapeHtml(o.name)}"></option>`).join('');
      openModal({
        title: '＋ 新增個人／現場待辦事項',
        maxWidth: '560px',
        bodyHtml: `
          <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
            <div class="field">
              <label for="td-new-owner">主辦人 / 負責人員 *</label>
              <input id="td-new-owner" class="input" list="td-owner-suggestions" placeholder="輸入或選擇主辦人" value="${escapeHtml(state.settings?.userName || '')}" />
              <datalist id="td-owner-suggestions">${ownerDatalist}</datalist>
            </div>
            <div class="field">
              <label for="td-new-dept">單位類別</label>
              <select id="td-new-dept" class="select">
                ${deptOpts.map((d) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="td-new-sys">系統群組</label>
              <select id="td-new-sys" class="select">
                ${sysOpts.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="td-new-date">提出日期</label>
              <input id="td-new-date" type="date" class="input mono" value="${todayIso()}" />
            </div>
          </div>
          <div class="field" style="margin-bottom:10px;">
            <label for="td-new-vendor">關聯廠商 / 樓層區域（選填）</label>
            <input id="td-new-vendor" class="input" placeholder="例如：海達 / 15F 核心區" />
          </div>
          <div class="field" style="margin-bottom:10px;">
            <label for="td-new-title">待辦事項內容 / 追蹤議題 *</label>
            <textarea id="td-new-title" class="textarea" rows="3" placeholder="請輸入待辦事項內容..."></textarea>
          </div>
          <div class="field">
            <label for="td-new-note">目前進度 / 備註（選填）</label>
            <input id="td-new-note" class="input" placeholder="例如：待廠商明日進場確認" />
          </div>
        `,
        footerHtml: `
          <button type="button" class="btn" id="td-new-cancel">取消</button>
          <button type="button" class="btn btn-primary" id="td-new-save">💾 新增並同步</button>
        `,
        onMount: () => {
          document.getElementById('td-new-cancel')?.addEventListener('click', closeModal);
          document.getElementById('td-new-save')?.addEventListener('click', async () => {
            const owner = document.getElementById('td-new-owner').value.trim();
            const title = document.getElementById('td-new-title').value.trim();
            if (!owner || !title) {
              toast('請填寫「主辦人」與「待辦事項內容」', 'warning');
              return;
            }
            const dept = document.getElementById('td-new-dept').value || 'YKE工務';
            const systemGroup = document.getElementById('td-new-sys').value || '綜合';
            const raiseDate = (document.getElementById('td-new-date').value || todayIso()).replace(/-/g, '/');
            const vendor = document.getElementById('td-new-vendor').value.trim();
            const latestUpdate = document.getElementById('td-new-note').value.trim();
            const who = state.settings?.userName || owner;
            const newTodo = {
              id: `TD-${Date.now()}`,
              dept,
              owner,
              systemGroup,
              vendor,
              raiseDate,
              title,
              overdueDays: 0,
              status: '進行中',
              latestUpdate,
              closedAt: '',
              updatedBy: who,
              syncState: 'pending'
            };
            saveState((prev) => ({
              ...prev,
              todos: [newTodo, ...(prev.todos || [])]
            }), 'todo-add');
            ui.statusFilter = 'ACTIVE';
            closeModal();
            renderTracker(container, getState());
            toast('已新增待辦事項，正在同步試算表...', 'info', 2200);
            const res = await postToGas({ action: 'updateTodoStatus', todo: newTodo });
            if (res.ok) {
              saveState((prev) => ({
                ...prev,
                todos: (prev.todos || []).map((x) => (x.id === newTodo.id ? { ...x, syncState: 'synced' } : x))
              }), 'todo-add-sync');
              renderTracker(container, getState());
              toast('✅ 已新增並同步至 Google 試算表', 'success');
            } else {
              renderTracker(container, getState());
              toast('已新增於本機（若試算表未連線將自動補傳）', 'info');
            }
          });
        }
      });
    });
    document.getElementById('btn-td-more')?.addEventListener('click', () => { ui.visibleLimit += 60; renderTracker(container, getState()); });

    document.getElementById('btn-td-xlsx')?.addEventListener('click', () => {
      const rows = [
        ['ID', '部門', '主辦', '系統群組', '廠商', '提出日', '待辦議題', '逾期天數', '狀態', '最新現況', '結案時間', '更新者'],
        ...todos.map((t) => [t.id, t.dept, t.owner, t.systemGroup, t.vendor, t.raiseDate, t.title, t.overdueDays, t.status, t.latestUpdate, t.closedAt, t.updatedBy])
      ];
      exportWorkbook([{ name: '主辦待辦事項', rows }], `YKE_台北富邦Y2225701_主辦待辦總表_${todayIso()}.xlsx`);
    });

    container.querySelectorAll('[data-td-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) ui.selectedIds.add(chk.dataset.tdChk);
        else ui.selectedIds.delete(chk.dataset.tdChk);
        renderTracker(container, getState());
      });
    });

    document.getElementById('btn-td-select-all')?.addEventListener('click', () => {
      shownTodos.forEach((t) => {
        if (t.status !== '已結案') ui.selectedIds.add(t.id);
      });
      renderTracker(container, getState());
    });

    document.getElementById('btn-td-clear-sel')?.addEventListener('click', () => {
      ui.selectedIds.clear();
      renderTracker(container, getState());
    });

    document.getElementById('btn-td-batch-close')?.addEventListener('click', async () => {
      const ids = Array.from(ui.selectedIds);
      if (!ids.length) return;
      const curState = getState();
      const who = curState.settings?.userName || '現場人員';
      const now = nowTimestamp();
      const idSet = new Set(ids);
      const updatedList = [];

      saveState((prev) => ({
        ...prev,
        todos: (prev.todos || []).map((t) => {
          if (!idSet.has(t.id)) return t;
          const upd = {
            ...t,
            status: '已結案',
            closedAt: t.closedAt || now,
            updatedBy: who,
            syncState: 'pending'
          };
          updatedList.push(upd);
          return upd;
        })
      }), 'todo-batch-close');

      ui.selectedIds.clear();
      renderTracker(container, getState());
      toast(`已批次結案 ${updatedList.length} 筆待辦事項，正在同步試算表...`, 'info', 2600);

      const res = await postToGas(
        { action: 'batchSync', items: updatedList.map((u) => ({ action: 'updateTodoStatus', todo: u })) },
        { queueOnFailure: false }
      );
      if (res.ok && (res.flushedCount || 0) > 0) {
        saveState((prev) => ({
          ...prev,
          todos: (prev.todos || []).map((t) => (idSet.has(t.id) ? { ...t, syncState: 'synced' } : t))
        }), 'todo-batch-sync');
        renderTracker(container, getState());
        toast(`✅ 已批次結案並同步 ${res.flushedCount} 筆至 Google 試算表！`, 'success', 3800);
      } else {
        // Queue each for offline retry if batchSync unsupported
        for (const u of updatedList) {
          await postToGas({ action: 'updateTodoStatus', todo: u });
        }
        renderTracker(container, getState());
        toast(`已於本機批次結案 ${updatedList.length} 筆（若試算表未連線將自動補傳）`, 'info', 3600);
      }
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
              const updated = { ...todo, status, latestUpdate: note, closedAt, updatedBy: who, syncState: 'pending' };

              saveState((prev) => ({
                ...prev,
                todos: prev.todos.map((x) => x.id === todo.id ? updated : x)
              }), 'todo-update');
              closeModal();
              renderTracker(container, getState());

              const res = await postToGas({ action: 'updateTodoStatus', todo: updated });
              if (res.ok && !res.queued) {
                saveState((prev) => ({
                  ...prev,
                  todos: prev.todos.map((x) => x.id === todo.id ? { ...x, syncState: 'synced' } : x)
                }), 'todo-sync');
                renderTracker(container, getState());
                toast(`已同步試算表：${todo.owner}（${status}）`, 'success');
              } else if (res.pendingUpgrade) {
                renderTracker(container, getState());
                toast('已暫存於本機待補傳（試算表 Apps Script 尚未更新新版 Code.gs，點上方「🛠️ 開通即時同步」後可一次寫入）', 'warn', 5200);
              } else {
                renderTracker(container, getState());
                toast(res.queued ? '目前離線，已暫存於本機待補傳' : `已於本機儲存（${res.error || '待連線同步'}）`, 'warn', 4000);
              }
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
