import { getSystemMeta } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import { escapeHtml, todayIso, exportWorkbook, openModal, closeModal, toast, openReadOnlyDocViewer } from '../utils.js';

const ui = {
  statusCat: 'ALL', // ALL | 退件重送 | 審查中 | 待提送 | 已完成 | OVERDUE
  ownerFilter: 'ALL',
  search: ''
};

export function renderSubmittals(container, state) {
  const subs = state.submittals || [];
  const owners = Array.from(new Set(subs.map((s) => s.owner).filter(Boolean)));
  const rejectedCnt = subs.filter((s) => s.statusCategory === '退件重送').length;
  const reviewingCnt = subs.filter((s) => s.statusCategory === '審查中').length;
  const pendingCnt = subs.filter((s) => s.statusCategory === '待提送').length;
  const doneCnt = subs.filter((s) => s.statusCategory === '已完成').length;
  const overdueCnt = subs.filter((s) => Number(s.overdueDays || 0) > 0 && s.statusCategory !== '已完成').length;

  const filtered = subs.filter((s) => {
    if (ui.statusCat === 'OVERDUE' && !(Number(s.overdueDays || 0) > 0 && s.statusCategory !== '已完成')) return false;
    if (!['ALL', 'OVERDUE'].includes(ui.statusCat) && s.statusCategory !== ui.statusCat) return false;
    if (ui.ownerFilter !== 'ALL' && s.owner !== ui.ownerFilter) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${s.srNo} ${s.title} ${s.owner} ${s.system} ${s.statusDetail} ${s.process} ${s.latestUpdate}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <section class="kpi-grid">
      <div class="kpi-card" style="border-top:3px solid var(--status-red);">
        <span class="kpi-label">🔴 退件／需修正重送</span>
        <span class="kpi-value" style="color:var(--status-red);">${rejectedCnt}</span>
        <span class="kpi-foot">逾期總數 ${overdueCnt} 案</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-amber);">
        <span class="kpi-label">🟡 待提送／補件中</span>
        <span class="kpi-value" style="color:var(--status-amber);">${pendingCnt}</span>
        <span class="kpi-foot">含消音器／植筋膠／照明燈圖</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #0284c7;">
        <span class="kpi-label">🔵 業主／PCM 審查中</span>
        <span class="kpi-value" style="color:#0284c7;">${reviewingCnt}</span>
        <span class="kpi-foot">RSHP / YTS / HOY / TECHKEY</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-green);">
        <span class="kpi-label">🟢 核定完成／結案</span>
        <span class="kpi-value" style="color:var(--status-green);">${doneCnt}</span>
        <span class="kpi-foot">Procore 送審追蹤總計 ${subs.length} 筆</span>
      </div>
    </section>

    <div class="filter-toolbar">
      <div class="filter-row" style="justify-content:space-between;">
        <div class="chips-row scroll-strip">
          <button type="button" class="chip-btn ${ui.statusCat === 'ALL' ? 'active' : ''}" data-sub-cat="ALL">全部 (${subs.length})</button>
          <button type="button" class="chip-btn ${ui.statusCat === '退件重送' ? 'active' : ''}" data-sub-cat="退件重送">🔴 退件重送 (${rejectedCnt})</button>
          <button type="button" class="chip-btn ${ui.statusCat === '待提送' ? 'active' : ''}" data-sub-cat="待提送">🟡 待提送 (${pendingCnt})</button>
          <button type="button" class="chip-btn ${ui.statusCat === '審查中' ? 'active' : ''}" data-sub-cat="審查中">🔵 審查中 (${reviewingCnt})</button>
          <button type="button" class="chip-btn ${ui.statusCat === 'OVERDUE' ? 'active' : ''}" data-sub-cat="OVERDUE">⏰ 逾期 (${overdueCnt})</button>
          <button type="button" class="chip-btn ${ui.statusCat === '已完成' ? 'active' : ''}" data-sub-cat="已完成">✓ 已完成 (${doneCnt})</button>
        </div>
        <div class="chips-row no-print">
          <a href="#/docs" class="btn btn-sm">📁 全部已送審檔案庫 (唯讀)</a>
          <button type="button" class="btn btn-sm btn-success" id="btn-sub-xlsx">📊 匯出送審 Excel</button>
        </div>
      </div>
      <div class="filter-row">
        <select id="sub-owner" class="select" style="max-width:200px;">
          <option value="ALL">全部送審主辦 (${owners.length})</option>
          ${owners.map((o) => `<option value="${escapeHtml(o)}" ${ui.ownerFilter === o ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
        </select>
        <input id="sub-search" class="input" style="min-width:240px;flex:1;" placeholder="搜尋 SR 編號、設備名稱、審查意見（RSHP/YTS）..." value="${escapeHtml(ui.search)}" />
      </div>
    </div>

    <div style="display:flex;flex-direction:column;gap:12px;">
      ${filtered.map((s) => {
        const badgeCls = s.statusCategory === '已完成' ? 'pill-green' : (s.statusCategory === '退件重送' ? 'pill-red' : (s.statusCategory === '待提送' ? 'pill-amber' : 'pill-blue'));
        const borderColor = s.statusCategory === '已完成' ? '#16a34a' : (s.statusCategory === '退件重送' ? '#dc2626' : '#d97706');
        return `
          <div class="card" style="border-left:4px solid ${borderColor};">
            <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                <div>
                  <div class="chips-row" style="margin-bottom:5px;">
                    <span class="pill pill-dark mono">${escapeHtml(s.srNo)}</span>
                    <span class="sys-tag ${getSystemMeta(s.system).tagClass}">${escapeHtml(s.system)}</span>
                    <span class="pill pill-gray">主辦：${escapeHtml(s.owner)}</span>
                    <span class="mono" style="font-size:0.75rem;color:var(--text-muted);">列管日：${escapeHtml(s.submitDate)}</span>
                  </div>
                  <div style="font-weight:800;font-size:0.96rem;color:var(--brand-navy);">${escapeHtml(s.title)}</div>
                </div>
                <div class="chips-row">
                  <span class="pill ${badgeCls}">${escapeHtml(s.statusDetail || s.statusCategory)}</span>
                  ${s.overdueDays > 0 && s.statusCategory !== '已完成' ? `<span class="pill pill-red">逾期 ${s.overdueDays} 天</span>` : ''}
                  ${s.docUrl ? `<button type="button" class="btn btn-sm" data-sub-view-doc="${escapeHtml(s.id)}">👁️ 唯讀查閱</button>` : ''}
                  <button type="button" class="btn btn-sm btn-primary no-print" data-sub-edit="${escapeHtml(s.id)}">✎ 更新狀態</button>
                </div>
              </div>
              ${s.process ? `<div style="font-size:0.82rem;color:var(--text-secondary);background:var(--bg-muted);padding:8px 10px;border-radius:8px;"><strong>審查歷程：</strong>${escapeHtml(s.process)}</div>` : ''}
              <div style="font-size:0.83rem;background:#f8fafc;border-left:3px solid var(--brand-ark);padding:7px 10px;border-radius:6px;">
                <strong>➔ 最新狀態：</strong>${escapeHtml(s.latestUpdate || s.statusDetail)}
              </div>
            </div>
          </div>
        `;
      }).join('') || `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無符合條件之送審項目</div></div>`}
    </div>
  `;

  container.querySelectorAll('[data-sub-view-doc]').forEach((b) => b.addEventListener('click', () => {
    const sub = subs.find((x) => x.id === b.dataset.subViewDoc);
    if (sub && sub.docUrl) {
      openReadOnlyDocViewer({
        title: `${sub.srNo} ${sub.title}`,
        url: sub.docUrl,
        category: '送審文件'
      });
    }
  }));
  container.querySelectorAll('[data-sub-cat]').forEach((b) => b.addEventListener('click', () => { ui.statusCat = b.dataset.subCat; renderSubmittals(container, state); }));
  document.getElementById('sub-owner')?.addEventListener('change', (e) => { ui.ownerFilter = e.target.value; renderSubmittals(container, state); });
  document.getElementById('sub-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderSubmittals(container, state); });
  document.getElementById('btn-sub-xlsx')?.addEventListener('click', () => {
    const rows = [
      ['SR/RFI編號', '系統', '主辦', '列管日', '送審標的', '狀態分類', '狀態明細', '逾期天數', '審查歷程', '最新狀態'],
      ...subs.map((s) => [s.srNo, s.system, s.owner, s.submitDate, s.title, s.statusCategory, s.statusDetail, s.overdueDays, s.process, s.latestUpdate])
    ];
    exportWorkbook([{ name: 'Procore送審追蹤', rows }], `YKE_台北富邦Y2225701_送審追蹤歷程_${todayIso()}.xlsx`);
  });

  container.querySelectorAll('[data-sub-edit]').forEach((b) => {
    b.addEventListener('click', () => {
      const sub = getState().submittals.find((x) => x.id === b.dataset.subEdit);
      if (!sub) return;
      openModal({
        title: `📑 更新送審歷程 — ${sub.srNo}`,
        maxWidth: '540px',
        bodyHtml: `
          <div style="font-weight:700;margin-bottom:10px;">${escapeHtml(sub.title)}</div>
          <div class="form-grid" style="grid-template-columns:1fr 1fr;margin-bottom:10px;">
            <div class="field">
              <label for="sub-m-cat">狀態分類</label>
              <select id="sub-m-cat" class="select">
                ${['審查中', '退件重送', '待提送', '已完成'].map((c) => `<option ${sub.statusCategory === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label for="sub-m-det">詳細審查結果</label><input id="sub-m-det" class="input" value="${escapeHtml(sub.statusDetail)}" /></div>
          </div>
          <div class="field"><label for="sub-m-lat">最新狀態說明</label><textarea id="sub-m-lat" class="textarea" rows="3">${escapeHtml(sub.latestUpdate)}</textarea></div>
        `,
        footerHtml: `<button type="button" class="btn" id="sub-m-cancel">取消</button><button type="button" class="btn btn-primary" id="sub-m-save">💾 儲存更新</button>`,
        onMount: () => {
          document.getElementById('sub-m-cancel')?.addEventListener('click', closeModal);
          document.getElementById('sub-m-save')?.addEventListener('click', async () => {
            const updated = {
              ...sub,
              statusCategory: document.getElementById('sub-m-cat').value,
              statusDetail: document.getElementById('sub-m-det').value.trim(),
              latestUpdate: document.getElementById('sub-m-lat').value.trim(),
              updatedBy: state.settings.userName || '現場更新'
            };
            saveState((prev) => ({
              ...prev,
              submittals: prev.submittals.map((x) => x.id === sub.id ? updated : x)
            }), 'sub-update');
            closeModal();
            renderSubmittals(container, getState());
            await postToGas({ action: 'saveRecord', sheetName: '送審追蹤紀錄', record: updated });
            toast(`已更新送審狀態：${updated.srNo}`, 'success');
          });
        }
      });
    });
  });
}
