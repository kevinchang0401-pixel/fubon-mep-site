import {
  BOARD_COLUMNS, BOARD_FLOORS, BOARD_STATUS_OPTIONS, BASEMENT_STATUS_OPTIONS,
  getStatusLight, getStatusLightDetail, getLightBadgeClass, isPublicBoardOnly,
  getBoardStepIndex, canTransitionBoardStatus, getAreaStatusOptions
} from '../config.js';
import { ORIGINAL_BOARD_BASELINE, ORIGINAL_BOARD_BASELINE_META } from '../board-baseline.js';
import { getState, saveState, canEditFeature } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, openModal, closeModal, compressImageFile,
  exportWorkbook, nowTimestamp, todayShortMD
} from '../utils.js';
import { openEmailDispatchModal } from './reports.js';
import { renderCableListTab, setCableFilter } from './cable-list.js';
import { renderProjectProgressTab } from './project-progress.js';
import { renderPipePressureTab } from './pipe-pressure.js';
import {
  MAX_BATCH_PHOTOS, OCR_MODEL_PRICING,
  isAuthorizedBatchUser, getSavedBatchOperator, saveBatchOperator,
  prepareBatchPhoto, recognizeWatermarkViaGasProxy, recognizeWatermarkLocallyFree,
  buildGeminiWebTaskPrompt, matchBoardRow, buildUsageLogRecord
} from '../photo-batch-ai.js';
import { renderFloorStepMatrixTab } from './floor-step-matrix.js';
import { openSpecsCheckFilter } from './specs.js';
import { navigate } from '../app.js';

export function openBoardCableList(opts = {}) {
  ui.subTab = 'cable';
  ui.userPickedTab = true;
  setCableFilter(opts);
}

const isCompactView = () => typeof window !== 'undefined' && window.innerWidth <= 1023;
const isPhoneView = () => typeof window !== 'undefined' && window.innerWidth <= 640;
const usesModalEditor = () => typeof window !== 'undefined' && window.innerWidth <= 1120;

const ui = {
  subTab: (isPhoneView() || isPublicBoardOnly()) ? 'photos' : 'steps', // photos | steps | progress | pressure | cable | baseline | history
  userPickedTab: false,
  viewMode: isCompactView() ? 'cards' : 'matrix', // cards | matrix
  userToggledView: false,
  filterFloor: 'ALL',
  filterZone: 'ALL',
  filterLight: 'ALL',
  onlyWithPhoto: false,
  searchQuery: '',
  selectedKey: '27F|MEP機房|電氣室', // floor|zone|area
  selectedBasementKey: 'B1F|電盤',
  photoFloorGroup: 'ALL', // ALL | high | mid | low | basement
  photoFloor: 'ALL',
  photoArea: 'ALL',
  photoLight: 'ALL',
  photoSearch: '',
  photoOnlyWithImg: true,
  baselineOnlyDiff: true,
  baselineFloor: 'ALL',
  pendingPhotoBase64: ''
};

function getCellKey(r) {
  return `${r['樓層']}|${r['分區']}|${r['區域']}`;
}

function buildDynamicBoardColumns(boardRows = []) {
  const zoneRank = new Map([['AB區', 0], ['MEP機房', 1], ['C區', 2]]);
  const groupClassFor = (z) => (
    z === 'AB區' ? 'th-group-ab' : (z === 'MEP機房' ? 'th-group-mep' : (z === 'C區' ? 'th-group-c' : 'th-group-ab'))
  );
  const cols = BOARD_COLUMNS.map((c) => ({ ...c }));
  const seen = new Set(cols.map((c) => c.key));
  (boardRows || []).forEach((r) => {
    const zone = String(r['分區'] || '').trim();
    const area = String(r['區域'] || '').trim();
    if (!zone || !area) return;
    const key = `${zone}|${area}`;
    if (seen.has(key)) return;
    seen.add(key);
    cols.push({ key, zone, area, groupClass: groupClassFor(zone) });
  });
  return cols.sort((a, b) => {
    const ra = zoneRank.has(a.zone) ? zoneRank.get(a.zone) : 99;
    const rb = zoneRank.has(b.zone) ? zoneRank.get(b.zone) : 99;
    if (ra !== rb) return ra - rb;
    return 0;
  });
}

function buildDynamicBoardFloors(boardRows = []) {
  const floors = [...BOARD_FLOORS];
  const seen = new Set(floors);
  (boardRows || []).forEach((r) => {
    const fl = String(r['樓層'] || '').trim();
    if (fl && !seen.has(fl)) {
      seen.add(fl);
      floors.push(fl);
    }
  });
  return floors;
}

function matchPhotoFloorGroup(floor, group) {
  if (!group || group === 'ALL') return true;
  const f = String(floor || '').trim().toUpperCase();
  if (group === 'basement') return /^B\d+F$/i.test(f);
  if (group === 'high') {
    if (f === 'RF') return true;
    const m = f.match(/^(\d+)F$/);
    return Boolean(m && Number(m[1]) >= 19 && Number(m[1]) <= 27);
  }
  if (group === 'mid') {
    const m = f.match(/^(\d+)F$/);
    return Boolean(m && Number(m[1]) >= 10 && Number(m[1]) <= 18);
  }
  if (group === 'low') {
    if (/戶外/.test(f)) return true;
    const m = f.match(/^(\d+)F$/);
    return Boolean(m && Number(m[1]) >= 1 && Number(m[1]) <= 9);
  }
  return true;
}

function matchPhotoArea(item, areaFilter) {
  if (!areaFilter || areaFilter === 'ALL') return true;
  if (areaFilter === '機房') return Boolean(item._isBasement);
  if (areaFilter.startsWith('ZONE:')) {
    const z = areaFilter.slice(5);
    return !item._isBasement && item['分區'] === z;
  }
  if (areaFilter === 'AB區' || areaFilter === 'MEP機房' || areaFilter === 'C區') {
    return !item._isBasement && item['分區'] === areaFilter;
  }
  return item['區域'] === areaFilter || item['分區'] === areaFilter;
}

function openPhotoItemEditorModal(container, state, item) {
  if (!item || !canEditFeature(state, 'boardEdit')) return;
  const isBasement = Boolean(item._isBasement);
  if (isBasement) {
    ui.selectedBasementKey = `${item['樓層']}|${item['區域']}`;
  } else {
    ui.selectedKey = getCellKey(item);
  }
  ui.pendingPhotoBase64 = '';
  openModal({
    title: `編輯 ${item['樓層']} ${item['區域']}`,
    bodyHtml: renderEditorCardHtml(item, state, isBasement),
    onMount: () => bindEditorEvents(container, state, item, isBasement, true)
  });
}

function openReadOnlyDetailModal(item, isBasement = false) {
  if (!item) return;
  const light = getStatusLight(item['目前現況'], item);
  const hasImg = Boolean(item['照片連結']);
  const schedHtml = isBasement
    ? `土建移交：${escapeHtml(item['土建移交時間'] || '-')}`
    : `單面板：${escapeHtml(item['達欣單面板'] || '-')} ｜ 機電配管：${escapeHtml(item['洋基機電配管'] || '-')}<br>雙面板：${escapeHtml(item['達欣雙面板'] || '-')} ｜ 批土：${escapeHtml(item['達欣批土'] || '-')} ｜ 移交匯僑：${escapeHtml(item['移交匯僑時間'] || '-')}`;

  openModal({
    title: `📊 ${item['樓層']} ${item['區域']} — 現場進度詳情`,
    maxWidth: hasImg ? '860px' : '540px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${hasImg ? `
          <div style="background:#0b151e;border-radius:10px;overflow:hidden;border:1px solid var(--border-strong);text-align:center;">
            <img src="${escapeHtml(item['照片連結'])}" referrerpolicy="no-referrer" alt="${escapeHtml(item['樓層'] + ' ' + item['區域'])}" style="width:100%;max-height:60vh;object-fit:contain;margin:0 auto;" />
          </div>
        ` : `<div style="padding:18px;border-radius:10px;background:var(--bg-muted);border:1px dashed var(--border-strong);text-align:center;color:var(--text-muted);font-size:0.86rem;">📷 本區尚無現場照片</div>`}
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <strong style="font-size:1rem;color:var(--brand-navy);">${escapeHtml(item['樓層'])} ${escapeHtml(item['區域'])} ${isBasement ? '（地下室／機房）' : `（${escapeHtml(item['分區'] || '')}）`}</strong>
          <span class="pill ${getLightBadgeClass(light)}">${escapeHtml(item['目前現況'] || '未設定')}</span>
        </div>
        <div class="p-sched" style="font-size:0.82rem;">${schedHtml}</div>
        <div class="p-note-box" style="font-size:0.84rem;"><strong>備註事項：</strong>${escapeHtml(item['備註'] || '尚無紀錄')}</div>
        <div style="font-size:0.78rem;color:var(--text-muted);">
          更新時間：<span class="mono">${escapeHtml(item['更新時間'] || '—')}</span>${item['更新者'] ? ` ｜ 更新者：${escapeHtml(item['更新者'])}` : ''}
        </div>
      </div>
    `,
    footerHtml: `
      ${hasImg ? `<a href="${escapeHtml(item['照片連結'])}" target="_blank" rel="noopener" class="btn btn-sm">🔗 開啟原圖 ↗</a>` : ''}
      <button type="button" class="btn btn-sm btn-navy" id="btn-ro-close">關閉</button>
    `,
    onMount: () => {
      document.getElementById('btn-ro-close')?.addEventListener('click', closeModal);
    }
  });
}

