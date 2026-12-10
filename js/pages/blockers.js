import { getSystemMeta } from '../config.js';
import { escapeHtml, todayIso, exportWorkbook } from '../utils.js';

const ui = {
  tab: 'urgent_3w', // urgent_3w | floor_14d | vendor_issue | material_overdue | ALL
  sevFilter: 'ALL',
  search: ''
};

export function renderBlockers(container, state) {
  const all = state.blockers || [];
  const cntUrgent = all.filter((b) => b.groupType === 'urgent_3w').length;
  const cntFloor = all.filter((b) => b.groupType === 'floor_14d').length;
  const cntVendor = all.filter((b) => b.groupType === 'vendor_issue').length;
  const cntMat = all.filter((b) => b.groupType === 'material_overdue').length;
  const highCnt = all.filter((b) => b.severity === '高').length;

  const filtered = all.filter((b) => {
    if (ui.tab !== 'ALL' && b.groupType !== ui.tab) return false;
    if (ui.sevFilter !== 'ALL' && b.severity !== ui.sevFilter) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${b.title} ${b.floor} ${b.system} ${b.owner} ${b.vendor} ${b.status} ${b.detail}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const tabs = [
    { id: 'urgent_3w', label: `🔥 近三週緊急時程 (${cntUrgent})` },
    { id: 'floor_14d', label: `🏢 各樓層 14 天障礙 (${cntFloor})` },
    { id: 'vendor_issue', label: `🏭 各廠商問題歷程 (${cntVendor})` },
    { id: 'material_overdue', label: `📦 逾時叫料追蹤 (${cntMat})` },
    { id: 'ALL', label: `全部阻礙 (${all.length})` }
  ];

  container.innerHTML = `
    <section class="kpi-grid">
      <div class="kpi-card" style="border-top:3px solid var(--status-red);">
        <span class="kpi-label">🚨 高急迫阻礙／今日到期</span>
        <span class="kpi-value" style="color:var(--status-red);">${highCnt}</span>
        <span class="kpi-foot">須當日優先排除與協調</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-amber);">
        <span class="kpi-label">🏢 樓層 14 天障礙追蹤</span>
        <span class="kpi-value" style="color:var(--status-amber);">${cntFloor} 層</span>
        <span class="kpi-foot">BF ～ RF 雙週關鍵節點</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #0284c7;">
        <span class="kpi-label">🏭 協力廠商阻礙專案</span>
        <span class="kpi-value" style="color:#0284c7;">${cntVendor}</span>
        <span class="kpi-foot">旭恩/樺憶/台信/宏旺/森築/上豐</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--brand-navy);">
        <span class="kpi-label">📦 待叫料／逾時警告</span>
        <span class="kpi-value" style="color:var(--brand-navy);">${cntMat} 張</span>
        <span class="kpi-foot">P1–P3 / P7–P8 逾時列管中</span>
      </div>
    </section>

    <div class="filter-toolbar">
      <div class="filter-row" style="justify-content:space-between;">
        <div class="chips-row">
          <button type="button" class="chip-btn ${ui.sevFilter === 'ALL' ? 'active' : ''}" data-blk-sev="ALL">全部急迫度</button>
          <button type="button" class="chip-btn ${ui.sevFilter === '高' ? 'active' : ''}" data-blk-sev="高">🔴 高急迫 (${highCnt})</button>
          <button type="button" class="chip-btn ${ui.sevFilter === '中' ? 'active' : ''}" data-blk-sev="中">🟡 一般追蹤</button>
        </div>
        <div class="chips-row no-print">
          <a href="#/board" class="btn btn-sm">📊 前往現場看板紅燈篩選</a>
          <button type="button" class="btn btn-sm btn-success" id="btn-blk-xlsx">📊 匯出阻礙清冊 Excel</button>
        </div>
      </div>
      <div class="filter-row">
        <input id="blk-search" class="input" style="min-width:240px;flex:1;" placeholder="搜尋樓層（如 10F、15F、BF）、廠商、阻礙原因..." value="${escapeHtml(ui.search)}" />
      </div>
    </div>

    <div class="tabs-bar">
      ${tabs.map((t) => `
        <button type="button" class="tab-btn ${ui.tab === t.id ? 'active' : ''}" data-blk-tab="${t.id}">${escapeHtml(t.label)}</button>
      `).join('')}
    </div>

    <div style="display:flex;flex-direction:column;gap:12px;">
      ${filtered.length ? filtered.map((b) => {
        const isHigh = b.severity === '高';
        return `
          <div class="card" style="border-left:4px solid ${isHigh ? 'var(--status-red)' : 'var(--status-amber)'};">
            <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                <div>
                  <div class="chips-row" style="margin-bottom:4px;">
                    <span class="pill ${isHigh ? 'pill-red' : 'pill-amber'}">${isHigh ? '🔴 高急迫' : '🟡 追蹤中'}</span>
                    <span class="pill pill-dark mono">${escapeHtml(b.floor || '全區')}</span>
                    <span class="sys-tag ${getSystemMeta(b.system).tagClass}">${escapeHtml(b.system)}</span>
                    ${b.owner ? `<span class="pill pill-gray">主辦：${escapeHtml(b.owner)}</span>` : ''}
                    ${b.vendor ? `<span class="pill pill-blue">廠商：${escapeHtml(b.vendor)}</span>` : ''}
                  </div>
                  <div style="font-weight:800;font-size:0.96rem;color:var(--brand-navy);">${escapeHtml(b.title)}</div>
                </div>
                <div class="chips-row">
                  <span class="pill ${isHigh ? 'pill-red' : 'pill-gray'}">${escapeHtml(b.status)}</span>
                  <span class="mono" style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(b.dateWindow || '')}</span>
                </div>
              </div>
              <div style="font-size:0.84rem;line-height:1.6;background:var(--bg-muted);padding:10px 12px;border-radius:8px;color:var(--text-primary);">
                ${escapeHtml(b.detail)}
              </div>
            </div>
          </div>
        `;
      }).join('') : `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無符合篩選條件之阻礙或時程提醒</div></div>`}
    </div>
  `;

  container.querySelectorAll('[data-blk-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.blkTab; renderBlockers(container, state); }));
  container.querySelectorAll('[data-blk-sev]').forEach((b) => b.addEventListener('click', () => { ui.sevFilter = b.dataset.blkSev; renderBlockers(container, state); }));
  document.getElementById('blk-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderBlockers(container, state); });
  document.getElementById('btn-blk-xlsx')?.addEventListener('click', () => {
    const rows = [
      ['分類', '急迫度', '樓層', '系統', '主辦', '廠商', '標題', '狀態', '時程窗口', '詳細說明'],
      ...all.map((b) => [b.groupType, b.severity, b.floor, b.system, b.owner, b.vendor, b.title, b.status, b.dateWindow, b.detail])
    ];
    exportWorkbook([{ name: '阻礙與時程提醒', rows }], `YKE_台北富邦Y2225701_阻礙與時程提醒_${todayIso()}.xlsx`);
  });
}
