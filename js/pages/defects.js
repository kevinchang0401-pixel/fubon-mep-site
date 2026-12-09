import { getSystemMeta, BOARD_FLOORS } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, todayIso, nowTimestamp, compressImageFile, openModal, closeModal, exportWorkbook
} from '../utils.js';
import { openEmailDispatchModal } from './reports.js';

const ui = {
  filterStatus: 'OPEN', // OPEN | OVERDUE | CLOSED | ALL
  filterSystem: 'ALL',
  search: ''
};

function isOverdue(d) {
  if (!d || d.status === '已改善' || !d.dueDate) return false;
  return String(d.dueDate).replace(/\//g, '-') < todayIso();
}

function buildDefectNoticeHtml(list) {
  const rows = list.map((d) => `
    <tr>
      <td>${escapeHtml(d.ncrNo)}</td>
      <td>${escapeHtml(d.system)}</td>
      <td>${escapeHtml(d.floor)} ${escapeHtml(d.location)}</td>
      <td>${escapeHtml(d.vendor)}</td>
      <td>${escapeHtml(d.description)}</td>
      <td>${escapeHtml(d.dueDate)}</td>
      <td><strong>${escapeHtml(d.status)}</strong></td>
    </tr>
  `).join('');
  return `
    <h2>台北富邦產險總部 (Y2225701) — 機電缺失改善通知暨追蹤彙整表</h2>
    <p>製表時間：${nowTimestamp()} ｜ 共計 ${list.length} 件</p>
    <table>
      <thead><tr><th>NCR 編號</th><th>系統別</th><th>樓層／位置</th><th>協力廠商</th><th>缺失事項</th><th>改善期限</th><th>狀態</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7">無符合條件缺失</td></tr>'}</tbody>
    </table>
  `;
}

export function renderDefects(container, state) {
  const openList = state.defects.filter((d) => d.status !== '已改善');
  const overdueList = openList.filter(isOverdue);
  const closedList = state.defects.filter((d) => d.status === '已改善');

  const filtered = state.defects.filter((d) => {
    if (ui.filterStatus === 'OPEN' && d.status === '已改善') return false;
    if (ui.filterStatus === 'OVERDUE' && !isOverdue(d)) return false;
    if (ui.filterStatus === 'CLOSED' && d.status !== '已改善') return false;
    if (ui.filterSystem !== 'ALL' && d.system !== ui.filterSystem) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${d.ncrNo} ${d.floor} ${d.location} ${d.vendor} ${d.description}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  function openNcrModal(existing = null) {
    const item = existing ? JSON.parse(JSON.stringify(existing)) : {
      id: `NCR-${Date.now()}`,
      ncrNo: `喻富缺字第 ${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-01`,
      source: '現場缺失立案',
      system: '消防水系統',
      floor: '16F',
      location: '',
      vendor: '',
      description: '',
      dueDate: todayIso(),
      status: '未改善',
      fixNote: '',
      closedDate: '',
      beforePhoto: '',
      afterPhoto: ''
    };

    openModal({
      title: existing ? `編輯 NCR 缺失 — ${item.ncrNo}` : '⚠️ 新增機電缺失改善追蹤 (NCR)',
      bodyHtml: `
        <div class="form-grid" style="grid-template-columns:1fr 1fr;">
          <div class="field"><label for="ncr-no">缺失／NCR 編號</label><input id="ncr-no" class="input mono" value="${escapeHtml(item.ncrNo)}" /></div>
          <div class="field">
            <label for="ncr-sys">系統別</label>
            <select id="ncr-sys" class="select">
              ${['電力系統', '空調排煙', '消防水系統', '消防電/弱電', '給排水/虹吸', '品管/防火填塞'].map((s) => `<option ${item.system === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="ncr-floor">樓層</label>
            <select id="ncr-floor" class="select">
              ${['B5F', 'B4F', 'B3F', 'B2F', 'B1F', 'RF', ...BOARD_FLOORS].map((f) => `<option ${item.floor === f ? 'selected' : ''}>${f}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label for="ncr-loc">位置說明</label><input id="ncr-loc" class="input" value="${escapeHtml(item.location)}" placeholder="例：AB區走廊 / 電氣室" /></div>
          <div class="field"><label for="ncr-vendor">責任協力廠商</label><input id="ncr-vendor" class="input" value="${escapeHtml(item.vendor)}" placeholder="例：森築 / 樺憶 / 海達" /></div>
          <div class="field"><label for="ncr-due">限期改善日</label><input id="ncr-due" type="date" class="input mono" value="${escapeHtml(item.dueDate)}" /></div>
          <div class="field">
            <label for="ncr-status">改善狀態</label>
            <select id="ncr-status" class="select">
              ${['未改善', '改善中', '待複驗', '已改善'].map((s) => `<option ${item.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label for="ncr-closed">銷案完成日</label><input id="ncr-closed" type="date" class="input mono" value="${escapeHtml(item.closedDate)}" /></div>
        </div>
        <div class="field" style="margin-top:10px;"><label for="ncr-desc">缺失內容與違反規範說明</label><textarea id="ncr-desc" class="textarea" rows="3">${escapeHtml(item.description)}</textarea></div>
        <div class="field" style="margin-top:10px;"><label for="ncr-fix">改善對策與複驗說明</label><textarea id="ncr-fix" class="textarea" rows="2">${escapeHtml(item.fixNote)}</textarea></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px;">
          <div>
            <label class="btn btn-sm" style="cursor:pointer;width:100%;">
              📷 上傳改善前照片
              <input type="file" id="ncr-before-file" accept="image/*" class="hidden" />
            </label>
            <div id="ncr-before-prev" style="margin-top:6px;">${item.beforePhoto ? `<img src="${escapeHtml(item.beforePhoto)}" style="max-height:110px;border-radius:6px;" />` : ''}</div>
          </div>
          <div>
            <label class="btn btn-sm" style="cursor:pointer;width:100%;">
              📷 上傳改善後照片
              <input type="file" id="ncr-after-file" accept="image/*" class="hidden" />
            </label>
            <div id="ncr-after-prev" style="margin-top:6px;">${item.afterPhoto ? `<img src="${escapeHtml(item.afterPhoto)}" style="max-height:110px;border-radius:6px;" />` : ''}</div>
          </div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn" id="ncr-cancel">取消</button><button type="button" class="btn btn-primary" id="ncr-save">💾 儲存缺失紀錄</button>`,
      onMount: () => {
        document.getElementById('ncr-cancel')?.addEventListener('click', closeModal);
        document.getElementById('ncr-before-file')?.addEventListener('change', async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          item.beforePhoto = await compressImageFile(f, 1000, 0.72);
          document.getElementById('ncr-before-prev').innerHTML = `<img src="${escapeHtml(item.beforePhoto)}" style="max-height:110px;border-radius:6px;" />`;
        });
        document.getElementById('ncr-after-file')?.addEventListener('change', async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          item.afterPhoto = await compressImageFile(f, 1000, 0.72);
          document.getElementById('ncr-after-prev').innerHTML = `<img src="${escapeHtml(item.afterPhoto)}" style="max-height:110px;border-radius:6px;" />`;
        });
        document.getElementById('ncr-save')?.addEventListener('click', async () => {
          item.ncrNo = document.getElementById('ncr-no').value.trim();
          item.system = document.getElementById('ncr-sys').value;
          item.floor = document.getElementById('ncr-floor').value;
          item.location = document.getElementById('ncr-loc').value.trim();
          item.vendor = document.getElementById('ncr-vendor').value.trim();
          item.dueDate = document.getElementById('ncr-due').value;
          item.status = document.getElementById('ncr-status').value;
          item.closedDate = document.getElementById('ncr-closed').value;
          item.description = document.getElementById('ncr-desc').value.trim();
          item.fixNote = document.getElementById('ncr-fix').value.trim();
          item.updatedAt = nowTimestamp();

          saveState((prev) => {
            const idx = prev.defects.findIndex((d) => d.id === item.id);
            const next = [...prev.defects];
            if (idx >= 0) next[idx] = item;
            else next.unshift(item);
            return { ...prev, defects: next };
          }, 'ncr-save');
          closeModal();
          renderDefects(container, getState());
          await postToGas({ action: 'saveRecord', sheetName: '缺失改善', record: item });
          toast(`已儲存缺失追蹤 ${item.ncrNo}`, 'success');
        });
      }
    });
  }

  container.innerHTML = `
    <div class="filter-toolbar">
      <div class="filter-row" style="justify-content:space-between;">
        <div class="chips-row">
          <button type="button" class="chip-btn ${ui.filterStatus === 'OPEN' ? 'active' : ''}" data-ncr-st="OPEN">未改善／辦理中 (${openList.length})</button>
          <button type="button" class="chip-btn ${ui.filterStatus === 'OVERDUE' ? 'active' : ''}" data-ncr-st="OVERDUE">⏰ 已逾期 (${overdueList.length})</button>
          <button type="button" class="chip-btn ${ui.filterStatus === 'CLOSED' ? 'active' : ''}" data-ncr-st="CLOSED">✓ 已改善銷案 (${closedList.length})</button>
          <button type="button" class="chip-btn ${ui.filterStatus === 'ALL' ? 'active' : ''}" data-ncr-st="ALL">全部 (${state.defects.length})</button>
        </div>
        <div class="chips-row no-print">
          <button type="button" class="btn btn-sm btn-primary" id="btn-ncr-add">＋ 新增 NCR 缺失</button>
          <button type="button" class="btn btn-sm btn-success" id="btn-ncr-xlsx">📊 匯出 Excel</button>
          <button type="button" class="btn btn-sm" id="btn-ncr-print">🖨 列印通知單</button>
          <button type="button" class="btn btn-sm btn-navy" id="btn-ncr-email">📧 寄出缺失清單</button>
        </div>
      </div>
      <div class="filter-row">
        <select id="ncr-flt-sys" class="select">
          <option value="ALL">全部系統別</option>
          ${['電力系統', '空調排煙', '消防水系統', '消防電/弱電', '給排水/虹吸', '品管/防火填塞'].map((s) => `<option ${ui.filterSystem === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <input id="ncr-search" class="input" style="min-width:220px;flex:1;max-width:380px;" placeholder="搜尋 NCR 編號、樓層、廠商、關鍵字..." value="${escapeHtml(ui.search)}" />
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">⚠️ 機電缺失改善追蹤一覽表 (${filtered.length} 件)</h3>
      </div>
      <div class="desktop-only">
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead>
              <tr><th>NCR 編號 / 來源</th><th>系統 / 樓層位置</th><th>缺失說明</th><th>廠商 / 期限</th><th>狀態</th><th class="no-print">操作</th></tr>
            </thead>
            <tbody>
              ${filtered.length ? filtered.map((d) => {
                const over = isOverdue(d);
                const meta = getSystemMeta(d.system);
                const pillCls = d.status === '已改善' ? 'pill-green' : over ? 'pill-red' : 'pill-amber';
                return `
                  <tr>
                    <td>
                      <div class="mono" style="font-weight:700;">${escapeHtml(d.ncrNo)}</div>
                      <div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(d.source)}</div>
                    </td>
                    <td>
                      <span class="sys-tag ${meta.tagClass}">${escapeHtml(d.system)}</span>
                      <div style="font-weight:700;margin-top:4px;">${escapeHtml(d.floor)} ${escapeHtml(d.location)}</div>
                    </td>
                    <td style="max-width:360px;">
                      <div style="font-size:0.86rem;">${escapeHtml(d.description)}</div>
                      ${d.fixNote ? `<div style="font-size:0.78rem;color:var(--text-secondary);margin-top:3px;">對策：${escapeHtml(d.fixNote)}</div>` : ''}
                    </td>
                    <td>
                      <div><strong>${escapeHtml(d.vendor || '-')}</strong></div>
                      <div class="mono" style="font-size:0.76rem;color:${over ? 'var(--status-red)' : 'var(--text-muted)'};">
                        限期：${escapeHtml(d.dueDate || '-')} ${over ? '(逾期)' : ''}
                      </div>
                    </td>
                    <td><span class="pill ${pillCls}">${escapeHtml(d.status)}</span></td>
                    <td class="no-print">
                      <button type="button" class="btn btn-sm" data-edit-ncr="${escapeHtml(d.id)}">編輯／銷案</button>
                    </td>
                  </tr>
                `;
              }).join('') : `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-muted);">目前無符合篩選條件的缺失</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
        <div class="m-card-list">
          ${filtered.length ? filtered.map((d) => {
            const over = isOverdue(d);
            const meta = getSystemMeta(d.system);
            const pillCls = d.status === '已改善' ? 'pill-green' : over ? 'pill-red' : 'pill-amber';
            const accentCls = d.status === '已改善' ? 'm-accent-green' : over ? 'm-accent-red' : 'm-accent-amber';
            return `
              <article class="m-card ${accentCls}">
                <div class="m-card-head">
                  <div class="chips-row">
                    <span class="sys-tag ${meta.tagClass}">${escapeHtml(d.system)}</span>
                    <strong class="mono" style="font-size:0.82rem;">${escapeHtml(d.floor)} ${escapeHtml(d.location)}</strong>
                  </div>
                  <span class="pill ${pillCls}">${escapeHtml(d.status)}</span>
                </div>
                <div class="m-card-title">${escapeHtml(d.ncrNo)}</div>
                <div class="m-card-meta" style="margin-top:4px;">${escapeHtml(d.description)}</div>
                <div class="m-card-rule">
                  <div><strong>廠商：</strong>${escapeHtml(d.vendor || '-')} ｜ <span class="mono" style="color:${over ? 'var(--status-red)' : 'inherit'};">限期 ${escapeHtml(d.dueDate || '-')} ${over ? '(逾期)' : ''}</span></div>
                  ${d.fixNote ? `<div style="margin-top:3px;"><strong>對策：</strong>${escapeHtml(d.fixNote)}</div>` : ''}
                </div>
                <div class="m-card-actions no-print">
                  <button type="button" class="btn btn-sm btn-primary" data-edit-ncr="${escapeHtml(d.id)}">✎ 編輯／上傳改善照片銷案</button>
                </div>
              </article>
            `;
          }).join('') : `<div class="m-card" style="text-align:center;color:var(--text-muted);padding:20px;">目前無符合篩選條件的缺失</div>`}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-ncr-st]').forEach((b) => {
    b.addEventListener('click', () => { ui.filterStatus = b.dataset.ncrSt; renderDefects(container, state); });
  });
  document.getElementById('ncr-flt-sys')?.addEventListener('change', (e) => { ui.filterSystem = e.target.value; renderDefects(container, state); });
  document.getElementById('ncr-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderDefects(container, state); });

  document.getElementById('btn-ncr-add')?.addEventListener('click', () => openNcrModal(null));
  container.querySelectorAll('[data-edit-ncr]').forEach((b) => {
    b.addEventListener('click', () => {
      const found = state.defects.find((d) => d.id === b.dataset.editNcr);
      if (found) openNcrModal(found);
    });
  });

  document.getElementById('btn-ncr-print')?.addEventListener('click', () => window.print());
  document.getElementById('btn-ncr-xlsx')?.addEventListener('click', () => {
    const rows = [
      ['NCR編號', '來源', '系統', '樓層', '位置', '廠商', '缺失說明', '限期改善日', '狀態', '對策備註', '銷案日期'],
      ...filtered.map((d) => [d.ncrNo, d.source, d.system, d.floor, d.location, d.vendor, d.description, d.dueDate, d.status, d.fixNote, d.closedDate])
    ];
    exportWorkbook([{ name: '缺失改善NCR', rows }], `台北富邦Y2225701_缺失改善追蹤表_${todayIso()}.xlsx`);
  });

  document.getElementById('btn-ncr-email')?.addEventListener('click', () => {
    openEmailDispatchModal({
      reportType: '缺失改善通知單 (NCR)',
      subject: `【Y2225701 缺失追蹤】機電 NCR 改善彙整通知 (${todayIso()})`,
      htmlBody: buildDefectNoticeHtml(filtered)
    });
  });
}
