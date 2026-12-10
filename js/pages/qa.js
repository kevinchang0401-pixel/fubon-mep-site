import { getSystemMeta } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import { escapeHtml, todayIso, exportWorkbook, toast } from '../utils.js';

const ui = {
  tab: 'ncr', // ncr | defects | pending_wir | self_check
  vendorFilter: 'ALL',
  search: ''
};

export function renderQa(container, state) {
  const qaItems = state.qaItems || [];
  const defects = state.defects || [];
  const openNcrs = defects.filter((d) => d.status !== '已改善');
  const ncrQa = qaItems.filter((q) => q.category === 'ncr_control');
  const issuedQa = qaItems.filter((q) => q.category === 'issued_defects');
  const pendingWir = qaItems.filter((q) => q.category === 'pending_wir');
  const selfInsp = qaItems.filter((q) => q.category === 'self_inspected');

  const matchesSearch = (txt) => !ui.search || String(txt || '').toLowerCase().includes(ui.search.toLowerCase());
  const vendors = Array.from(new Set([...qaItems.map((q) => q.vendor), ...defects.map((d) => d.vendor)].filter(Boolean)));

  let bodyHtml = '';

  if (ui.tab === 'ncr') {
    const filteredNcr = defects.filter((d) =>
      (ui.vendorFilter === 'ALL' || d.vendor === ui.vendorFilter) &&
      matchesSearch(`${d.ncrNo} ${d.floor} ${d.system} ${d.vendor} ${d.description} ${d.fixNote}`)
    );
    bodyHtml = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">🚨 NCR 缺失與品管管制總表 (${filteredNcr.length} 案｜待結案 ${openNcrs.length})</h3>
          <div class="chips-row">
            <a href="#/defects" class="btn btn-sm btn-primary">前往 NCR 編輯與上傳改善照片 →</a>
          </div>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
          ${filteredNcr.map((d) => {
            const pillCls = d.status === '已改善' ? 'pill-green' : (d.status === '未改善' ? 'pill-red' : 'pill-amber');
            return `
              <div style="border:1px solid var(--border);border-left:4px solid ${d.status === '已改善' ? '#16a34a' : '#dc2626'};border-radius:10px;padding:12px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                  <div>
                    <div class="chips-row" style="margin-bottom:4px;">
                      <span class="pill pill-dark mono">${escapeHtml(d.ncrNo)}</span>
                      <span class="sys-tag ${getSystemMeta(d.system).tagClass}">${escapeHtml(d.system)}</span>
                      <span class="pill pill-gray">${escapeHtml(d.floor)} · ${escapeHtml(d.vendor || '-')}</span>
                    </div>
                    <div style="font-weight:800;font-size:0.94rem;">${escapeHtml(d.description)}</div>
                  </div>
                  <div class="chips-row">
                    <span class="pill ${pillCls}">${escapeHtml(d.status)}</span>
                    ${d.status !== '已改善' ? `<button type="button" class="btn btn-sm btn-success" data-qa-close-ncr="${escapeHtml(d.id)}">✓ 標記待複驗</button>` : ''}
                  </div>
                </div>
                <div style="font-size:0.82rem;background:var(--bg-muted);padding:8px 10px;border-radius:8px;margin-top:8px;">
                  <strong>追蹤進度／對策：</strong>${escapeHtml(d.fixNote || '待更新')}
                </div>
              </div>
            `;
          }).join('') || `<p style="text-align:center;color:var(--text-muted);">查無符合之 NCR 缺失紀錄</p>`}
        </div>
      </div>
    `;
  } else if (ui.tab === 'defects') {
    const filtered = issuedQa.filter((q) =>
      (ui.vendorFilter === 'ALL' || q.vendor === ui.vendorFilter) &&
      matchesSearch(`${q.title} ${q.vendor} ${q.floor} ${q.detail} ${(q.items || []).join(' ')}`)
    );
    bodyHtml = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${filtered.map((q) => `
          <div class="card" style="border-left:4px solid var(--status-amber);">
            <div class="card-header">
              <div>
                <div class="chips-row" style="margin-bottom:4px;">
                  <span class="pill pill-dark">廠商：${escapeHtml(q.vendor)}</span>
                  <span class="pill pill-blue">${escapeHtml(q.system)}</span>
                  ${q.overdueDays > 0 ? `<span class="pill pill-red">逾期 ${q.overdueDays} 天</span>` : ''}
                </div>
                <h3 class="card-title">${escapeHtml(q.title)}</h3>
              </div>
              <span class="pill pill-amber">${escapeHtml(q.status)}</span>
            </div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
              ${(q.items || []).length ? `
                <ul style="margin:0;padding-left:18px;font-size:0.86rem;background:#fffbeb;padding:10px 12px 10px 28px;border-radius:8px;border:1px solid #fde68a;">
                  ${q.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}
                </ul>
              ` : ''}
              <div style="font-size:0.83rem;color:var(--text-secondary);"><strong>最新狀態：</strong>${escapeHtml(q.latestUpdate || q.detail)}</div>
            </div>
          </div>
        `).join('') || `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無開立缺失項目</div></div>`}
      </div>
    `;
  } else if (ui.tab === 'pending_wir') {
    const filtered = pendingWir.filter((q) =>
      (ui.vendorFilter === 'ALL' || q.vendor === ui.vendorFilter) &&
      matchesSearch(`${q.title} ${q.vendor} ${q.floor} ${q.detail}`)
    );
    bodyHtml = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">📋 洋基已申請查驗・達欣待回覆彙整 (${filtered.length} 案，含 22 項待會驗)</h3>
          <a href="#/inspect" class="btn btn-sm btn-primary">前往 WIR 查驗與試壓 →</a>
        </div>
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead><tr><th>申請日</th><th>主辦／廠商</th><th>查驗申請項目</th><th>已等待天數</th><th>狀態／最新進度</th></tr></thead>
            <tbody>
              ${filtered.map((q) => `
                <tr>
                  <td class="mono">${escapeHtml(q.date)}</td>
                  <td><strong>${escapeHtml(q.owner)}</strong><div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(q.vendor)}</div></td>
                  <td><strong>${escapeHtml(q.title)}</strong></td>
                  <td><span class="pill ${q.overdueDays >= 30 ? 'pill-red' : 'pill-amber'} mono">${q.overdueDays} 天</span></td>
                  <td style="font-size:0.82rem;">${escapeHtml(q.latestUpdate || q.status)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">✅ Gmail 彙報「洋基已自檢」項目 (${selfInsp.length})</h3>
            <a href="#/self-check" class="btn btn-sm btn-primary">＋ 開立新自主檢查表 →</a>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
            ${selfInsp.map((q) => `
              <div style="padding:10px 12px;border:1px solid var(--border);border-left:4px solid var(--status-green);border-radius:8px;">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <strong>${escapeHtml(q.date)} · ${escapeHtml(q.title)}</strong>
                  <span class="pill pill-green">${escapeHtml(q.status)}</span>
                </div>
                <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:4px;">${escapeHtml(q.latestUpdate || q.detail)}</div>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">🗂 系統內已填寫自主檢查表 (${(state.selfChecks || []).length} 份)</h3></div>
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead><tr><th>日期</th><th>樓層／位置</th><th>系統</th><th>檢查表名稱</th><th>判定</th><th>檢查人</th></tr></thead>
              <tbody>
                ${(state.selfChecks || []).map((sc) => `
                  <tr>
                    <td class="mono">${escapeHtml(sc.date)}</td>
                    <td><strong>${escapeHtml(sc.floor)}</strong> ${escapeHtml(sc.location)}</td>
                    <td><span class="sys-tag ${getSystemMeta(sc.system).tagClass}">${escapeHtml(sc.system)}</span></td>
                    <td>${escapeHtml(sc.title)}</td>
                    <td><span class="pill ${sc.failCount > 0 ? 'pill-red' : 'pill-green'}">${escapeHtml(sc.status || '合格')}</span></td>
                    <td>${escapeHtml(sc.inspector || '-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <section class="kpi-grid">
      <div class="kpi-card" style="border-top:3px solid var(--status-red);">
        <span class="kpi-label">🚨 未結案 NCR 缺失</span>
        <span class="kpi-value" style="color:var(--status-red);">${openNcrs.length}</span>
        <span class="kpi-foot">品管專區 ${ncrQa.length} 案｜總建檔 ${defects.length} 件</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-amber);">
        <span class="kpi-label">⚠️ 已開立缺失清單</span>
        <span class="kpi-value" style="color:var(--status-amber);">${issuedQa.length}</span>
        <span class="kpi-foot">含給排水 91 項／W2647／點交缺失</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #0284c7;">
        <span class="kpi-label">📋 待達欣回覆會驗</span>
        <span class="kpi-value" style="color:#0284c7;">${pendingWir.length} 案</span>
        <span class="kpi-foot">涵蓋 22 項查驗申請總表</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-green);">
        <span class="kpi-label">✅ 自檢與查驗完成</span>
        <span class="kpi-value" style="color:var(--status-green);">${selfInsp.length + (state.selfChecks || []).length}</span>
        <span class="kpi-foot">WIR 紀錄 ${(state.inspections || []).length} 份</span>
      </div>
    </section>

    <div class="filter-toolbar">
      <div class="filter-row" style="justify-content:space-between;">
        <div class="chips-row">
          <select id="qa-vendor" class="select" style="max-width:200px;">
            <option value="ALL">全部責任廠商 (${vendors.length})</option>
            ${vendors.map((v) => `<option value="${escapeHtml(v)}" ${ui.vendorFilter === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}
          </select>
          <input id="qa-search" class="input" style="min-width:220px;" placeholder="搜尋 NCR、缺失樓層、廠商..." value="${escapeHtml(ui.search)}" />
        </div>
        <button type="button" class="btn btn-sm btn-success" id="btn-qa-xlsx">📊 匯出品管總表 Excel</button>
      </div>
    </div>

    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.tab === 'ncr' ? 'active' : ''}" data-qa-tab="ncr">🚨 NCR 管制 (${defects.length})</button>
      <button type="button" class="tab-btn ${ui.tab === 'defects' ? 'active' : ''}" data-qa-tab="defects">⚠️ 已開立缺失 (${issuedQa.length})</button>
      <button type="button" class="tab-btn ${ui.tab === 'pending_wir' ? 'active' : ''}" data-qa-tab="pending_wir">📋 待回覆查驗 (${pendingWir.length})</button>
      <button type="button" class="tab-btn ${ui.tab === 'self_check' ? 'active' : ''}" data-qa-tab="self_check">✅ 已自檢與檢查紀錄</button>
    </div>

    ${bodyHtml}
  `;

  container.querySelectorAll('[data-qa-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.qaTab; renderQa(container, state); }));
  document.getElementById('qa-vendor')?.addEventListener('change', (e) => { ui.vendorFilter = e.target.value; renderQa(container, state); });
  document.getElementById('qa-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderQa(container, state); });
  document.getElementById('btn-qa-xlsx')?.addEventListener('click', () => {
    exportWorkbook([
      { name: 'NCR管制', rows: [['編號', '系統', '樓層', '廠商', '缺失內容', '期限', '狀態', '對策'], ...defects.map((d) => [d.ncrNo, d.system, d.floor, d.vendor, d.description, d.dueDate, d.status, d.fixNote])] },
      { name: '品管四分類', rows: [['分類', '日期', '主辦', '廠商', '樓層', '標題', '逾期天數', '狀態', '最新更新'], ...qaItems.map((q) => [q.category, q.date, q.owner, q.vendor, q.floor, q.title, q.overdueDays, q.status, q.latestUpdate])] }
    ], `YKE_台北富邦Y2225701_品管管制總表_${todayIso()}.xlsx`);
  });
  container.querySelectorAll('[data-qa-close-ncr]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = b.dataset.qaCloseNcr;
      const target = getState().defects.find((d) => d.id === id);
      if (!target) return;
      const updated = { ...target, status: '待複驗' };
      saveState((prev) => ({
        ...prev,
        defects: prev.defects.map((d) => d.id === id ? updated : d)
      }), 'qa-ncr-update');
      renderQa(container, getState());
      await postToGas({ action: 'saveRecord', sheetName: '缺失改善', record: updated });
      toast(`已更新 ${updated.ncrNo} 為「待複驗」`, 'success');
    });
  });
}
