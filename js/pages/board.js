import {
  BOARD_COLUMNS, BOARD_FLOORS, BOARD_STATUS_OPTIONS, BASEMENT_STATUS_OPTIONS,
  getStatusLight, getLightBadgeClass
} from '../config.js';
import { saveState } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, openModal, closeModal, compressImageFile,
  exportWorkbook, nowTimestamp, todayShortMD
} from '../utils.js';
import { openEmailDispatchModal } from './reports.js';

const isCompactView = () => typeof window !== 'undefined' && window.innerWidth <= 1023;
const usesModalEditor = () => typeof window !== 'undefined' && window.innerWidth <= 1120;

const ui = {
  subTab: 'matrix', // matrix | basement | photos | history
  viewMode: isCompactView() ? 'cards' : 'matrix', // cards | matrix
  userToggledView: false,
  filterFloor: 'ALL',
  filterZone: 'ALL',
  filterLight: 'ALL',
  onlyWithPhoto: false,
  searchQuery: '',
  selectedKey: '27F|MEP機房|電氣室', // floor|zone|area
  selectedBasementKey: 'B1F|電盤',
  pendingPhotoBase64: ''
};

function getCellKey(r) {
  return `${r['樓層']}|${r['分區']}|${r['區域']}`;
}

function getFilteredBoardRows(state) {
  return state.boardRows.filter((r) => {
    if (ui.filterFloor !== 'ALL' && r['樓層'] !== ui.filterFloor) return false;
    if (ui.filterZone !== 'ALL' && r['分區'] !== ui.filterZone) return false;
    if (ui.filterLight !== 'ALL' && getStatusLight(r['目前現況']) !== ui.filterLight) return false;
    if (ui.onlyWithPhoto && !r['照片連結']) return false;
    if (ui.searchQuery) {
      const q = ui.searchQuery.toLowerCase();
      const hay = `${r['樓層']} ${r['分區']} ${r['區域']} ${r['目前現況']} ${r['備註']} ${r['更新者']}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderEditorCardHtml(row, state, isBasement = false) {
  if (!row) {
    return `<div class="card editor-card"><div class="card-body"><p style="color:var(--text-muted);margin:0;">請點選左側矩陣中的任一格樓層區域以檢視或更新現況。</p></div></div>`;
  }
  const light = getStatusLight(row['目前現況']);
  const statusOptions = isBasement ? BASEMENT_STATUS_OPTIONS : BOARD_STATUS_OPTIONS;
  const adminUnlocked = state.settings.isAdminUnlocked;
  const photoSrc = ui.pendingPhotoBase64 || row['照片連結'] || '';

  return `
    <div class="card editor-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${escapeHtml(row['樓層'])} ${escapeHtml(row['區域'])}</h3>
          <div style="font-size:0.75rem;color:var(--text-muted);">${isBasement ? '地下室／機房設備區' : escapeHtml(row['分區'])}</div>
        </div>
        <span class="pill ${getLightBadgeClass(light)}">${escapeHtml(row['目前現況'] || '未設定')}</span>
      </div>
      <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
        ${isBasement ? `
          <div class="field">
            <label>📅 土建移交時間 ${adminUnlocked ? '' : '🔒 (需管理者解鎖修改)'}</label>
            <input id="ed-handover" class="input mono" value="${escapeHtml(row['土建移交時間'] || '')}" ${adminUnlocked ? '' : 'readonly'} />
          </div>
        ` : `
          <div style="background:var(--bg-muted);border:1px solid var(--border);border-radius:8px;padding:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:0.78rem;font-weight:700;">
              <span>📅 核定時程（單→配→雙→油漆）</span>
              <span>${adminUnlocked ? '🔓 可編輯' : '🔒 鎖定中'}</span>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div class="field"><label>達欣單面板</label><input id="ed-s1" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['達欣單面板'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>洋基機電配管</label><input id="ed-s2" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['洋基機電配管'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>達欣雙面板</label><input id="ed-s3" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['達欣雙面板'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>達欣油漆</label><input id="ed-s4" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['達欣油漆'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
            </div>
          </div>
        `}

        <div class="form-grid" style="grid-template-columns:1fr 1fr;">
          <div class="field">
            <label for="ed-status">目前現況狀態</label>
            <select id="ed-status" class="select">
              ${[...new Set([row['目前現況'], ...statusOptions].filter(Boolean))].map((st) => `
                <option value="${escapeHtml(st)}" ${st === row['目前現況'] ? 'selected' : ''}>${escapeHtml(st)}</option>
              `).join('')}
            </select>
          </div>
          <div class="field">
            <label for="ed-updater">填寫人姓名</label>
            <input id="ed-updater" class="input" value="${escapeHtml(state.settings.userName || row['更新者'] || '')}" placeholder="例：張瑋哲" />
          </div>
        </div>

        <div class="field">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label for="ed-note">📝 備註事項（建議格式：MM/DD 誰：說明）</label>
            <button type="button" class="btn btn-sm btn-ghost" id="btn-insert-note-prefix" style="min-height:24px;padding:2px 6px;font-size:0.74rem;">＋帶入日期</button>
          </div>
          <textarea id="ed-note" class="textarea" rows="3" placeholder="輸入異常原因、界面卡點或預計施工進度...">${escapeHtml(row['備註'] || '')}</textarea>
        </div>

        <div class="field">
          <label>📷 現場照片（自動壓縮上傳至 Google Drive）</label>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <label class="btn btn-sm" style="cursor:pointer;">
              📷 拍照 / 選取照片
              <input type="file" id="ed-photo-input" accept="image/*" class="hidden" />
            </label>
            ${ui.pendingPhotoBase64 || (adminUnlocked && row['照片連結'])
              ? `<button type="button" class="btn btn-sm btn-ghost" id="btn-clear-ed-photo">${ui.pendingPhotoBase64 ? '取消重傳照片' : '移除照片(管理者)'}</button>`
              : ''}
          </div>
          ${photoSrc ? `
            <div style="margin-top:8px;border:1px solid var(--border);border-radius:8px;overflow:hidden;background:#0b151e;">
              <img src="${escapeHtml(photoSrc)}" referrerpolicy="no-referrer" alt="現場照片預覽" style="width:100%;max-height:200px;object-fit:contain;" />
            </div>
            ${photoSrc.startsWith('http') ? `<a href="${escapeHtml(photoSrc)}" target="_blank" rel="noopener" style="font-size:0.76rem;font-weight:600;">🔍 開啟原始高畫質照片 ↗</a>` : ''}
          ` : `<div style="font-size:0.78rem;color:var(--text-muted);margin-top:4px;">尚無現場照片</div>`}
        </div>

        <button type="button" class="btn btn-primary" id="btn-save-board-cell" style="width:100%;">
          💾 儲存現況、備註與照片
        </button>

        <div style="font-size:0.74rem;color:var(--text-muted);text-align:right;">
          最後更新：${escapeHtml(row['更新時間'] || '尚未記錄')}（${escapeHtml(row['更新者'] || '-')}）
        </div>
      </div>
    </div>
  `;
}

function bindEditorEvents(container, state, row, isBasement) {
  document.getElementById('btn-insert-note-prefix')?.addEventListener('click', () => {
    const ta = document.getElementById('ed-note');
    const who = document.getElementById('ed-updater')?.value.trim() || state.settings.userName || '現場';
    const prefix = `${todayShortMD()} ${who}：`;
    if (ta && !ta.value.startsWith(prefix)) {
      ta.value = prefix + (ta.value ? '\n' + ta.value : '');
    }
  });

  document.getElementById('ed-photo-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      toast('正在壓縮現場照片...', 'info', 1400);
      ui.pendingPhotoBase64 = await compressImageFile(file, 1200, 0.78);
      renderBoard(container, getCurrentStateSafe());
    } catch (err) {
      toast('照片處理失敗：' + err.message, 'error');
    }
  });

  document.getElementById('btn-clear-ed-photo')?.addEventListener('click', () => {
    if (ui.pendingPhotoBase64) {
      ui.pendingPhotoBase64 = '';
    } else if (state.settings.isAdminUnlocked) {
      row['照片連結'] = '';
    }
    renderBoard(container, getCurrentStateSafe());
  });

  document.getElementById('btn-save-board-cell')?.addEventListener('click', async () => {
    const status = document.getElementById('ed-status').value;
    const updater = document.getElementById('ed-updater').value.trim() || '現場人員';
    const note = document.getElementById('ed-note').value.trim();
    const nowStr = nowTimestamp();
    const adminUnlocked = state.settings.isAdminUnlocked;
    const newPhoto = ui.pendingPhotoBase64 || row['照片連結'] || '';

    const payload = isBasement
      ? {
          action: 'updateBasementCell',
          樓層: row['樓層'],
          區域: row['區域'],
          土建移交時間: document.getElementById('ed-handover')?.value.trim() ?? row['土建移交時間'],
          目前現況: status,
          備註: note,
          照片連結: row['照片連結'] || '',
          photoBase64: ui.pendingPhotoBase64 || '',
          updateSchedule: adminUnlocked,
          更新者: updater
        }
      : {
          action: 'updateBoardCell',
          樓層: row['樓層'],
          分區: row['分區'],
          區域: row['區域'],
          目前現況: status,
          達欣單面板: document.getElementById('ed-s1')?.value.trim() ?? row['達欣單面板'],
          洋基機電配管: document.getElementById('ed-s2')?.value.trim() ?? row['洋基機電配管'],
          達欣雙面板: document.getElementById('ed-s3')?.value.trim() ?? row['達欣雙面板'],
          達欣油漆: document.getElementById('ed-s4')?.value.trim() ?? row['達欣油漆'],
          備註: note,
          照片連結: row['照片連結'] || '',
          photoBase64: ui.pendingPhotoBase64 || '',
          updateSchedule: adminUnlocked,
          更新者: updater
        };

    // Optimistic local update
    saveState((prev) => {
      const next = { ...prev, settings: { ...prev.settings, userName: updater } };
      if (isBasement) {
        next.basementRows = prev.basementRows.map((b) =>
          (b['樓層'] === row['樓層'] && b['區域'] === row['區域'])
            ? { ...b, ...payload, 照片連結: newPhoto, 更新時間: nowStr }
            : b
        );
      } else {
        next.boardRows = prev.boardRows.map((b) =>
          getCellKey(b) === getCellKey(row)
            ? { ...b, ...payload, 照片連結: newPhoto, 更新時間: nowStr }
            : b
        );
      }
      next.historyRows = [
        {
          '更新時間': nowStr,
          '樓層': row['樓層'],
          '區域': (row['分區'] ? row['分區'] + '-' : '') + row['區域'],
          '目前現況': status,
          '單面板排程': payload['達欣單面板'] || payload['土建移交時間'] || '',
          '機電配管排程': payload['洋基機電配管'] || '',
          '雙面板/後續': payload['達欣雙面板'] || '',
          '備註': note,
          '照片連結': newPhoto,
          '更新者': updater
        },
        ...prev.historyRows
      ];
      next.auditLogs = [
        {
          備份時間: nowStr,
          工作表: isBasement ? '地下室看板' : '現況看板',
          鍵值: `${row['樓層']}-${row['區域']}`,
          動作: '更新現況/備註',
          操作角色: adminUnlocked ? '管理者' : '現場人員',
          操作者: updater,
          變更前舊值: `${row['目前現況'] || ''} | ${row['備註'] || ''}`,
          變更後新值: `${status} | ${note}`
        },
        ...(prev.auditLogs || [])
      ];
      return next;
    }, 'board-update');

    ui.pendingPhotoBase64 = '';
    closeModal();
    renderBoard(container, getCurrentStateSafe());

    const res = await postToGas(payload);
    if (res.localOnly) {
      toast(`已儲存 ${row['樓層']} ${row['區域']}（本機）`, 'success');
    } else if (res.queued) {
      toast(`已暫存 ${row['樓層']} ${row['區域']}，恢復連線將自動同步試算表`, 'warn');
    } else if (res.ok) {
      if (res.photoUrl) {
        saveState((prev) => ({
          ...prev,
          boardRows: !isBasement
            ? prev.boardRows.map((b) => getCellKey(b) === getCellKey(row) ? { ...b, '照片連結': res.photoUrl } : b)
            : prev.boardRows,
          basementRows: isBasement
            ? prev.basementRows.map((b) => (b['樓層'] === row['樓層'] && b['區域'] === row['區域']) ? { ...b, '照片連結': res.photoUrl } : b)
            : prev.basementRows
        }), 'photo-url');
      }
      toast(`已同步更新 Google 試算表：${row['樓層']} ${row['區域']}`, 'success');
    } else {
      toast(`雲端寫入警告：${res.error}`, 'error');
    }
  });
}

import { getState } from '../storage.js';
function getCurrentStateSafe() {
  return getState();
}

function buildBoardReportHtml(state) {
  const redRows = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'red');
  const amberRows = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'amber');
  const greenCount = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'green').length;
  const rowsHtml = [...redRows, ...amberRows.slice(0, 20)].map((r) => `
    <tr>
      <td>${escapeHtml(r['樓層'])}</td>
      <td>${escapeHtml(r['分區'])}-${escapeHtml(r['區域'])}</td>
      <td><strong>${escapeHtml(r['目前現況'])}</strong></td>
      <td>${escapeHtml(r['洋基機電配管'] || '-')}</td>
      <td>${escapeHtml(r['備註'] || '-')}</td>
    </tr>
  `).join('');

  return `
    <h2>台北富邦產險總部 (Y2225701) — 工地現況看板追蹤摘要</h2>
    <p>統計時間：${nowTimestamp()} ｜ 全棟 ${state.boardRows.length} 區：🟢 完工 ${greenCount} ｜ 🟡 施工/待驗 ${amberRows.length} ｜ 🔴 卡關異常 ${redRows.length}</p>
    <table>
      <thead><tr><th>樓層</th><th>區域</th><th>目前現況</th><th>機電配管排程</th><th>異常與備註</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="5">目前無紅黃燈異常待辦項</td></tr>'}</tbody>
    </table>
  `;
}

export function renderBoard(container, state) {
  if (!ui.userToggledView) {
    ui.viewMode = isCompactView() ? 'cards' : 'matrix';
  }
  const total = state.boardRows.length || 1;
  const counts = { green: 0, amber: 0, red: 0, gray: 0 };
  state.boardRows.forEach((r) => {
    counts[getStatusLight(r['目前現況'])] += 1;
  });
  const mepPct = Math.round((state.boardRows.filter((r) => /已完工|待查驗|油漆/.test(r['目前現況'] || '')).length / total) * 100);
  const civilPct = Math.round((state.boardRows.filter((r) => /已完工|雙面板|油漆|機電配管中|待查驗/.test(r['目前現況'] || '')).length / total) * 100);

  const filtered = getFilteredBoardRows(state);
  const cellMap = new Map();
  filtered.forEach((r) => cellMap.set(getCellKey(r), r));

  const visibleFloors = BOARD_FLOORS.filter((fl) =>
    BOARD_COLUMNS.some((col) => cellMap.has(`${fl}|${col.zone}|${col.area}`))
  );

  const selectedRow = state.boardRows.find((r) => getCellKey(r) === ui.selectedKey) || state.boardRows[0];
  const selectedBasementRow = state.basementRows.find((r) => `${r['樓層']}|${r['區域']}` === ui.selectedBasementKey) || state.basementRows[0];

  let tabContent = '';

  if (ui.subTab === 'matrix') {
    const cardsHtml = visibleFloors.length ? `
      <div class="floor-group-list">
        ${visibleFloors.map((fl) => {
          const flCells = BOARD_COLUMNS.map((col) => cellMap.get(`${fl}|${col.zone}|${col.area}`)).filter(Boolean);
          const flRed = flCells.filter((c) => getStatusLight(c['目前現況']) === 'red').length;
          const flGreen = flCells.filter((c) => getStatusLight(c['目前現況']) === 'green').length;
          return `
            <section class="floor-group-card">
              <div class="floor-group-head">
                <strong class="mono" style="font-size:0.96rem;">🏢 ${escapeHtml(fl)}（${flCells.length} 區）</strong>
                <div class="chips-row">
                  ${flGreen ? `<span class="pill pill-green" style="font-size:0.7rem;padding:1px 7px;">🟢 ${flGreen}</span>` : ''}
                  ${flRed ? `<span class="pill pill-red" style="font-size:0.7rem;padding:1px 7px;">🔴 ${flRed}</span>` : ''}
                </div>
              </div>
              <div class="floor-zone-grid">
                ${flCells.map((cell) => {
                  const key = getCellKey(cell);
                  const light = getStatusLight(cell['目前現況']);
                  const selected = key === ui.selectedKey ? 'selected' : '';
                  const lightBadgeCls = getLightBadgeClass(light);
                  return `
                    <button type="button" class="zone-tile light-${light} ${selected}" data-cell-key="${escapeHtml(key)}">
                      <div class="zone-tile-name">
                        <span>${escapeHtml(cell['區域'])}</span>
                        ${cell['照片連結'] ? `<span style="font-size:0.72rem;">📷</span>` : ''}
                      </div>
                      <div><span class="pill ${lightBadgeCls}" style="font-size:0.68rem;padding:1px 6px;">${escapeHtml(cell['目前現況'] || '未設定')}</span></div>
                      <div style="font-size:0.7rem;color:var(--text-muted);" class="mono">${escapeHtml(cell['洋基機電配管'] || cell['達欣單面板'] || '點擊更新現況')}</div>
                      ${cell['備註'] ? `<div class="zone-tile-note">${escapeHtml(cell['備註'])}</div>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            </section>
          `;
        }).join('')}
      </div>
    ` : `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無符合篩選條件的樓層區域</div></div>`;

    const matrixTableHtml = `
      <div class="table-scroll-wrap">
        <table class="matrix-table">
          <thead>
            <tr>
              <th rowspan="2" class="sticky-col">樓層</th>
              <th colspan="2" class="th-group-ab">AB區</th>
              <th colspan="3" class="th-group-mep">MEP 機房</th>
              <th colspan="1" class="th-group-c">C區</th>
            </tr>
            <tr>
              ${BOARD_COLUMNS.map((c) => `<th class="${c.groupClass}">${escapeHtml(c.area)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${visibleFloors.length ? visibleFloors.map((fl) => `
              <tr>
                <td class="sticky-col">${fl}</td>
                ${BOARD_COLUMNS.map((col) => {
                  const cell = cellMap.get(`${fl}|${col.zone}|${col.area}`);
                  if (!cell) return `<td style="background:#f8fafc;color:#cbd5e1;text-align:center;">—</td>`;
                  const key = getCellKey(cell);
                  const light = getStatusLight(cell['目前現況']);
                  const selected = key === ui.selectedKey ? 'selected' : '';
                  return `
                    <td class="matrix-cell light-${light} ${selected}" data-cell-key="${escapeHtml(key)}">
                      <div class="cell-status-line">
                        <span>${escapeHtml(cell['目前現況'] || '未設定')}</span>
                      </div>
                      <div class="cell-sched-line">
                        ${cell['達欣單面板'] ? `<div>單：${escapeHtml(cell['達欣單面板'])}</div>` : ''}
                        ${cell['洋基機電配管'] ? `<div>配：${escapeHtml(cell['洋基機電配管'])}</div>` : ''}
                        ${cell['達欣雙面板'] ? `<div>雙：${escapeHtml(cell['達欣雙面板'])}</div>` : ''}
                      </div>
                      ${cell['備註'] ? `<div class="cell-note-preview">${escapeHtml(cell['備註'])}</div>` : ''}
                      ${cell['照片連結'] ? `<div class="cell-photo-badge">📷 已附圖</div>` : ''}
                    </td>
                  `;
                }).join('')}
              </tr>
            `).join('') : `<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--text-muted);">查無符合篩選條件的樓層區域</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    tabContent = `
      <div class="filter-toolbar">
        <div class="filter-row">
          <select id="flt-floor" class="select" aria-label="篩選樓層">
            <option value="ALL">樓層：全部 (27F–1F)</option>
            ${BOARD_FLOORS.map((f) => `<option value="${f}" ${ui.filterFloor === f ? 'selected' : ''}>${f}</option>`).join('')}
          </select>
          <select id="flt-zone" class="select" aria-label="篩選分區">
            <option value="ALL">全部分區 (含機房)</option>
            <option value="AB區" ${ui.filterZone === 'AB區' ? 'selected' : ''}>AB區（辦公/茶水）</option>
            <option value="MEP機房" ${ui.filterZone === 'MEP機房' ? 'selected' : ''}>MEP機房（電氣/弱電/空調）</option>
            <option value="C區" ${ui.filterZone === 'C區' ? 'selected' : ''}>C區（廁所）</option>
          </select>
          <select id="flt-light" class="select" aria-label="篩選燈號">
            <option value="ALL">全部燈號</option>
            <option value="red" ${ui.filterLight === 'red' ? 'selected' : ''}>🔴 紅燈卡關 (${counts.red})</option>
            <option value="amber" ${ui.filterLight === 'amber' ? 'selected' : ''}>🟡 黃燈施工中 (${counts.amber})</option>
            <option value="green" ${ui.filterLight === 'green' ? 'selected' : ''}>🟢 綠燈完工 (${counts.green})</option>
            <option value="gray" ${ui.filterLight === 'gray' ? 'selected' : ''}>⚪ 灰燈排程待進場 (${counts.gray})</option>
          </select>
          <input id="flt-search" class="input" style="min-width:170px;" placeholder="搜尋備註／關鍵字..." value="${escapeHtml(ui.searchQuery)}" />
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:0.84rem;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="flt-photo" ${ui.onlyWithPhoto ? 'checked' : ''} /> 僅看已附圖
          </label>
        </div>
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row scroll-strip">
            <span class="pill pill-blue">⚡ 機電 ${mepPct}%</span>
            <span class="pill pill-amber">🏗 土建 ${civilPct}%</span>
            <span class="pill pill-red">🔴 ${counts.red}</span>
            <span class="pill pill-amber">🟡 ${counts.amber}</span>
            <span class="pill pill-green">🟢 ${counts.green}</span>
            <span class="pill pill-gray">⚪ ${counts.gray}</span>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm btn-navy" id="btn-toggle-view">
              ${ui.viewMode === 'cards' ? '🚦 切換矩陣大表' : '📱 切換樓層卡片'}
            </button>
            <button type="button" class="btn btn-sm btn-success" id="btn-board-xlsx">📊 匯出 Excel</button>
            <button type="button" class="btn btn-sm hide-mobile" id="btn-board-print">🖨 列印大表</button>
            <button type="button" class="btn btn-sm btn-primary" id="btn-board-email">📧 寄出異常摘要</button>
          </div>
        </div>
      </div>

      <div class="board-workspace">
        ${ui.viewMode === 'cards' ? cardsHtml : matrixTableHtml}
        <div id="board-desktop-editor" class="board-side-editor">
          ${renderEditorCardHtml(selectedRow, state, false)}
        </div>
      </div>
    `;
  } else if (ui.subTab === 'basement') {
    tabContent = `
      <div class="board-workspace">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">🏭 地下室 B1F–B5F &amp; 主要機房移交追蹤</h3>
            <button type="button" class="btn btn-sm btn-success" id="btn-basement-xlsx">📊 匯出機房清單</button>
          </div>
          <div class="desktop-only">
            <div class="table-scroll-wrap" style="border:none;">
              <table class="data-table">
                <thead>
                  <tr><th>樓層</th><th>機房／區域</th><th>土建移交</th><th>目前現況</th><th>現場備註</th></tr>
                </thead>
                <tbody>
                  ${state.basementRows.map((b) => {
                    const key = `${b['樓層']}|${b['區域']}`;
                    const light = getStatusLight(b['目前現況']);
                    const isSel = key === ui.selectedBasementKey;
                    return `
                      <tr data-basement-key="${escapeHtml(key)}" style="cursor:pointer;${isSel ? 'background:#f0f9ff;' : ''}">
                        <td class="mono"><strong>${escapeHtml(b['樓層'])}</strong></td>
                        <td><strong>${escapeHtml(b['區域'])}</strong> ${b['照片連結'] ? '📷' : ''}</td>
                        <td class="mono">${escapeHtml(b['土建移交時間'] || '-')}</td>
                        <td><span class="pill ${getLightBadgeClass(light)}">${escapeHtml(b['目前現況'])}</span></td>
                        <td style="font-size:0.8rem;color:var(--text-secondary);">${escapeHtml(b['備註'] || '—')}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
            <div class="m-card-list">
              ${state.basementRows.map((b) => {
                const key = `${b['樓層']}|${b['區域']}`;
                const light = getStatusLight(b['目前現況']);
                const accentCls = light === 'green' ? 'm-accent-green' : light === 'red' ? 'm-accent-red' : light === 'amber' ? 'm-accent-amber' : 'm-accent-ark';
                return `
                  <button type="button" class="m-card ${accentCls}" data-basement-key="${escapeHtml(key)}" style="text-align:left;width:100%;cursor:pointer;">
                    <div class="m-card-head">
                      <div class="chips-row">
                        <span class="pill pill-dark mono">${escapeHtml(b['樓層'])}</span>
                        <strong style="font-size:0.9rem;">${escapeHtml(b['區域'])}</strong>
                        ${b['照片連結'] ? '<span>📷</span>' : ''}
                      </div>
                      <span class="pill ${getLightBadgeClass(light)}">${escapeHtml(b['目前現況'])}</span>
                    </div>
                    <div class="m-card-meta">土建移交：<span class="mono">${escapeHtml(b['土建移交時間'] || '依核定排程')}</span></div>
                    ${b['備註'] ? `<div class="m-card-rule">${escapeHtml(b['備註'])}</div>` : ''}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        </div>
        <div id="basement-desktop-editor" class="board-side-editor">
          ${renderEditorCardHtml(selectedBasementRow, state, true)}
        </div>
      </div>
    `;
  } else if (ui.subTab === 'photos') {
    const withPhotos = [
      ...state.boardRows.filter((r) => r['照片連結']).map((r) => ({ ...r, tag: `${r['樓層']} ${r['區域']}` })),
      ...state.basementRows.filter((r) => r['照片連結']).map((r) => ({ ...r, tag: `${r['樓層']} ${r['區域']}` }))
    ];
    tabContent = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">📷 現場照片牆 (${withPhotos.length} 張)</h3>
        </div>
        <div class="card-body">
          ${withPhotos.length ? `
            <div class="photo-grid">
              ${withPhotos.map((p) => `
                <div class="photo-thumb-card">
                  <a href="${escapeHtml(p['照片連結'])}" target="_blank" rel="noopener">
                    <img src="${escapeHtml(p['照片連結'])}" referrerpolicy="no-referrer" loading="lazy" alt="${escapeHtml(p.tag)}" />
                  </a>
                  <div class="photo-thumb-caption">
                    <div><strong>${escapeHtml(p.tag)}</strong> · ${escapeHtml(p['目前現況'])}</div>
                    <div style="color:var(--text-muted);">${escapeHtml(p['更新時間'] || '')}</div>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<p style="color:var(--text-muted);margin:0;">目前尚無現場上傳照片。請於「紅黃綠燈大表」或「地下室機房」點選格子並拍照上傳，照片將自動彙整於此照片牆。</p>`}
        </div>
      </div>
    `;
  } else {
    tabContent = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">🕒 看板最新異動歷史紀錄 (${state.historyRows.length} 筆)</h3>
        </div>
        <div class="desktop-only">
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead>
                <tr><th>更新時間</th><th>樓層</th><th>區域</th><th>目前現況</th><th>備註</th><th>更新者</th></tr>
              </thead>
              <tbody>
                ${state.historyRows.slice(0, 80).map((h) => `
                  <tr>
                    <td class="mono">${escapeHtml(h['更新時間'])}</td>
                    <td class="mono"><strong>${escapeHtml(h['樓層'])}</strong></td>
                    <td>${escapeHtml(h['區域'])}</td>
                    <td><span class="pill ${getLightBadgeClass(getStatusLight(h['目前現況']))}">${escapeHtml(h['目前現況'])}</span></td>
                    <td style="font-size:0.82rem;">${escapeHtml(h['備註'] || '—')}</td>
                    <td>${escapeHtml(h['更新者'] || '-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
          <div class="m-card-list">
            ${state.historyRows.slice(0, 80).map((h) => `
              <article class="m-card m-accent-ark">
                <div class="m-card-head">
                  <div class="chips-row">
                    <span class="pill pill-dark mono">${escapeHtml(h['樓層'])}</span>
                    <strong>${escapeHtml(h['區域'])}</strong>
                  </div>
                  <span class="pill ${getLightBadgeClass(getStatusLight(h['目前現況']))}">${escapeHtml(h['目前現況'])}</span>
                </div>
                ${h['備註'] ? `<div class="m-card-rule">${escapeHtml(h['備註'])}</div>` : ''}
                <div class="m-card-meta" style="margin-top:6px;">
                  更新者：${escapeHtml(h['更新者'] || '-')} ｜ <span class="mono">${escapeHtml(h['更新時間'])}</span>
                </div>
              </article>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.subTab === 'matrix' ? 'active' : ''}" data-subtab="matrix">🚦 現況進度 (${ui.viewMode === 'cards' ? '卡片' : '大表'})</button>
      <button type="button" class="tab-btn ${ui.subTab === 'basement' ? 'active' : ''}" data-subtab="basement">🏭 地下室與機房 (B1F–B5F/RF)</button>
      <button type="button" class="tab-btn ${ui.subTab === 'photos' ? 'active' : ''}" data-subtab="photos">📷 照片牆</button>
      <button type="button" class="tab-btn ${ui.subTab === 'history' ? 'active' : ''}" data-subtab="history">🕒 歷史異動</button>
    </div>
    ${tabContent}
  `;

  container.querySelectorAll('[data-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.subTab = btn.dataset.subtab;
      ui.pendingPhotoBase64 = '';
      renderBoard(container, state);
    });
  });

  if (ui.subTab === 'matrix') {
    document.getElementById('flt-floor')?.addEventListener('change', (e) => { ui.filterFloor = e.target.value; renderBoard(container, state); });
    document.getElementById('flt-zone')?.addEventListener('change', (e) => { ui.filterZone = e.target.value; renderBoard(container, state); });
    document.getElementById('flt-light')?.addEventListener('change', (e) => { ui.filterLight = e.target.value; renderBoard(container, state); });
    document.getElementById('flt-photo')?.addEventListener('change', (e) => { ui.onlyWithPhoto = e.target.checked; renderBoard(container, state); });
    document.getElementById('flt-search')?.addEventListener('input', (e) => { ui.searchQuery = e.target.value; renderBoard(container, state); });

    document.getElementById('btn-toggle-view')?.addEventListener('click', () => {
      ui.userToggledView = true;
      ui.viewMode = ui.viewMode === 'cards' ? 'matrix' : 'cards';
      renderBoard(container, state);
    });

    document.getElementById('btn-board-xlsx')?.addEventListener('click', () => {
      const rows = [
        ['樓層', '分區', '區域', '目前現況', '達欣單面板', '洋基機電配管', '達欣雙面板', '達欣油漆', '備註', '更新時間', '更新者'],
        ...filtered.map((r) => [
          r['樓層'], r['分區'], r['區域'], r['目前現況'], r['達欣單面板'], r['洋基機電配管'],
          r['達欣雙面板'], r['達欣油漆'], r['備註'], r['更新時間'], r['更新者']
        ])
      ];
      exportWorkbook([{ name: '紅黃綠燈看板', rows }], `台北富邦Y2225701_工地現況看板_${new Date().toISOString().slice(0, 10)}.xlsx`);
    });

    document.getElementById('btn-board-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-board-email')?.addEventListener('click', () => {
      openEmailDispatchModal({
        reportType: '工地現況異常追蹤摘要',
        subject: `【Y2225701 台北富邦機電】工地現況紅黃燈追蹤摘要 (${todayShortMD()})`,
        htmlBody: buildBoardReportHtml(state)
      });
    });

    container.querySelectorAll('[data-cell-key]').forEach((td) => {
      td.addEventListener('click', () => {
        ui.selectedKey = td.dataset.cellKey;
        ui.pendingPhotoBase64 = '';
        const targetRow = state.boardRows.find((r) => getCellKey(r) === ui.selectedKey);
        if (usesModalEditor() && targetRow) {
          openModal({
            title: `編輯 ${targetRow['樓層']} ${targetRow['區域']}`,
            bodyHtml: renderEditorCardHtml(targetRow, state, false),
            onMount: () => bindEditorEvents(container, state, targetRow, false)
          });
        } else {
          renderBoard(container, state);
        }
      });
    });

    if (!usesModalEditor()) {
      bindEditorEvents(container, state, selectedRow, false);
    }
  } else if (ui.subTab === 'basement') {
    document.getElementById('btn-basement-xlsx')?.addEventListener('click', () => {
      const rows = [
        ['樓層', '機房區域', '土建移交時間', '目前現況', '備註', '更新時間', '更新者'],
        ...state.basementRows.map((b) => [b['樓層'], b['區域'], b['土建移交時間'], b['目前現況'], b['備註'], b['更新時間'], b['更新者']])
      ];
      exportWorkbook([{ name: '地下室與機房', rows }], `台北富邦Y2225701_地下室機房進度_${new Date().toISOString().slice(0, 10)}.xlsx`);
    });

    container.querySelectorAll('[data-basement-key]').forEach((tr) => {
      tr.addEventListener('click', () => {
        ui.selectedBasementKey = tr.dataset.basementKey;
        ui.pendingPhotoBase64 = '';
        const targetRow = state.basementRows.find((b) => `${b['樓層']}|${b['區域']}` === ui.selectedBasementKey);
        if (usesModalEditor() && targetRow) {
          openModal({
            title: `編輯 ${targetRow['樓層']} ${targetRow['區域']}`,
            bodyHtml: renderEditorCardHtml(targetRow, state, true),
            onMount: () => bindEditorEvents(container, state, targetRow, true)
          });
        } else {
          renderBoard(container, state);
        }
      });
    });
    if (!usesModalEditor()) {
      bindEditorEvents(container, state, selectedBasementRow, true);
    }
  }
}