function openPhotoLightboxModal(container, state, item) {
  if (!item) return;
  const readOnly = !canEditFeature(state, 'boardEdit');
  const publicOnly = isPublicBoardOnly();
  if (publicOnly && !['photos', 'history'].includes(ui.subTab)) {
    ui.subTab = 'photos';
  }
  if (!publicOnly && ['matrix', 'basement'].includes(ui.subTab)) {
    ui.subTab = 'steps';
  }
  if (!item['照片連結']) {
    if (readOnly) {
      openReadOnlyDetailModal(item, Boolean(item._isBasement));
    } else {
      openPhotoItemEditorModal(container, state, item);
    }
    return;
  }
  const isBasement = Boolean(item._isBasement);
  const light = getStatusLight(item['目前現況'], item);
  const schedHtml = isBasement
    ? `土建移交：${escapeHtml(item['土建移交時間'] || '-')}`
    : `單面板：${escapeHtml(item['達欣單面板'] || '-')} ｜ 機電配管：${escapeHtml(item['洋基機電配管'] || '-')}<br>雙面板：${escapeHtml(item['達欣雙面板'] || '-')} ｜ 批土：${escapeHtml(item['達欣批土'] || '-')} ｜ 移交匯僑：${escapeHtml(item['移交匯僑時間'] || '-')}`;

  openModal({
    title: `📷 ${item['樓層']} ${item['區域']} — 現場實況`,
    maxWidth: '860px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div style="background:#0b151e;border-radius:10px;overflow:hidden;border:1px solid var(--border-strong);text-align:center;">
          <img src="${escapeHtml(item['照片連結'])}" referrerpolicy="no-referrer" alt="${escapeHtml(item['樓層'] + ' ' + item['區域'])}" style="width:100%;max-height:62vh;object-fit:contain;margin:0 auto;" />
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <strong style="font-size:1rem;color:var(--brand-navy);">${escapeHtml(item['樓層'])} ${escapeHtml(item['區域'])} ${isBasement ? '（地下室／機房）' : `（${escapeHtml(item['分區'] || '')}）`}</strong>
          <span class="pill ${getLightBadgeClass(light)}">${escapeHtml(item['目前現況'] || '未設定')}</span>
        </div>
        <div class="p-sched" style="font-size:0.82rem;">${schedHtml}</div>
        <div class="p-note-box" style="font-size:0.84rem;"><strong>備註事項：</strong>${escapeHtml(item['備註'] || '尚無紀錄')}</div>
        <div style="font-size:0.78rem;color:var(--text-muted);">
          更新時間：<span class="mono">${escapeHtml(item['更新時間'] || '—')}</span>${item['更新者'] ? ` ｜ 更新者：${escapeHtml(item['更新者'])}` : ''}
        </div>
      </div>
    `,
    footerHtml: `
      <a href="${escapeHtml(item['照片連結'])}" target="_blank" rel="noopener" class="btn btn-sm">🔗 開啟原圖 ↗</a>
      ${readOnly ? '' : '<button type="button" class="btn btn-sm btn-primary" id="btn-lb-edit">✎ 編輯此區現況</button>'}
      <button type="button" class="btn btn-sm" id="btn-lb-close">關閉</button>
    `,
    onMount: () => {
      document.getElementById('btn-lb-close')?.addEventListener('click', closeModal);
      if (!readOnly) {
        document.getElementById('btn-lb-edit')?.addEventListener('click', () => {
          closeModal();
          openPhotoItemEditorModal(container, getCurrentStateSafe(), item);
        });
      }
    }
  });
}

function formatPdfPhotoCaption(item) {
  const floor = String(item['樓層'] || '').trim();
  const area = String(item['區域'] || '').trim();
  const note = String(item['備註'] || '').trim();
  const status = String(item['目前現況'] || '').trim();
  if (note) {
    return note.startsWith(floor) ? note : `${floor}${area} ${note}`;
  }
  return `${floor}${area}${status ? `（${status}）` : ''}`;
}

function printSixPhotoPdfReport(items, titleText = '工地現場狀況') {
  if (!items.length) {
    toast('目前篩選條件無任何項目可匯出', 'warn');
    return;
  }
  document.getElementById('photo-pdf-print-sheet')?.remove();
  document.getElementById('yke-pdf-landscape-page')?.remove();

  const pageStyle = document.createElement('style');
  pageStyle.id = 'yke-pdf-landscape-page';
  pageStyle.textContent = '@page { size: A4 landscape; margin: 10mm 12mm; }';
  document.head.appendChild(pageStyle);

  const pages = [];
  for (let i = 0; i < items.length; i += 6) {
    const chunk = items.slice(i, i + 6);
    while (chunk.length < 6) chunk.push(null);
    pages.push(chunk);
  }

  const sheet = document.createElement('div');
  sheet.id = 'photo-pdf-print-sheet';
  sheet.innerHTML = pages.map((slots, pageIdx) => `
    <section class="pdf-slide-page">
      <div class="pdf-slide-header">
        <div class="pdf-slide-title-wrap">
          <span class="pdf-accent-bar"></span>
          <h1 class="pdf-slide-title">${escapeHtml(titleText || '工地現場狀況')}</h1>
        </div>
        <div class="pdf-slide-meta">第 ${pageIdx + 1} / ${pages.length} 頁</div>
      </div>
      <div class="pdf-grid-6">
        ${slots.map((item) => {
          if (!item) {
            return `
              <div class="pdf-slot">
                <div class="pdf-photo-box pdf-photo-empty"></div>
                <div class="pdf-photo-caption">&nbsp;</div>
              </div>
            `;
          }
          const hasImg = Boolean(item['照片連結']);
          const caption = formatPdfPhotoCaption(item);
          return `
            <div class="pdf-slot">
              <div class="pdf-photo-box ${hasImg ? '' : 'pdf-photo-noimg'}">
                ${hasImg
                  ? `<img src="${escapeHtml(item['照片連結'])}" referrerpolicy="no-referrer" alt="${escapeHtml(caption)}" />`
                  : `<span>尚無現場照片</span>`}
              </div>
              <div class="pdf-photo-caption">${escapeHtml(caption)}</div>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `).join('');

  document.body.appendChild(sheet);
  document.body.classList.add('printing-photo-pdf');

  const cleanup = () => {
    document.body.classList.remove('printing-photo-pdf');
    document.getElementById('photo-pdf-print-sheet')?.remove();
    document.getElementById('yke-pdf-landscape-page')?.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => window.print(), 250);
}

function openPhotoPdfExportModal(state) {
  const allItems = [
    ...state.boardRows.map((r) => ({ ...r, _isBasement: false })),
    ...state.basementRows.map((b) => ({ ...b, _isBasement: true }))
  ];
  const floorOrder = Array.from(new Set([
    'RF', ...BOARD_FLOORS, 'B1F', 'B2F', 'B3F', 'B4F', 'B5F',
    ...allItems.map((p) => p['樓層']).filter(Boolean)
  ])).filter((fl) => allItems.some((p) => p['樓層'] === fl));
  const standardAreas = buildDynamicBoardColumns(state.boardRows).map((c) => c.area);
  const basementAreas = Array.from(new Set(
    state.basementRows.map((b) => b['區域']).filter((a) => a && !standardAreas.includes(a))
  ));

  const flt = {
    floorGroup: ui.photoFloorGroup || 'ALL',
    floor: ui.photoFloor || 'ALL',
    area: ui.photoArea || 'ALL',
    light: ui.photoLight || 'ALL',
    onlyWithImg: ui.photoOnlyWithImg !== false,
    title: '工地現場狀況'
  };

  const getMatched = () => allItems.filter((p) => {
    if (flt.onlyWithImg && !p['照片連結']) return false;
    if (flt.floor !== 'ALL') {
      if (p['樓層'] !== flt.floor) return false;
    } else if (!matchPhotoFloorGroup(p['樓層'], flt.floorGroup)) {
      return false;
    }
    if (!matchPhotoArea(p, flt.area)) return false;
    if (flt.light !== 'ALL' && getStatusLight(p['目前現況'], p) !== flt.light) return false;
    return true;
  });

  openModal({
    title: '📄 匯出工地現場狀況 PDF（一頁 6 張橫式簡報）',
    maxWidth: '580px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;font-size:0.86rem;">
        <div style="padding:10px 12px;border-radius:8px;background:var(--bg-muted);border:1px solid var(--border);color:var(--text-secondary);line-height:1.55;">
          依 A4 橫式 <strong>3×2（每頁 6 格）</strong> 簡報版面輸出，不足 6 張之頁面將自動保留空格維持版面一致。於瀏覽器列印視窗選擇「<strong>另存為 PDF</strong>」即可下載。
        </div>
        <div class="field">
          <label for="pdf-exp-title">簡報主標題</label>
          <input id="pdf-exp-title" class="input" value="${escapeHtml(flt.title)}" />
        </div>
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
          <div class="field">
            <label for="pdf-exp-fgroup">樓層範圍</label>
            <select id="pdf-exp-fgroup" class="select">
              <option value="ALL" ${flt.floorGroup === 'ALL' ? 'selected' : ''}>全部樓層</option>
              <option value="high" ${flt.floorGroup === 'high' ? 'selected' : ''}>RF / 19F–27F</option>
              <option value="mid" ${flt.floorGroup === 'mid' ? 'selected' : ''}>10F–18F</option>
              <option value="low" ${flt.floorGroup === 'low' ? 'selected' : ''}>1F–9F / 戶外</option>
              <option value="basement" ${flt.floorGroup === 'basement' ? 'selected' : ''}>B1F–B5F</option>
            </select>
          </div>
          <div class="field">
            <label for="pdf-exp-floor">指定單一樓層</label>
            <select id="pdf-exp-floor" class="select">
              <option value="ALL">全部樓層</option>
              ${floorOrder.map((f) => `<option value="${escapeHtml(f)}" ${flt.floor === f ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pdf-exp-area">區域</label>
            <select id="pdf-exp-area" class="select">
              <option value="ALL">全部區域 (含機房)</option>
              <option value="AB區" ${flt.area === 'AB區' ? 'selected' : ''}>AB區 (辦公/茶水)</option>
              <option value="MEP機房" ${flt.area === 'MEP機房' ? 'selected' : ''}>MEP機房 (標準層電/弱/空)</option>
              <option value="C區" ${flt.area === 'C區' ? 'selected' : ''}>C區 (廁所)</option>
              <option value="機房" ${flt.area === '機房' ? 'selected' : ''}>機房 (B1F~B5F / 專區)</option>
              ${standardAreas.map((a) => `<option value="${escapeHtml(a)}" ${flt.area === a ? 'selected' : ''}>僅看：${escapeHtml(a)}</option>`).join('')}
              ${basementAreas.map((a) => `<option value="${escapeHtml(a)}" ${flt.area === a ? 'selected' : ''}>僅看：${escapeHtml(a)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pdf-exp-light">狀態燈號</label>
            <select id="pdf-exp-light" class="select">
              <option value="ALL" ${flt.light === 'ALL' ? 'selected' : ''}>全部燈號</option>
              <option value="red" ${flt.light === 'red' ? 'selected' : ''}>🔴 紅燈卡關</option>
              <option value="amber" ${flt.light === 'amber' ? 'selected' : ''}>🟡 黃燈施工中</option>
              <option value="green" ${flt.light === 'green' ? 'selected' : ''}>🟢 綠燈完工</option>
              <option value="gray" ${flt.light === 'gray' ? 'selected' : ''}>⚪ 灰燈排程待進場</option>
            </select>
          </div>
        </div>
        <label style="display:inline-flex;align-items:center;gap:6px;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="pdf-exp-onlyimg" ${flt.onlyWithImg ? 'checked' : ''} /> 僅匯出已附照片項目
        </label>
        <div id="pdf-exp-summary" style="padding:10px 12px;border-radius:8px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-weight:700;"></div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="btn-pdf-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-pdf-go">🖨️ 產生 6 格橫式 PDF</button>
    `,
    onMount: () => {
      const updateSummary = () => {
        const list = getMatched();
        const pages = Math.max(1, Math.ceil(list.length / 6));
        const el = document.getElementById('pdf-exp-summary');
        if (el) {
          el.textContent = list.length
            ? `✅ 符合條件共 ${list.length} 張，將排版為 ${pages} 頁 A4 橫式簡報（每頁 6 格）`
            : '⚠️ 目前篩選條件無符合項目，請放寬篩選條件';
        }
      };
      updateSummary();

      document.getElementById('pdf-exp-title')?.addEventListener('input', (e) => { flt.title = e.target.value; });
      document.getElementById('pdf-exp-fgroup')?.addEventListener('change', (e) => {
        flt.floorGroup = e.target.value;
        if (flt.floorGroup !== 'ALL') {
          flt.floor = 'ALL';
          const flEl = document.getElementById('pdf-exp-floor');
          if (flEl) flEl.value = 'ALL';
        }
        updateSummary();
      });
      document.getElementById('pdf-exp-floor')?.addEventListener('change', (e) => {
        flt.floor = e.target.value;
        if (flt.floor !== 'ALL') {
          flt.floorGroup = 'ALL';
          const fgEl = document.getElementById('pdf-exp-fgroup');
          if (fgEl) fgEl.value = 'ALL';
        }
        updateSummary();
      });
      document.getElementById('pdf-exp-area')?.addEventListener('change', (e) => { flt.area = e.target.value; updateSummary(); });
      document.getElementById('pdf-exp-light')?.addEventListener('change', (e) => { flt.light = e.target.value; updateSummary(); });
      document.getElementById('pdf-exp-onlyimg')?.addEventListener('change', (e) => { flt.onlyWithImg = e.target.checked; updateSummary(); });
      document.getElementById('btn-pdf-cancel')?.addEventListener('click', closeModal);
      document.getElementById('btn-pdf-go')?.addEventListener('click', () => {
        const list = getMatched();
        if (!list.length) {
          toast('無符合條件的照片可匯出', 'warn');
          return;
        }
        closeModal();
        printSixPhotoPdfReport(list, flt.title);
      });
    }
  });
}

function getFilteredBoardRows(state) {
  return state.boardRows.filter((r) => {
    if (ui.filterFloor !== 'ALL' && r['樓層'] !== ui.filterFloor) return false;
    if (ui.filterZone !== 'ALL' && r['分區'] !== ui.filterZone) return false;
    if (ui.filterLight !== 'ALL' && getStatusLight(r['目前現況'], r) !== ui.filterLight) return false;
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
  const lightDetail = getStatusLightDetail(row['目前現況'], row);
  const light = lightDetail.light;
  const statusOptions = isBasement ? BASEMENT_STATUS_OPTIONS : getAreaStatusOptions(row['區域']);
  const adminUnlocked = state.settings.isAdminUnlocked;
  const photoSrc = ui.pendingPhotoBase64 || row['照片連結'] || '';

  return `
    <div class="card editor-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${escapeHtml(row['樓層'])} ${escapeHtml(row['區域'])}</h3>
          <div style="font-size:0.75rem;color:var(--text-muted);">${isBasement ? '地下室／機房設備區' : escapeHtml(row['分區'])} · ${escapeHtml(lightDetail.reason)}</div>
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
              <span>📅 核定時程（單→配→雙→批土→移交匯僑）</span>
              <span>${adminUnlocked ? '🔓 可編輯' : '🔒 鎖定中'}</span>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div class="field"><label>達欣單面板</label><input id="ed-s1" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['達欣單面板'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>洋基機電配管</label><input id="ed-s2" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['洋基機電配管'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>達欣雙面板</label><input id="ed-s3" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['達欣雙面板'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>達欣批土</label><input id="ed-s5" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['達欣批土'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>移交匯僑時間</label><input id="ed-s6" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['移交匯僑時間'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
              <div class="field"><label>達欣油漆 (備用)</label><input id="ed-s4" class="input mono" style="min-height:34px;font-size:0.8rem;" value="${escapeHtml(row['達欣油漆'] || '')}" ${adminUnlocked ? '' : 'readonly'}></div>
            </div>
            ${(() => {
              const bl = ORIGINAL_BOARD_BASELINE.find((x) => x['樓層'] === row['樓層'] && x['分區'] === row['分區'] && x['區域'] === row['區域']);
              if (!bl) return '';
              const changed = (bl['原_單面板'] !== (row['達欣單面板'] || '')) || (bl['原_機電配管'] !== (row['洋基機電配管'] || '')) || (bl['原_雙面板'] !== (row['達欣雙面板'] || ''));
              if (!changed) return '';
              return `<div style="margin-top:8px;padding:6px 8px;border-radius:6px;background:#fffbeb;border:1px solid #fcd34d;font-size:0.73rem;color:#92400e;">
                <strong>📜 原版留底佐證：</strong>單面板 ${escapeHtml(bl['原_單面板'] || '-')} ｜ 配管 ${escapeHtml(bl['原_機電配管'] || '-')} ｜ 雙面板 ${escapeHtml(bl['原_雙面板'] || '-')}（土建順延交付）
              </div>`;
            })()}
          </div>
        `}

        <div class="form-grid" style="grid-template-columns:1fr 1fr;">
          <div class="field">
            <label for="ed-status">目前現況狀態 ${adminUnlocked ? '（🔓 管理者模式）' : '（🔒 依序推進防呆）'}</label>
            <select id="ed-status" class="select">
              ${[...new Set([row['目前現況'], ...statusOptions].filter(Boolean))].map((st) => {
                const chk = canTransitionBoardStatus(row['目前現況'], st, adminUnlocked, isBasement ? '機房' : row['區域']);
                return `<option value="${escapeHtml(st)}" ${st === row['目前現況'] ? 'selected' : ''} ${chk.ok ? '' : 'disabled'}>${chk.ok ? '' : '🔒 '}${escapeHtml(st)}</option>`;
              }).join('')}
            </select>
          </div>
          <div class="field">
            <label for="ed-updater">填寫人姓名</label>
            <input id="ed-updater" class="input" value="${escapeHtml(state.settings.userName || row['更新者'] || '')}" placeholder="例：張瑋哲" />
          </div>
        </div>
        ${(() => {
          const stepOpts = isBasement ? BASEMENT_STATUS_OPTIONS.filter((x) => x !== '未移交') : getAreaStatusOptions(row['區域']);
          const curIdx = getBoardStepIndex(row['目前現況'], isBasement ? '機房' : row['區域']);
          const nextIdx = curIdx + 1;
          return `
            <div style="background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:8px 10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:0.75rem;font-weight:700;color:var(--brand-navy);">
                <span>✅ 施工步驟 Check List（必須一步一步完成，禁止跳步）</span>
                <span class="mono" style="color:var(--text-muted);">${Math.max(0, curIdx + 1)} / ${stepOpts.length}</span>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;" id="ed-step-checklist">
                ${stepOpts.map((st, idx) => {
                  const done = idx <= curIdx;
                  const isNext = idx === nextIdx;
                  const allowed = adminUnlocked || idx <= nextIdx;
                  const style = done
                    ? 'background:#dcfce7;border:1px solid #86efac;color:#166534;font-weight:700;'
                    : (isNext
                        ? 'background:#fef3c7;border:2px solid #f59e0b;color:#92400e;font-weight:800;'
                        : (allowed
                            ? 'background:#fff;border:1px solid var(--border);color:var(--text-primary);'
                            : 'background:#f1f5f9;border:1px solid #e2e8f0;color:#94a3b8;opacity:0.65;cursor:not-allowed;'));
                  return `<button type="button" class="btn btn-sm" data-step-pick="${escapeHtml(st)}" ${allowed ? '' : 'disabled'} style="min-height:26px;padding:2px 7px;font-size:0.71rem;${style}" title="${allowed ? '點擊選取此步驟' : '需先完成前一步驟才能點選'}">${done ? '✓ ' : (isNext ? '▶ ' : (allowed ? '' : '🔒 '))}${escapeHtml(st)}</button>`;
                }).join('')}
              </div>
            </div>
          `;
        })()}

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

function bindEditorEvents(container, state, row, isBasement, isModal = false) {
  const refreshEditorUi = () => {
    const latestState = getCurrentStateSafe();
    if (isModal) {
      const modalBody = document.querySelector('#active-modal-backdrop .modal-body');
      if (modalBody) {
        modalBody.innerHTML = renderEditorCardHtml(row, latestState, isBasement);
        bindEditorEvents(container, latestState, row, isBasement, true);
        return;
      }
    }
    renderBoard(container, latestState);
  };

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
      refreshEditorUi();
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
    refreshEditorUi();
  });

  document.querySelectorAll('#ed-step-checklist [data-step-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sel = document.getElementById('ed-status');
      if (sel) sel.value = btn.dataset.stepPick;
      document.querySelectorAll('#ed-step-checklist [data-step-pick]').forEach((b) => {
        b.style.outline = b === btn ? '2px solid var(--brand-ark)' : '';
      });
    });
  });

  document.getElementById('btn-save-board-cell')?.addEventListener('click', async () => {
    const status = document.getElementById('ed-status').value;
    const updater = document.getElementById('ed-updater').value.trim() || '現場人員';
    const note = document.getElementById('ed-note').value.trim();
    const nowStr = nowTimestamp();
    const adminUnlocked = state.settings.isAdminUnlocked;
    const stepChk = canTransitionBoardStatus(row['目前現況'], status, adminUnlocked, isBasement ? '機房' : row['區域']);
    if (!stepChk.ok) {
      toast(stepChk.reason, 'error', 4000);
      return;
    }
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
          達欣批土: document.getElementById('ed-s5')?.value.trim() ?? row['達欣批土'],
          移交匯僑時間: document.getElementById('ed-s6')?.value.trim() ?? row['移交匯僑時間'],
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

function getCurrentStateSafe() {
  return getState();
}

function buildBoardReportHtml(state) {
  const redRows = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'red');
  const amberRows = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'amber');
  const greenCount = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'green').length;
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
  const publicOnly = isPublicBoardOnly();
  const readOnly = !canEditFeature(state, 'boardEdit');
  if (isPhoneView() && (!ui.userPickedTab || ui.subTab === 'basement')) {
    ui.subTab = 'photos';
  }
  if (!ui.userToggledView) {
    ui.viewMode = isCompactView() ? 'cards' : 'matrix';
  }
  const total = state.boardRows.length || 1;
  const counts = { green: 0, amber: 0, red: 0, gray: 0 };
  state.boardRows.forEach((r) => {
    counts[getStatusLight(r['目前現況'], r)] += 1;
  });
  const mepPct = Math.round((state.boardRows.filter((r) => /已完工|待查驗|油漆/.test(r['目前現況'] || '')).length / total) * 100);
  const civilPct = Math.round((state.boardRows.filter((r) => /已完工|雙面板|油漆|機電配管中|待查驗/.test(r['目前現況'] || '')).length / total) * 100);

  const dynamicCols = buildDynamicBoardColumns(state.boardRows);
  const dynamicFloors = buildDynamicBoardFloors(state.boardRows);
  const zoneGroups = [];
  dynamicCols.forEach((c) => {
    const last = zoneGroups[zoneGroups.length - 1];
    if (last && last.zone === c.zone) last.span += 1;
    else zoneGroups.push({ zone: c.zone, groupClass: c.groupClass, span: 1 });
  });

  const filtered = getFilteredBoardRows(state);
  const cellMap = new Map();
  filtered.forEach((r) => cellMap.set(getCellKey(r), r));

  const visibleFloors = dynamicFloors.filter((fl) =>
    dynamicCols.some((col) => cellMap.has(`${fl}|${col.zone}|${col.area}`))
  );

  const selectedRow = state.boardRows.find((r) => getCellKey(r) === ui.selectedKey) || state.boardRows[0];
  const selectedBasementRow = state.basementRows.find((r) => `${r['樓層']}|${r['區域']}` === ui.selectedBasementKey) || state.basementRows[0];

  let tabContent = '';

  if (ui.subTab === 'matrix') {
    const cardsHtml = visibleFloors.length ? `
      <div class="floor-group-list">
        ${visibleFloors.map((fl) => {
          const flCells = dynamicCols.map((col) => cellMap.get(`${fl}|${col.zone}|${col.area}`)).filter(Boolean);
          const flRed = flCells.filter((c) => getStatusLight(c['目前現況'], c) === 'red').length;
          const flGreen = flCells.filter((c) => getStatusLight(c['目前現況'], c) === 'green').length;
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
                  const light = getStatusLight(cell['目前現況'], cell);
                  const selected = !readOnly && key === ui.selectedKey ? 'selected' : '';
                  const lightBadgeCls = getLightBadgeClass(light);
                  return `
                    <button type="button" class="zone-tile light-${light} ${selected}" data-cell-key="${escapeHtml(key)}">
                      <div class="zone-tile-name">
                        <span>${escapeHtml(cell['區域'])}</span>
                        ${cell['照片連結'] ? `<span style="font-size:0.72rem;">📷</span>` : ''}
                      </div>
                      <div><span class="pill ${lightBadgeCls}" style="font-size:0.68rem;padding:1px 6px;">${escapeHtml(cell['目前現況'] || '未設定')}</span></div>
                      <div style="font-size:0.7rem;color:var(--text-muted);" class="mono">${escapeHtml(cell['洋基機電配管'] || cell['達欣單面板'] || (readOnly ? '點擊檢視詳情' : '點擊更新現況'))}</div>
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
              ${zoneGroups.map((zg) => `<th colspan="${zg.span}" class="${zg.groupClass}">${escapeHtml(zg.zone)}</th>`).join('')}
            </tr>
            <tr>
              ${dynamicCols.map((c) => `<th class="${c.groupClass}">${escapeHtml(c.area)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${visibleFloors.length ? visibleFloors.map((fl) => `
              <tr>
                <td class="sticky-col">${escapeHtml(fl)}</td>
                ${dynamicCols.map((col) => {
                  const cell = cellMap.get(`${fl}|${col.zone}|${col.area}`);
                  if (!cell) return `<td style="background:#f8fafc;color:#cbd5e1;text-align:center;">—</td>`;
                  const key = getCellKey(cell);
                  const light = getStatusLight(cell['目前現況'], cell);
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
                        ${cell['達欣批土'] ? `<div>批：${escapeHtml(cell['達欣批土'])}</div>` : ''}
                        ${cell['移交匯僑時間'] ? `<div style="color:#0369a1;font-weight:700;">移：${escapeHtml(cell['移交匯僑時間'])}</div>` : ''}
                      </div>
                      ${cell['備註'] ? `<div class="cell-note-preview">${escapeHtml(cell['備註'])}</div>` : ''}
                      ${cell['照片連結'] ? `<div class="cell-photo-badge">📷 已附圖</div>` : ''}
                    </td>
                  `;
                }).join('')}
              </tr>
            `).join('') : `<tr><td colspan="${1 + dynamicCols.length}" style="text-align:center;padding:28px;color:var(--text-muted);">查無符合篩選條件的樓層區域</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    tabContent = `
      <div class="filter-toolbar">
        <div class="filter-row">
          <select id="flt-floor" class="select" aria-label="篩選樓層">
            <option value="ALL">樓層：全部 (${dynamicFloors.length} 層)</option>
            ${dynamicFloors.map((f) => `<option value="${escapeHtml(f)}" ${ui.filterFloor === f ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
          </select>
          <select id="flt-zone" class="select" aria-label="篩選分區">
            <option value="ALL">全部分區 (含機房)</option>
            ${zoneGroups.map((zg) => `<option value="${escapeHtml(zg.zone)}" ${ui.filterZone === zg.zone ? 'selected' : ''}>${escapeHtml(zg.zone)} (${zg.span}區)</option>`).join('')}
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
            <button type="button" class="btn btn-sm btn-navy" id="btn-board-pdf-export">📄 匯出 6格 PDF</button>
            <button type="button" class="btn btn-sm hide-mobile" id="btn-board-print">🖨 列印大表</button>
            ${(publicOnly || readOnly) ? '' : '<button type="button" class="btn btn-sm btn-primary" id="btn-board-email">📧 寄出異常摘要</button>'}
          </div>
        </div>
      </div>

      <div class="board-workspace">
        ${ui.viewMode === 'cards' ? cardsHtml : matrixTableHtml}
        ${readOnly ? '' : `
          <div id="board-desktop-editor" class="board-side-editor">
            ${renderEditorCardHtml(selectedRow, state, false)}
          </div>
        `}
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
                    const light = getStatusLight(b['目前現況'], b);
                    const isSel = !readOnly && key === ui.selectedBasementKey;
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
                const light = getStatusLight(b['目前現況'], b);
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
        ${readOnly ? '' : `
          <div id="basement-desktop-editor" class="board-side-editor">
            ${renderEditorCardHtml(selectedBasementRow, state, true)}
          </div>
        `}
      </div>
    `;
  } else if (ui.subTab === 'photos') {
    const photoAllItems = [
      ...state.boardRows.map((r) => ({ ...r, _isBasement: false })),
      ...state.basementRows.map((b) => ({ ...b, _isBasement: true }))
    ];
    const floorOrder = Array.from(new Set([
      'RF',
      ...BOARD_FLOORS,
      'B1F', 'B2F', 'B3F', 'B4F', 'B5F',
      ...photoAllItems.map((p) => p['樓層']).filter(Boolean)
    ])).filter((fl) => photoAllItems.some((p) => p['樓層'] === fl));

    const standardZones = Array.from(new Set(state.boardRows.map((r) => r['分區']).filter(Boolean)));
    const extraZones = standardZones.filter((z) => !['AB區', 'MEP機房', 'C區'].includes(z));
    const standardAreas = Array.from(new Set([
      ...dynamicCols.map((c) => c.area),
      ...state.boardRows.map((r) => r['區域']).filter(Boolean)
    ]));
    const basementAreas = Array.from(new Set(
      state.basementRows.map((b) => b['區域']).filter((a) => a && !standardAreas.includes(a))
    ));

    const filterPhotoBase = (requireImg) => photoAllItems.filter((p) => {
      if (requireImg && !p['照片連結']) return false;
      if (ui.photoFloor !== 'ALL') {
        if (p['樓層'] !== ui.photoFloor) return false;
      } else if (!matchPhotoFloorGroup(p['樓層'], ui.photoFloorGroup)) {
        return false;
      }
      if (!matchPhotoArea(p, ui.photoArea)) return false;
      if (ui.photoSearch) {
        const q = ui.photoSearch.toLowerCase();
        const hay = `${p['樓層']} ${p['分區'] || ''} ${p['區域']} ${p['目前現況']} ${p['達欣單面板'] || ''} ${p['洋基機電配管'] || ''} ${p['達欣雙面板'] || ''} ${p['達欣批土'] || ''} ${p['移交匯僑時間'] || ''} ${p['達欣油漆'] || ''} ${p['土建移交時間'] || ''} ${p['備註'] || ''} ${p['更新者'] || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    let preLightItems = filterPhotoBase(ui.photoOnlyWithImg);
    if (ui.photoOnlyWithImg && preLightItems.length === 0 && (ui.photoArea !== 'ALL' || ui.photoFloor !== 'ALL' || ui.photoSearch)) {
      preLightItems = filterPhotoBase(false);
    }

    const pCounts = { red: 0, amber: 0, green: 0, gray: 0 };
    preLightItems.forEach((p) => { pCounts[getStatusLight(p['目前現況'], p)] += 1; });

    var photoFilteredItems = preLightItems.filter((p) =>
      ui.photoLight === 'ALL' || getStatusLight(p['目前現況'], p) === ui.photoLight
    );
    const withImgCount = photoFilteredItems.filter((p) => p['照片連結']).length;
    const isDirtyFilter = ui.photoFloorGroup !== 'ALL' || ui.photoFloor !== 'ALL' || ui.photoArea !== 'ALL' || ui.photoLight !== 'ALL' || Boolean(ui.photoSearch) || !ui.photoOnlyWithImg;

    tabContent = `
      <div class="filter-toolbar">
        <div class="chips-row scroll-strip">
          <span style="font-size:0.76rem;color:var(--text-muted);font-weight:700;flex-shrink:0;">樓層範圍：</span>
          ${[
            { id: 'ALL', label: '全部樓層' },
            { id: 'high', label: 'RF / 19F–27F' },
            { id: 'mid', label: '10F–18F' },
            { id: 'low', label: '1F–9F / 戶外' },
            { id: 'basement', label: 'B1F–B5F' }
          ].map((g) => `
            <button type="button" class="chip-btn ${ui.photoFloor === 'ALL' && ui.photoFloorGroup === g.id ? 'active' : ''}" data-photo-fgroup="${g.id}">${g.label}</button>
          `).join('')}
        </div>

        <div class="filter-row">
          <select id="photo-flt-floor" class="select" aria-label="照片牆篩選樓層">
            <option value="ALL">樓層：全部 (${floorOrder.length} 層)</option>
            ${floorOrder.map((fl) => `<option value="${escapeHtml(fl)}" ${ui.photoFloor === fl ? 'selected' : ''}>${escapeHtml(fl)}</option>`).join('')}
          </select>

          <select id="photo-flt-area" class="select" aria-label="照片牆篩選區域">
            <option value="ALL">全部區域 (含機房)</option>
            <option value="AB區" ${ui.photoArea === 'AB區' ? 'selected' : ''}>AB區 (辦公/茶水)</option>
            <option value="MEP機房" ${ui.photoArea === 'MEP機房' ? 'selected' : ''}>MEP機房 (標準層電/弱/空)</option>
            <option value="C區" ${ui.photoArea === 'C區' ? 'selected' : ''}>C區 (廁所)</option>
            ${extraZones.map((z) => `<option value="ZONE:${escapeHtml(z)}" ${ui.photoArea === `ZONE:${z}` ? 'selected' : ''}>${escapeHtml(z)} (新增分區)</option>`).join('')}
            <option value="機房" ${ui.photoArea === '機房' ? 'selected' : ''}>機房 (B1F~B5F / 13F機房 / RF / 1F油槽)</option>
            <optgroup label="標準層分項區域">
              ${standardAreas.map((a) => `<option value="${escapeHtml(a)}" ${ui.photoArea === a ? 'selected' : ''}>僅看：${escapeHtml(a)}</option>`).join('')}
            </optgroup>
            <optgroup label="地下室／專區機房">
              ${basementAreas.map((a) => `<option value="${escapeHtml(a)}" ${ui.photoArea === a ? 'selected' : ''}>僅看：${escapeHtml(a)}</option>`).join('')}
            </optgroup>
          </select>

          <select id="photo-flt-light" class="select" aria-label="照片牆篩選燈號">
            <option value="ALL">全部燈號</option>
            <option value="red" ${ui.photoLight === 'red' ? 'selected' : ''}>🔴 紅燈卡關 (${pCounts.red})</option>
            <option value="amber" ${ui.photoLight === 'amber' ? 'selected' : ''}>🟡 黃燈施工中 (${pCounts.amber})</option>
            <option value="green" ${ui.photoLight === 'green' ? 'selected' : ''}>🟢 綠燈完工 (${pCounts.green})</option>
            <option value="gray" ${ui.photoLight === 'gray' ? 'selected' : ''}>⚪ 灰燈排程待進場 (${pCounts.gray})</option>
          </select>

          <input id="photo-flt-search" class="input" style="min-width:190px;flex:1;" placeholder="搜尋樓層、區域、時程、備註..." value="${escapeHtml(ui.photoSearch)}" />

          <label style="display:inline-flex;align-items:center;gap:5px;font-size:0.84rem;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="photo-flt-only" ${ui.photoOnlyWithImg ? 'checked' : ''} /> 僅看已附圖
          </label>
        </div>

        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row scroll-strip">
            <span class="pill pill-dark" id="photo-count-pill">顯示 ${photoFilteredItems.length} 筆｜📷 ${withImgCount} 張照片</span>
            <button type="button" class="pill pill-red" data-photo-light="red" style="cursor:pointer;${ui.photoLight === 'red' ? 'outline:2px solid var(--status-red);' : ''}">🔴 ${pCounts.red}</button>
            <button type="button" class="pill pill-amber" data-photo-light="amber" style="cursor:pointer;${ui.photoLight === 'amber' ? 'outline:2px solid var(--status-amber);' : ''}">🟡 ${pCounts.amber}</button>
            <button type="button" class="pill pill-green" data-photo-light="green" style="cursor:pointer;${ui.photoLight === 'green' ? 'outline:2px solid var(--status-green);' : ''}">🟢 ${pCounts.green}</button>
            <button type="button" class="pill pill-gray" data-photo-light="gray" style="cursor:pointer;${ui.photoLight === 'gray' ? 'outline:2px solid var(--status-gray);' : ''}">⚪ ${pCounts.gray}</button>
          </div>
          <div class="chips-row">
            ${(!readOnly && !publicOnly) ? `<button type="button" class="btn btn-sm btn-primary" id="btn-photo-batch-ai">📷 AI 批次上傳 (≤20張)</button>` : ''}
            <button type="button" class="btn btn-sm btn-navy" id="btn-photo-pdf-export">📄 匯出 6格 PDF</button>
            ${isDirtyFilter ? `<button type="button" class="btn btn-sm" id="btn-photo-reset">↺ 重設篩選</button>` : ''}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">📷 現場照片牆（顯示 ${photoFilteredItems.length} 筆／含照片 ${withImgCount} 張）</h3>
          <span style="font-size:0.78rem;color:var(--text-muted);">${readOnly ? '點擊圖片放大檢視現場實況（外部唯讀模式）' : '點擊圖片放大檢視 · 點擊「✎ 編輯」可原地更新狀態／備註／拍照'}</span>
        </div>
        <div class="card-body">
          ${photoFilteredItems.length ? `
            <div class="photo-wall-grid">
              ${photoFilteredItems.map((p, idx) => {
                const lightDetail = getStatusLightDetail(p['目前現況'], p);
                const light = lightDetail.light;
                const hasImg = Boolean(p['照片連結']);
                const schedHtml = p._isBasement
                  ? `土建移交：${escapeHtml(p['土建移交時間'] || '-')}`
                  : `單：${escapeHtml(p['達欣單面板'] || '-')} ｜ 配：${escapeHtml(p['洋基機電配管'] || '-')}<br>雙：${escapeHtml(p['達欣雙面板'] || '-')} ｜ 批土：${escapeHtml(p['達欣批土'] || '-')} ｜ 匯僑：${escapeHtml(p['移交匯僑時間'] || '-')}`;
                return `
                  <article class="p-card light-${light}">
                    <div class="p-img-box ${hasImg ? '' : 'no-photo'}" data-photo-zoom="${idx}" title="${hasImg ? '點擊放大照片與詳情' : (readOnly ? '點擊檢視詳情' : '尚無照片，點擊立即拍照上傳')}">
                      ${hasImg
                        ? `<img src="${escapeHtml(p['照片連結'])}" referrerpolicy="no-referrer" loading="lazy" alt="${escapeHtml(p['樓層'] + ' ' + p['區域'])}" /><span class="p-img-zoom-tag">🔍 放大</span>`
                        : `<span>${readOnly ? '📷 尚無現場照片' : '📷 尚無現場照片（點擊拍照上傳）'}</span>`}
                    </div>
                    <div class="p-body">
                      <div class="p-head">
                        <span>${escapeHtml(p['樓層'])} ${escapeHtml(p['區域'])}</span>
                        <span class="pill ${getLightBadgeClass(light)}" style="font-size:0.72rem;padding:2px 8px;" title="${escapeHtml(lightDetail.reason)}">${escapeHtml(p['目前現況'] || '未設定')}</span>
                      </div>
                      <div class="p-sched">${schedHtml}</div>
                      <div class="p-note-box"><strong>備註事項：</strong>${escapeHtml(p['備註'] || '尚無紀錄')}</div>
                      <div class="p-foot">
                        <span>${escapeHtml(p['更新時間'] || '—')}${p['更新者'] ? ' · ' + escapeHtml(p['更新者']) : ''}</span>
                        ${readOnly ? '' : `<button type="button" class="btn btn-sm" style="min-height:28px;padding:2px 9px;font-size:0.75rem;" data-photo-edit="${idx}">✎ 編輯</button>`}
                      </div>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          ` : `
            <div style="text-align:center;padding:34px 16px;color:var(--text-muted);">
              <div style="font-size:1.8rem;margin-bottom:6px;">📷</div>
              <div>查無符合目前樓層／區域篩選條件的照片紀錄。</div>
              ${isDirtyFilter ? `<button type="button" class="btn btn-sm btn-primary" id="btn-photo-empty-reset" style="margin-top:10px;">↺ 顯示全部照片</button>` : ''}
            </div>
          `}
        </div>
      </div>
    `;
  } else if (ui.subTab === 'cable') {
    tabContent = `<div id="board-cable-host"></div>`;
  } else if (ui.subTab === 'progress') {
    tabContent = `<div id="board-progress-host"></div>`;
  } else if (ui.subTab === 'steps') {
    tabContent = `<div id="board-steps-host"></div>`;
  } else if (ui.subTab === 'pressure') {
    tabContent = `<div id="board-pressure-host"></div>`;
  } else if (ui.subTab === 'baseline') {
    const blFloors = Array.from(new Set(ORIGINAL_BOARD_BASELINE.map((b) => b['樓層'])));
    const mergedBl = ORIGINAL_BOARD_BASELINE.map((b) => {
      const cur = state.boardRows.find((r) => r['樓層'] === b['樓層'] && r['分區'] === b['分區'] && r['區域'] === b['區域']) || {};
      const s1Changed = (b['原_單面板'] || '') !== (cur['達欣單面板'] || '');
      const s2Changed = (b['原_機電配管'] || '') !== (cur['洋基機電配管'] || '');
      const s3Changed = (b['原_雙面板'] || '') !== (cur['達欣雙面板'] || '');
      const hasDiff = s1Changed || s2Changed || s3Changed;
      return { ...b, cur, s1Changed, s2Changed, s3Changed, hasDiff };
    });
    const shownBl = mergedBl.filter((x) => {
      if (ui.baselineFloor !== 'ALL' && x['樓層'] !== ui.baselineFloor) return false;
      if (ui.baselineOnlyDiff && !x.hasDiff) return false;
      return true;
    });
    const diffCount = mergedBl.filter((x) => x.hasDiff).length;

    tabContent = `
      <div class="card" style="margin-bottom:12px;border-left:4px solid #b45309;background:#fffbeb;">
        <div class="card-header" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h3 class="card-title" style="color:#92400e;">📜 原版時程留底對照表（土建延遲交付／配管順延工程佐證）</h3>
            <div style="font-size:0.78rem;color:#78350f;margin-top:2px;">
              留底基準日：${escapeHtml(ORIGINAL_BOARD_BASELINE_META.snapshotDate)} ｜ ${escapeHtml(ORIGINAL_BOARD_BASELINE_META.note)}（共 ${diffCount} 筆時程有順延異動，原版欄位唯讀鎖定不可覆寫）。
            </div>
          </div>
          <div class="chips-row">
            <select id="bl-flt-floor" class="select" style="min-width:120px;">
              <option value="ALL">全部樓層 (${blFloors.length})</option>
              ${blFloors.map((fl) => `<option value="${escapeHtml(fl)}" ${ui.baselineFloor === fl ? 'selected' : ''}>${escapeHtml(fl)}</option>`).join('')}
            </select>
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:0.82rem;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="bl-only-diff" ${ui.baselineOnlyDiff ? 'checked' : ''} /> 僅看有順延異動 (${diffCount})
            </label>
            <button type="button" class="btn btn-sm btn-primary" id="btn-bl-export-xlsx">📊 匯出延遲證據對照表 (.xlsx)</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="table-scroll-wrap" style="max-height:580px;">
          <table class="data-table" style="font-size:0.76rem;">
            <thead style="position:sticky;top:0;z-index:2;background:#1e293b;color:#fff;">
              <tr>
                <th>樓層</th>
                <th>分區／區域</th>
                <th>原版 單面板</th>
                <th>新版 單面板</th>
                <th>原版 機電配管</th>
                <th>新版 機電配管</th>
                <th>原版 雙面板</th>
                <th>新版 雙面板</th>
                <th>新版 批土</th>
                <th>移交匯僑時間</th>
                <th>異動摘要</th>
              </tr>
            </thead>
            <tbody>
              ${shownBl.length ? shownBl.map((x) => `
                <tr>
                  <td class="mono" style="font-weight:800;">${escapeHtml(x['樓層'])}</td>
                  <td>${escapeHtml(x['分區'])} · ${escapeHtml(x['區域'])}</td>
                  <td class="mono" style="color:var(--text-muted);">${escapeHtml(x['原_單面板'] || '—')}</td>
                  <td class="mono" style="${x.s1Changed ? 'background:#fef3c7;color:#92400e;font-weight:700;' : ''}">${escapeHtml(x.cur['達欣單面板'] || '—')}</td>
                  <td class="mono" style="color:var(--text-muted);">${escapeHtml(x['原_機電配管'] || '—')}</td>
                  <td class="mono" style="${x.s2Changed ? 'background:#fee2e2;color:#991b1b;font-weight:800;' : ''}">${escapeHtml(x.cur['洋基機電配管'] || '—')}</td>
                  <td class="mono" style="color:var(--text-muted);">${escapeHtml(x['原_雙面板'] || '—')}</td>
                  <td class="mono" style="${x.s3Changed ? 'background:#fef3c7;color:#92400e;font-weight:700;' : ''}">${escapeHtml(x.cur['達欣雙面板'] || '—')}</td>
                  <td class="mono">${escapeHtml(x.cur['達欣批土'] || '—')}</td>
                  <td class="mono" style="color:#0369a1;font-weight:700;">${escapeHtml(x.cur['移交匯僑時間'] || '—')}</td>
                  <td>${x.s2Changed ? '<span class="pill pill-red">土建順延致配管延後</span>' : (x.hasDiff ? '<span class="pill pill-amber">土建排程順延</span>' : '<span class="pill pill-gray">未異動</span>')}</td>
                </tr>
              `).join('') : '<tr><td colspan="11" style="text-align:center;padding:24px;color:var(--text-muted);">無符合條件之留底紀錄</td></tr>'}
            </tbody>
          </table>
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

  const tabsMarkup = publicOnly
    ? `
      <button type="button" class="tab-btn ${ui.subTab === 'photos' ? 'active' : ''}" data-subtab="photos">📷 照片牆</button>
      <button type="button" class="tab-btn ${ui.subTab === 'history' ? 'active' : ''}" data-subtab="history">🕒 歷史異動</button>
    `
    : `
      <button type="button" class="tab-btn ${ui.subTab === 'photos' ? 'active' : ''}" data-subtab="photos">📷 照片牆</button>
      <button type="button" class="tab-btn ${ui.subTab === 'steps' ? 'active' : ''}" data-subtab="steps">🪜 裝修介面控管表</button>
      <button type="button" class="tab-btn ${ui.subTab === 'progress' ? 'active' : ''}" data-subtab="progress">📊 項目工程進度表</button>
      <button type="button" class="tab-btn ${ui.subTab === 'pressure' ? 'active' : ''}" data-subtab="pressure">🧪 管路試壓進度表</button>
      <button type="button" class="tab-btn ${ui.subTab === 'cable' ? 'active' : ''}" data-subtab="cable">⚡ 電力-Cable list</button>
      <button type="button" class="tab-btn ${ui.subTab === 'baseline' ? 'active' : ''}" data-subtab="baseline">📜 原版留底(證據)</button>
      <button type="button" class="tab-btn ${ui.subTab === 'history' ? 'active' : ''}" data-subtab="history">🕒 歷史異動</button>
    `;

  container.innerHTML = `
    <div class="tabs-bar">
      ${tabsMarkup}
    </div>
    ${tabContent}
  `;

  container.querySelectorAll('[data-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.subTab = btn.dataset.subtab;
      ui.userPickedTab = true;
      ui.pendingPhotoBase64 = '';
      renderBoard(container, state);
    });
  });

  if (ui.subTab === 'cable') {
    renderCableListTab(document.getElementById('board-cable-host'), state, () => renderBoard(container, getState()));
    return;
  }

  if (ui.subTab === 'progress') {
    renderProjectProgressTab(document.getElementById('board-progress-host'), state, ({ floor, system, subSystem }) => {
      openSpecsCheckFilter({ floor, system, subSystem });
      navigate('/specs');
    });
    return;
  }

  if (ui.subTab === 'steps') {
    const host = document.getElementById('board-steps-host');
    if (host) {
      renderFloorStepMatrixTab(host, state, (row) => {
        const isBase = Boolean(row._isBasement);
        if (canEditFeature(state, 'boardEdit')) {
          openPhotoItemEditorModal(container, state, { ...row, _isBasement: isBase });
        } else {
          openReadOnlyDetailModal(row, isBase);
        }
      });
    }
    return;
  }

  if (ui.subTab === 'pressure') {
    renderPipePressureTab(document.getElementById('board-pressure-host'), state, () => renderBoard(container, getState()));
    return;
  }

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
        ['樓層', '分區', '區域', '目前現況', '達欣單面板', '洋基機電配管', '達欣雙面板', '達欣批土', '移交匯僑時間', '達欣油漆', '備註', '更新時間', '更新者'],
        ...filtered.map((r) => [
          r['樓層'], r['分區'], r['區域'], r['目前現況'], r['達欣單面板'], r['洋基機電配管'],
          r['達欣雙面板'], r['達欣批土'] || '', r['移交匯僑時間'] || '', r['達欣油漆'], r['備註'], r['更新時間'], r['更新者']
        ])
      ];
      exportWorkbook([{ name: '紅黃綠燈看板', rows }], `台北富邦Y2225701_工地現況看板_${new Date().toISOString().slice(0, 10)}.xlsx`);
    });

    document.getElementById('btn-board-pdf-export')?.addEventListener('click', () => openPhotoPdfExportModal(state));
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
        if (readOnly) {
          if (targetRow) openReadOnlyDetailModal(targetRow, false);
          return;
        }
        if (usesModalEditor() && targetRow) {
          openModal({
            title: `編輯 ${targetRow['樓層']} ${targetRow['區域']}`,
            bodyHtml: renderEditorCardHtml(targetRow, state, false),
            onMount: () => bindEditorEvents(container, state, targetRow, false, true)
          });
        } else {
          renderBoard(container, state);
        }
      });
    });

    if (!readOnly && !usesModalEditor()) {
      bindEditorEvents(container, state, selectedRow, false, false);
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
        if (readOnly) {
          if (targetRow) openReadOnlyDetailModal(targetRow, true);
          return;
        }
        if (usesModalEditor() && targetRow) {
          openModal({
            title: `編輯 ${targetRow['樓層']} ${targetRow['區域']}`,
            bodyHtml: renderEditorCardHtml(targetRow, state, true),
            onMount: () => bindEditorEvents(container, state, targetRow, true, true)
          });
        } else {
          renderBoard(container, state);
        }
      });
    });
    if (!readOnly && !usesModalEditor()) {
      bindEditorEvents(container, state, selectedBasementRow, true, false);
    }
  } else if (ui.subTab === 'baseline') {
    document.getElementById('bl-flt-floor')?.addEventListener('change', (e) => {
      ui.baselineFloor = e.target.value;
      renderBoard(container, state);
    });
    document.getElementById('bl-only-diff')?.addEventListener('change', (e) => {
      ui.baselineOnlyDiff = e.target.checked;
      renderBoard(container, state);
    });
    document.getElementById('btn-bl-export-xlsx')?.addEventListener('click', () => {
      const rows = [
        ['樓層', '分區', '區域', '原版_單面板', '新版_單面板', '原版_機電配管', '新版_機電配管', '原版_雙面板', '新版_雙面板', '新版_批土', '移交匯僑時間', '異動說明'],
        ...ORIGINAL_BOARD_BASELINE.map((b) => {
          const cur = state.boardRows.find((r) => r['樓層'] === b['樓層'] && r['分區'] === b['分區'] && r['區域'] === b['區域']) || {};
          const s2Changed = (b['原_機電配管'] || '') !== (cur['洋基機電配管'] || '');
          const s1Changed = (b['原_單面板'] || '') !== (cur['達欣單面板'] || '');
          const s3Changed = (b['原_雙面板'] || '') !== (cur['達欣雙面板'] || '');
          const note = s2Changed ? '土建延遲交付致機電配管順延' : ((s1Changed || s3Changed) ? '土建排程順延' : '無異動');
          return [
            b['樓層'], b['分區'], b['區域'],
            b['原_單面板'], cur['達欣單面板'] || '',
            b['原_機電配管'], cur['洋基機電配管'] || '',
            b['原_雙面板'], cur['達欣雙面板'] || '',
            cur['達欣批土'] || '', cur['移交匯僑時間'] || '', note
          ];
        })
      ];
      exportWorkbook([{ name: '原版vs新版延遲證據', rows }], `台北富邦Y2225701_原版時程留底延遲證據_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast('已匯出「原版時程留底延遲證據 (.xlsx)」', 'success');
    });
  } else if (ui.subTab === 'photos') {
    const resetPhotoFilters = () => {
      ui.photoFloorGroup = 'ALL';
      ui.photoFloor = 'ALL';
      ui.photoArea = 'ALL';
      ui.photoLight = 'ALL';
      ui.photoSearch = '';
      ui.photoOnlyWithImg = true;
      renderBoard(container, state);
    };

    container.querySelectorAll('[data-photo-fgroup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.photoFloorGroup = btn.dataset.photoFgroup;
        ui.photoFloor = 'ALL';
        renderBoard(container, state);
      });
    });

    document.getElementById('photo-flt-floor')?.addEventListener('change', (e) => {
      ui.photoFloor = e.target.value;
      if (ui.photoFloor !== 'ALL') ui.photoFloorGroup = 'ALL';
      renderBoard(container, state);
    });
    document.getElementById('photo-flt-area')?.addEventListener('change', (e) => {
      ui.photoArea = e.target.value;
      renderBoard(container, state);
    });
    document.getElementById('photo-flt-light')?.addEventListener('change', (e) => {
      ui.photoLight = e.target.value;
      renderBoard(container, state);
    });
    document.getElementById('photo-flt-only')?.addEventListener('change', (e) => {
      ui.photoOnlyWithImg = e.target.checked;
      renderBoard(container, state);
    });
    document.getElementById('photo-flt-search')?.addEventListener('input', (e) => {
      const pos = e.target.selectionStart ?? e.target.value.length;
      ui.photoSearch = e.target.value;
      renderBoard(container, state);
      const nextInp = document.getElementById('photo-flt-search');
      if (nextInp) {
        nextInp.focus();
        try { nextInp.setSelectionRange(pos, pos); } catch (_) {}
      }
    });

    container.querySelectorAll('[data-photo-light]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.photoLight;
        ui.photoLight = ui.photoLight === next ? 'ALL' : next;
        renderBoard(container, state);
      });
    });

    document.getElementById('btn-photo-batch-ai')?.addEventListener('click', () => openBatchPhotoAiModal(container, state));
    document.getElementById('btn-photo-pdf-export')?.addEventListener('click', () => openPhotoPdfExportModal(state));
    document.getElementById('btn-photo-reset')?.addEventListener('click', resetPhotoFilters);
    document.getElementById('btn-photo-empty-reset')?.addEventListener('click', resetPhotoFilters);

    container.querySelectorAll('[data-photo-zoom]').forEach((box) => {
      box.addEventListener('click', () => {
        const idx = Number(box.dataset.photoZoom);
        const item = photoFilteredItems?.[idx];
        if (item) openPhotoLightboxModal(container, state, item);
      });
    });

    container.querySelectorAll('[data-photo-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.photoEdit);
        const item = photoFilteredItems?.[idx];
        if (item) openPhotoItemEditorModal(container, state, item);
      });
    });
  }
}

function openBatchPhotoAiModal(container, state) {
  if (isPublicBoardOnly()) {
    toast('此功能僅限洋基內部版授權同仁使用', 'warning');
    return;
  }
  const allRows = [
    ...(state.boardRows || []).map((r) => ({ ...r, _isBasement: false })),
    ...(state.basementRows || []).map((b) => ({ ...b, _isBasement: true }))
  ];
  const floorList = Array.from(new Set(allRows.map((r) => r['樓層']).filter(Boolean)));
  const areaList = Array.from(new Set(allRows.map((r) => r['區域']).filter(Boolean)));
  const allRowOptions = allRows.map((r) => ({
    key: `${r['樓層']}|${r['區域']}`,
    label: `${r['樓層']} — ${r['區域']}`
  }));

  let operator = getSavedBatchOperator();
  let modelId = 'gemini-3.1-flash-lite';
  const batchMode = state?.settings?.batchPhotoMode === 'gemini_api' ? 'gemini_api' : 'free_ocr';
  let results = [];
  let showOnlyRemaining = true;
  let running = false;
  let importing = false;

  const renderModalBody = () => {
    const isAuth = isAuthorizedBatchUser(operator, state);
    const matched = results.filter((r) => r.match.status === 'matched' || r.selectedKey);
    const ambiguous = results.filter((r) => r.match.status === 'ambiguous' && !r.selectedKey);
    const failed = results.filter((r) => r.match.status === 'failed' && !r.selectedKey);
    const remaining = results.filter((r) => !r.selectedKey && r.match.status !== 'matched');
    const sumIn = results.reduce((a, r) => a + (r.inputTokens || 0), 0);
    const sumOut = results.reduce((a, r) => a + (r.outputTokens || 0), 0);
    const sumTwd = results.reduce((a, r) => a + (r.twd || 0), 0);
    const importTargets = results.filter((r) => r.checked && (r.selectedKey || r.match.rowKey));
    const displayRows = results
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => (!showOnlyRemaining || (!r.selectedKey && r.match.status !== 'matched')));

    const host = document.getElementById('batch-ai-body');
    if (!host) return;

    host.innerHTML = `
      <div style="display:grid;gap:10px;">
        <div style="padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
            <span style="font-weight:800;font-size:0.86rem;color:var(--brand-navy);">1️⃣ 同仁身分驗證（請自行輸入您的姓名）</span>
            <span class="pill ${batchMode === 'free_ocr' ? 'pill-green' : 'pill-blue'}" style="font-size:0.72rem;">
              ${batchMode === 'free_ocr' ? '🆓→⚡ 免費 OCR 優先，失敗自動轉 Gemini' : '⚡ 方案 3：全走雲端 Gemini API'}
            </span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="batch-op-input" class="input" style="max-width:200px;" placeholder="請輸入您的中文姓名" value="${escapeHtml(operator)}" autocomplete="off" />
            <button type="button" class="btn btn-sm btn-navy" id="btn-batch-verify-op">🔍 驗證身分</button>
            <span class="pill ${isAuth ? 'pill-green' : 'pill-red'}" id="batch-op-status">
              ${isAuth ? '🟢 驗證通過，可上傳' : (operator ? '🔒 非授權名單，無法使用' : '🔒 請輸入授權同仁姓名')}
            </span>
          </div>
          <div style="font-size:0.73rem;color:var(--text-muted);margin-top:5px;">
            ${batchMode === 'free_ocr'
              ? '🆓 優先用<strong>免費本機 OCR（NT$ 0）</strong>辨識；<strong>失敗或區域模糊時自動呼叫後端 Gemini 補辨識</strong>（金鑰隱藏於後端，同仁免填 Key）。'
              : '🔐 金鑰已保護於後端安全通道（同仁免填 API Key、金鑰永不顯示或外洩）；可於「主系統設置」切回智慧混合模式。'}
          </div>
        </div>

        <div style="padding:10px 12px;border-radius:10px;background:#ecfdf5;border:1.5px dashed #10b981;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div>
              <div style="font-weight:800;font-size:0.88rem;color:#065f46;">2️⃣ 選擇現場照片（一次最多 ${batchMode === 'free_ocr' ? 30 : MAX_BATCH_PHOTOS} 張）</div>
              <div style="font-size:0.75rem;color:#047857;">系統自動<strong>裁切底部完整區域</strong>（左下／右下角浮水印皆支援，如 <code>#B1F排氣機房</code>）；成功項目將自動收合，只留下待確認照片。</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              ${batchMode === 'gemini_api' ? `
                <select id="batch-model-sel" class="select" style="min-width:190px;font-size:0.78rem;">
                  ${Object.values(OCR_MODEL_PRICING).map((m) => `<option value="${m.id}" ${modelId === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
                </select>
              ` : ''}
              <label class="btn btn-primary" style="cursor:${isAuth && !running ? 'pointer' : 'not-allowed'};opacity:${isAuth && !running ? '1' : '0.5'};">
                📷 選取照片並自動辨識
                <input id="batch-file-input" type="file" accept="image/*" multiple style="display:none;" ${isAuth && !running ? '' : 'disabled'} />
              </label>
            </div>
          </div>
          <div id="batch-progress-bar" style="margin-top:8px;font-size:0.8rem;font-weight:700;color:#065f46;"></div>
        </div>

        ${results.length ? `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 12px;border-radius:8px;background:#fffbeb;border:1px solid #f59e0b;">
            <div class="chips-row" style="font-size:0.8rem;flex-wrap:wrap;">
              <span class="pill pill-green">🟢 已配對 ${matched.length}（準備匯入）</span>
              <span class="pill pill-amber">🟡 需確認 ${ambiguous.length}</span>
              <span class="pill pill-red">🔴 失敗 ${failed.length}</span>
              <span class="mono" style="font-weight:700;color:#92400e;">${sumTwd > 0 ? `Token：入 ${sumIn.toLocaleString()} / 出 ${sumOut.toLocaleString()} ｜ 費用：NT$ ${sumTwd.toFixed(4)}` : '費用：NT$ 0（全數免費 OCR 完成）'}</span>
            </div>
            <div class="chips-row" style="flex-wrap:wrap;">
              ${matched.length > 0 ? `
                <button type="button" class="btn btn-sm ${showOnlyRemaining ? 'btn-navy' : ''}" id="btn-batch-toggle-rem">
                  ${showOnlyRemaining ? `👁️ 顯示全部 (${results.length})` : `🔍 僅看剩餘待確認 (${remaining.length})`}
                </button>
              ` : ''}
              ${remaining.length > 0 ? `
                <button type="button" class="btn btn-sm btn-primary" id="btn-batch-gemini-task">📋 複製方案 2（Gemini 任務）</button>
                <button type="button" class="btn btn-sm" id="btn-batch-copy-fail">📋 複製失敗回報</button>
              ` : ''}
            </div>
          </div>

          <div style="max-height:320px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;">
            <table class="data-table" style="font-size:0.78rem;width:100%;">
              <thead>
                <tr>
                  <th style="width:32px;">匯入</th>
                  <th style="width:76px;">浮水印預覽</th>
                  <th>辨識文字／結果</th>
                  <th style="min-width:190px;">對應看板位置（可改選）</th>
                  <th style="width:92px;">模式 / 費用</th>
                </tr>
              </thead>
              <tbody>
                ${displayRows.length ? displayRows.map(({ r, i }) => {
                  const chosen = r.selectedKey || r.match.rowKey || '';
                  const badgeCls = chosen ? 'pill-green' : (r.match.status === 'ambiguous' ? 'pill-amber' : 'pill-red');
                  const badgeTxt = chosen ? '✅ 已配對' : (r.match.status === 'ambiguous' ? '⚠️ 需指定' : '❌ 失敗');
                  const candSet = new Set(r.match.candidates || []);
                  const prioritizedOpts = [
                    ...allRowOptions.filter((o) => candSet.has(o.key)),
                    ...allRowOptions.filter((o) => !candSet.has(o.key))
                  ];
                  return `
                    <tr>
                      <td style="text-align:center;">
                        <input type="checkbox" data-br-chk="${i}" ${r.checked && chosen ? 'checked' : ''} ${chosen ? '' : 'disabled'} />
                      </td>
                      <td>
                        <img src="${r.cropDataUrl}" alt="crop" style="width:70px;height:44px;object-fit:cover;border-radius:4px;border:1px solid var(--border);" />
                      </td>
                      <td>
                        <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
                          <span class="pill ${badgeCls}" style="font-size:0.68rem;">${badgeTxt}</span>
                          <strong style="font-size:0.74rem;">${escapeHtml(r.fileName)}</strong>
                        </div>
                        <div style="color:var(--text-secondary);margin-top:2px;">${escapeHtml(r.match.reason || r.error || '')}</div>
                        ${r.parsed?.rawText ? `<div style="color:var(--text-muted);font-size:0.7rem;">讀出：${escapeHtml(r.parsed.rawText.replace(/\s+/g, ' ').slice(0, 70))}</div>` : ''}
                      </td>
                      <td>
                        <select class="select" data-br-sel="${i}" style="font-size:0.74rem;padding:2px 6px;min-height:28px;width:100%;">
                          <option value="">-- 請選擇樓層與區域 --</option>
                          ${prioritizedOpts.map((o) => `<option value="${escapeHtml(o.key)}" ${chosen === o.key ? 'selected' : ''}>${candSet.has(o.key) ? '★ ' : ''}${escapeHtml(o.label)}</option>`).join('')}
                        </select>
                      </td>
                      <td class="mono" style="font-size:0.7rem;white-space:nowrap;">
                        ${r.ocrSource === 'free_ocr' ? '免費 OCR<br>NT$ 0' : `${r.ocrSource === 'gemini_fallback' ? '補辨識<br>' : ''}${r.inputTokens || 0}/${r.outputTokens || 0}<br>NT$ ${(r.twd || 0).toFixed(4)}`}
                      </td>
                    </tr>
                  `;
                }).join('') : `<tr><td colspan="5" style="text-align:center;padding:18px;color:#065f46;font-weight:700;">🎉 本批所有照片皆已成功配對（已自動隱藏，請直接點下方「確認匯入已配對照片」）！</td></tr>`}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>
    `;

    // Re-bind controls inside modal
    const doVerifyOp = () => {
      operator = document.getElementById('batch-op-input')?.value.trim() || '';
      saveBatchOperator(operator);
      renderModalBody();
    };
    document.getElementById('btn-batch-verify-op')?.addEventListener('click', doVerifyOp);
    document.getElementById('batch-op-input')?.addEventListener('change', doVerifyOp);
    document.getElementById('batch-op-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); doVerifyOp(); }
    });
    document.getElementById('batch-model-sel')?.addEventListener('change', (e) => {
      modelId = e.target.value;
    });
    document.getElementById('batch-file-input')?.addEventListener('change', async (e) => {
      const maxBatch = batchMode === 'free_ocr' ? 30 : MAX_BATCH_PHOTOS;
      const files = Array.from(e.target.files || []).slice(0, maxBatch);
      if (!files.length) return;
      if ((e.target.files || []).length > maxBatch) {
        toast(`單次最多處理 ${maxBatch} 張，已自動取前 ${maxBatch} 張`, 'warning');
      }
      running = true;
      results = [];
      showOnlyRemaining = true;
      renderModalBody();
      const prog = document.getElementById('batch-progress-bar');

      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        if (prog) {
          prog.textContent = batchMode === 'free_ocr'
            ? `⏳ [免費本機 OCR] 正在辨識第 ${i + 1} / ${files.length} 張：${f.name}（首次需載入繁中字庫）...`
            : `⏳ [Gemini API] 正在辨識第 ${i + 1} / ${files.length} 張：${f.name}...`;
        }
        let fullBase64 = '';
        let crop = null;
        try {
          const prep = await prepareBatchPhoto(f);
          fullBase64 = prep.fullBase64;
          crop = prep.crop;
        } catch (prepErr) {
          results.push({
            fileName: f.name,
            fullBase64: '',
            cropDataUrl: '',
            parsed: null,
            match: { status: 'failed', reason: `圖片壓縮失敗：${prepErr.message || '無法讀取'}`, candidates: [] },
            selectedKey: '',
            checked: false,
            inputTokens: 0,
            outputTokens: 0,
            twd: 0,
            error: prepErr.message || '圖片壓縮失敗'
          });
          continue;
        }
        let ocr = null;
        let ocrSource = batchMode === 'free_ocr' ? 'free_ocr' : 'gemini_api';
        let match = null;
        let lastErr = '';
        if (batchMode === 'free_ocr') {
          try {
            ocr = await recognizeWatermarkLocallyFree(crop, { floors: floorList, areas: areaList });
            match = matchBoardRow(ocr.parsed, allRows);
          } catch (freeErr) {
            lastErr = freeErr?.message || '免費 OCR 失敗';
            match = { status: 'failed', reason: lastErr, candidates: [] };
          }
          // 若免費本機 OCR 失敗或未能精準配對 → 自動啟動後端 Gemini 補辨識
          if (!match || match.status !== 'matched') {
            if (prog) {
              prog.textContent = `⚡ [自動轉 Gemini 補辨識] 第 ${i + 1} / ${files.length} 張：${f.name}...`;
            }
            try {
              const gOcr = await recognizeWatermarkViaGasProxy(crop, {
                operator,
                modelId,
                floors: floorList,
                areas: areaList
              });
              ocr = gOcr;
              ocrSource = 'gemini_fallback';
              match = matchBoardRow(gOcr.parsed, allRows);
              lastErr = '';
            } catch (gErr) {
              lastErr = gErr?.message || lastErr || '自動轉 Gemini 補辨識失敗';
            }
          }
        } else {
          try {
            ocr = await recognizeWatermarkViaGasProxy(crop, {
              operator,
              modelId,
              floors: floorList,
              areas: areaList
            });
            match = matchBoardRow(ocr.parsed, allRows);
          } catch (gErr) {
            lastErr = gErr?.message || 'Gemini 辨識失敗';
            match = { status: 'failed', reason: lastErr, candidates: [] };
          }
        }

        if (ocr && match) {
          results.push({
            fileName: f.name,
            fullBase64,
            cropDataUrl: crop.dataUrl,
            parsed: ocr.parsed,
            match,
            ocrSource,
            selectedKey: match.status === 'matched' ? match.rowKey : '',
            checked: match.status === 'matched',
            inputTokens: ocr.inputTokens || 0,
            outputTokens: ocr.outputTokens || 0,
            twd: ocr.twd || 0,
            error: match.status === 'matched' ? '' : (lastErr || match.reason || '')
          });
        } else {
          results.push({
            fileName: f.name,
            fullBase64,
            cropDataUrl: crop.dataUrl,
            parsed: null,
            ocrSource,
            match: { status: 'failed', reason: lastErr || '辨識失敗（可轉方案 2 Gemini 任務或下拉手動選）', candidates: [] },
            selectedKey: '',
            checked: false,
            inputTokens: 0,
            outputTokens: 0,
            twd: 0,
            error: lastErr || '辨識失敗'
          });
        }
      }
      running = false;
      renderModalBody();
      const okCnt = results.filter((r) => r.match.status === 'matched').length;
      const gFallbackCnt = results.filter((r) => r.ocrSource === 'gemini_fallback').length;
      const failCnt = results.length - okCnt;
      const totCost = results.reduce((a, r) => a + (r.twd || 0), 0);
      toast(
        batchMode === 'free_ocr'
          ? `✅ 辨識完成：配對 ${okCnt} 張（免費 OCR＋Gemini 補辨識 ${gFallbackCnt} 張）｜剩餘待確認 ${failCnt} 張｜費用 NT$ ${totCost.toFixed(4)}`
          : `辨識完成：成功配對 ${okCnt} 張｜需確認／失敗 ${failCnt} 張｜費用 NT$ ${totCost.toFixed(4)}`,
        okCnt ? 'success' : 'warning',
        5200
      );
    });

    document.getElementById('btn-batch-toggle-rem')?.addEventListener('click', () => {
      showOnlyRemaining = !showOnlyRemaining;
      renderModalBody();
    });

    document.getElementById('btn-batch-gemini-task')?.addEventListener('click', () => {
      const rem = results.filter((r) => !r.selectedKey && r.match.status !== 'matched');
      const prompt = buildGeminiWebTaskPrompt(rem, floorList, areaList);
      navigator.clipboard?.writeText(prompt).then(() => {
        toast(`✅ 已複製 ${rem.length} 張待辨識照片的「方案 2：Gemini 訂閱任務」提示詞！請貼至 Gemini 網頁版處理`, 'success', 4500);
      }).catch(() => toast('複製失敗，請重試', 'warning'));
    });

    host.querySelectorAll('[data-br-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const i = Number(chk.dataset.brChk);
        if (results[i]) results[i].checked = chk.checked;
        const btnImp = document.getElementById('btn-batch-import-go');
        if (btnImp) {
          const cnt = results.filter((r) => r.checked && (r.selectedKey || r.match.rowKey)).length;
          btnImp.textContent = `✅ 確認匯入已配對照片 (${cnt} 張)`;
          btnImp.disabled = cnt === 0 || importing;
        }
      });
    });

    host.querySelectorAll('[data-br-sel]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const i = Number(sel.dataset.brSel);
        if (results[i]) {
          results[i].selectedKey = sel.value;
          results[i].checked = Boolean(sel.value);
          renderModalBody();
        }
      });
    });

    document.getElementById('btn-batch-copy-fail')?.addEventListener('click', () => {
      const bad = results.filter((r) => !r.selectedKey && r.match.status !== 'matched');
      const lines = [
        `【YKE 照片牆 AI 批次辨識 — 需人工確認/失敗清單】`,
        `上傳同仁：${operator || '未填'}｜時間：${nowTimestamp()}`,
        ...bad.map((r, idx) => `${idx + 1}. ${r.fileName}：${r.match.reason || r.error || '辨識失敗'}`)
      ];
      navigator.clipboard?.writeText(lines.join('\n')).then(() => {
        toast('已複製未成功清單，可直接貼給同仁補拍或確認', 'success');
      }).catch(() => toast('複製失敗，請手動選取清單文字', 'warning'));
    });

    const btnImp = document.getElementById('btn-batch-import-go');
    if (btnImp) {
      btnImp.textContent = `✅ 確認匯入已配對照片 (${importTargets.length} 張)`;
      btnImp.disabled = importTargets.length === 0 || importing;
    }
  };

  openModal({
    title: '📷 照片牆 AI 批次上傳與自動歸檔（最多 20 張）',
    maxWidth: '940px',
    bodyHtml: `<div id="batch-ai-body"></div>`,
    footerHtml: `
      <button type="button" class="btn btn-success" id="btn-batch-import-go" disabled>✅ 確認匯入已配對照片 (0 張)</button>
      <button type="button" class="btn" id="btn-batch-close">關閉</button>
    `,
    onMount: () => {
      renderModalBody();
      document.getElementById('btn-batch-close')?.addEventListener('click', closeModal);
      document.getElementById('btn-batch-import-go')?.addEventListener('click', async () => {
        const targets = results.filter((r) => r.checked && (r.selectedKey || r.match.rowKey) && r.fullBase64);
        if (!targets.length) return;
        importing = true;
        renderModalBody();

        const progEl = document.getElementById('batch-progress-bar');
        const nowStr = nowTimestamp();
        let uploadedOk = 0;
        const failedUploads = [];
        const queuedOffline = [];

        for (let idx = 0; idx < targets.length; idx += 1) {
          const t = targets[idx];
          const key = t.selectedKey || t.match.rowKey;
          const [fl, ar] = key.split('|');
          const curState = getState();
          const bRow = (curState.boardRows || []).find((r) => r['樓層'] === fl && r['區域'] === ar);
          const mRow = !bRow ? (curState.basementRows || []).find((b) => b['樓層'] === fl && b['區域'] === ar) : null;
          const row = bRow || mRow;
          if (!row) {
            failedUploads.push({ fileName: t.fileName, target: `${fl} ${ar}`, reason: '看板查無此樓層與區域列' });
            continue;
          }

          if (progEl) {
            progEl.textContent = `☁️ 正在上傳雲端第 ${idx + 1} / ${targets.length} 張：${fl} ${ar}（${t.fileName}）...`;
          }

          const isBasement = Boolean(!bRow && mRow);
          // 必須使用扁平頂層欄位以符合 Code.gs 的 handleUpdateBoardCell_ / handleUpdateBasementCell_
          const reqBody = {
            action: isBasement ? 'updateBasementCell' : 'updateBoardCell',
            actorName: operator || 'YKE同仁',
            樓層: fl,
            分區: row['分區'] || '',
            區域: ar,
            目前現況: row['目前現況'] || '',
            備註: row['備註'] || row['最新備註'] || `批次上傳(${operator || 'YKE同仁'})`,
            更新者: operator || 'YKE同仁',
            照片連結: row['照片連結'] || '',
            photoBase64: t.fullBase64
          };

          // 最多嘗試 2 次（網路瞬斷自動重試 1 次），嚴格確認 res.ok === true
          let res = null;
          for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
              res = await postToGas(reqBody, { queueOnFailure: false });
              if (res && res.ok) break;
            } catch (err) {
              res = { ok: false, error: err?.message || '網路請求失敗' };
            }
            if (attempt < 2) {
              await new Promise((resolve) => setTimeout(resolve, 450));
            }
          }

          if (res && res.ok) {
            uploadedOk += 1;
            const savedPhotoUrl = res.photoUrl || row['照片連結'] || '';
            const latestSt = getState();
            // 僅將輕量的 Drive URL 寫入 localStorage，避免 30 張 base64 塞爆 5MB 上限吃掉照片
            saveState({
              ...latestSt,
              boardRows: !isBasement
                ? latestSt.boardRows.map((b) => (b['樓層'] === fl && b['區域'] === ar) ? { ...b, '照片連結': savedPhotoUrl, '更新時間': res.updatedAt || nowStr } : b)
                : latestSt.boardRows,
              basementRows: isBasement
                ? latestSt.basementRows.map((b) => (b['樓層'] === fl && b['區域'] === ar) ? { ...b, '照片連結': savedPhotoUrl, '更新時間': res.updatedAt || nowStr } : b)
                : latestSt.basementRows
            });
          } else {
            const errMsg = res?.error || '雲端未確認寫入成功';
            failedUploads.push({ fileName: t.fileName, target: `${fl} ${ar}`, reason: errMsg });
            // 不再直接灌入 huge base64 導致 localStorage 爆掉，僅記錄失敗供使用者重傳
            queuedOffline.push(`${fl} ${ar} (${t.fileName})`);
          }
        }

        // Record AI usage cost (NO API KEY included!)
        const sumIn = results.reduce((a, r) => a + (r.inputTokens || 0), 0);
        const sumOut = results.reduce((a, r) => a + (r.outputTokens || 0), 0);
        const sumTwd = results.reduce((a, r) => a + (r.twd || 0), 0);
        const usageRec = buildUsageLogRecord({
          operator,
          modelId,
          totalPhotos: results.length,
          matchedCount: uploadedOk,
          failedCount: results.length - uploadedOk,
          inputTokens: sumIn,
          outputTokens: sumOut,
          twd: sumTwd
        });
        const latestState = getState();
        saveState({
          ...latestState,
          aiUsageLogs: [usageRec, ...(latestState.aiUsageLogs || [])].slice(0, 200)
        });
        postToGas({ action: 'saveRecord', sheetName: 'AI辨識費用紀錄', record: usageRec }, { queueOnFailure: true });

        importing = false;
        if (failedUploads.length === 0) {
          closeModal();
          renderBoard(container, getState());
          toast(`✅ 已確認成功上傳雲端 ${uploadedOk} / ${targets.length} 張照片！${sumTwd > 0 ? `（費用 NT$ ${sumTwd.toFixed(4)}）` : '（免費 OCR NT$ 0）'}`, 'success', 5500);
        } else {
          // 保留視窗並明確列出失敗照片，絕不虛報「全部成功」
          renderBoard(container, getState());
          const host = document.getElementById('batch-ai-body');
          const failLines = failedUploads.map((f, i) => `${i + 1}. ${escapeHtml(f.target)} — ${escapeHtml(f.fileName)}：${escapeHtml(f.reason)}`).join('<br>');
          if (host) {
            host.innerHTML = `
              <div style="padding:12px 14px;border-radius:10px;background:#fef2f2;border:1.5px solid #fca5a5;color:#991b1b;font-size:0.84rem;line-height:1.6;">
                <div style="font-weight:800;font-size:0.95rem;margin-bottom:6px;">
                  ⚠️ 部分照片未上傳成功：雲端確認成功 <strong>${uploadedOk}</strong> 張 ／ 失敗 <strong>${failedUploads.length}</strong> 張（共 ${targets.length} 張）
                </div>
                <div style="margin-bottom:8px;">以下照片尚未寫入雲端 Drive／試算表，請確認網路後單獨重傳：</div>
                <div style="max-height:240px;overflow-y:auto;background:#fff;padding:8px 10px;border-radius:6px;border:1px solid #fecaca;font-size:0.78rem;">
                  ${failLines}
                </div>
                <button type="button" class="btn btn-sm btn-danger" id="btn-copy-upload-fails" style="margin-top:10px;">📋 複製失敗清單</button>
              </div>
            `;
            document.getElementById('btn-copy-upload-fails')?.addEventListener('click', () => {
              const txt = `【YKE 照片批次上傳失敗清單】成功 ${uploadedOk}/${targets.length}\n` + failedUploads.map((f, i) => `${i + 1}. ${f.target} - ${f.fileName}: ${f.reason}`).join('\n');
              navigator.clipboard?.writeText(txt).then(() => toast('已複製失敗清單', 'success')).catch(() => {});
            });
          }
          const btnImp = document.getElementById('btn-batch-import-go');
          if (btnImp) {
            btnImp.textContent = `已上傳 ${uploadedOk}/${targets.length} 張`;
            btnImp.disabled = true;
          }
          toast(`⚠️ 實際成功 ${uploadedOk} 張，失敗 ${failedUploads.length} 張（已列出清單，不會漏報）`, 'warning', 6000);
        }
      });
    }
  });
}
