import {
  BOARD_FLOORS, BOARD_COLUMNS, BOARD_STATUS_OPTIONS,
  getStatusLightDetail, getLightBadgeClass, getBoardStepIndex
} from '../config.js';
import { escapeHtml, exportWorkbook, todayIso } from '../utils.js';

const ui = {
  floor: 'ALL',
  area: 'ALL',
  light: 'ALL',
  search: '',
  cols: {
    s1: true,
    s2: true,
    s3: true,
    s5: true,
    s6: true,
    step: true,
    note: false
  }
};

const TRADE_DEFS = [
  { key: 's1', label: '單面板', field: '達欣單面板', minDoneIdx: 2, startIdx: 0, endIdx: 3 },
  { key: 's2', label: '機電配管', field: '洋基機電配管', minDoneIdx: 6, startIdx: 4, endIdx: 7 },
  { key: 's3', label: '雙面板', field: '達欣雙面板', minDoneIdx: 10, startIdx: 8, endIdx: 11 },
  { key: 's5', label: '批土', field: '達欣批土', minDoneIdx: 14, startIdx: 12, endIdx: 15 },
  { key: 's6', label: '移交匯僑', field: '移交匯僑時間', minDoneIdx: 16, startIdx: 16, endIdx: 16 }
];

function getTradeStageState(row, stepIdx, trade) {
  const sched = String(row[trade.field] || '').trim();
  if (stepIdx >= trade.minDoneIdx || sched === '完成') {
    return { code: 'done', label: '✓ 完成', bg: '#dcfce7', fg: '#166534' };
  }
  if (stepIdx >= trade.startIdx && stepIdx <= trade.endIdx) {
    const sub = stepIdx - trade.startIdx;
    if (sub === 3) return { code: 'check', label: '🔍 查驗', bg: '#fef3c7', fg: '#92400e' };
    if (sub === 1) return { code: 'doing', label: '▶ 進行中', bg: '#fef3c7', fg: '#92400e' };
    return { code: 'todo', label: '○ 未完成', bg: '#f1f5f9', fg: '#475569' };
  }
  return { code: 'wait', label: '· 待進場', bg: '#f8fafc', fg: '#94a3b8' };
}

function renderStepIndicatorBar(stepIdx) {
  const stages = [
    { short: '單', doneAt: 2, activeFrom: 0 },
    { short: '配', doneAt: 6, activeFrom: 4 },
    { short: '雙', doneAt: 10, activeFrom: 8 },
    { short: '漆', doneAt: 14, activeFrom: 12 },
    { short: '完', doneAt: 16, activeFrom: 16 }
  ];
  const pct = Math.max(0, Math.round(((stepIdx + 1) / BOARD_STATUS_OPTIONS.length) * 100));
  return `
    <div style="display:flex;flex-direction:column;gap:3px;min-width:128px;">
      <div style="display:flex;gap:2px;align-items:center;">
        ${stages.map((st) => {
          const isDone = stepIdx >= st.doneAt;
          const isActive = !isDone && stepIdx >= st.activeFrom;
          const bg = isDone ? '#16a34a' : (isActive ? '#f59e0b' : '#e2e8f0');
          const fg = (isDone || isActive) ? '#fff' : '#64748b';
          return `<span style="flex:1;text-align:center;font-size:0.65rem;font-weight:800;padding:1px 0;border-radius:3px;background:${bg};color:${fg};">${st.short}</span>`;
        }).join('')}
      </div>
      <div style="display:flex;justify-content:space-between;font-size:0.68rem;color:var(--text-muted);" class="mono">
        <span>步驟 ${Math.max(0, stepIdx + 1)}/${BOARD_STATUS_OPTIONS.length}</span>
        <span>${pct}%</span>
      </div>
    </div>
  `;
}

export function renderFloorStepMatrixTab(hostEl, state, onEditRow) {
  if (!hostEl) return;
  const allRows = state.boardRows || [];

  // Summary across all rows (or floor/area filtered before light)
  const preLight = allRows.filter((r) => {
    if (ui.floor !== 'ALL' && r['樓層'] !== ui.floor) return false;
    if (ui.area !== 'ALL' && r['區域'] !== ui.area) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      const hay = `${r['樓層']} ${r['分區']} ${r['區域']} ${r['目前現況']} ${r['達欣單面板'] || ''} ${r['洋基機電配管'] || ''} ${r['達欣雙面板'] || ''} ${r['達欣批土'] || ''} ${r['移交匯僑時間'] || ''} ${r['備註'] || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const lightCounts = { red: 0, amber: 0, green: 0, gray: 0 };
  const tradeDoneCounts = { s1: 0, s2: 0, s3: 0, s5: 0, s6: 0 };
  let totalStepPct = 0;

  preLight.forEach((r) => {
    const d = getStatusLightDetail(r['目前現況'], r);
    lightCounts[d.light] += 1;
    const sIdx = getBoardStepIndex(r['目前現況']);
    totalStepPct += Math.max(0, ((sIdx + 1) / BOARD_STATUS_OPTIONS.length) * 100);
    TRADE_DEFS.forEach((t) => {
      if (getTradeStageState(r, sIdx, t).code === 'done') tradeDoneCounts[t.key] += 1;
    });
  });

  const avgPct = preLight.length ? (totalStepPct / preLight.length) : 0;
  const shownRows = preLight.filter((r) => ui.light === 'ALL' || getStatusLightDetail(r['目前現況'], r).light === ui.light);

  // Sort by BOARD_FLOORS order (27F -> 1F) and BOARD_COLUMNS order
  const floorOrderMap = new Map(BOARD_FLOORS.map((f, i) => [f, i]));
  const areaOrderMap = new Map(BOARD_COLUMNS.map((c, i) => [c.area, i]));
  const sortedRows = [...shownRows].sort((a, b) => {
    const fa = floorOrderMap.get(a['樓層']) ?? 999;
    const fb = floorOrderMap.get(b['樓層']) ?? 999;
    if (fa !== fb) return fa - fb;
    return (areaOrderMap.get(a['區域']) ?? 99) - (areaOrderMap.get(b['區域']) ?? 99);
  });

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 767;
  const stickyStyle = isMobile
    ? 'margin-bottom:10px;border-top:3px solid var(--brand-ark);'
    : 'position:sticky;top:8px;z-index:6;margin-bottom:10px;border-top:3px solid var(--brand-ark);box-shadow:0 6px 18px rgba(15,23,42,0.10);';

  const activeTrades = TRADE_DEFS.filter((t) => ui.cols[t.key]);
  const areasList = BOARD_COLUMNS.map((c) => c.area);

  // Track floor grouping for clean visual dividers
  let lastFloor = '';

  hostEl.innerHTML = `
    <div class="card" id="fsm-sticky-summary" style="${stickyStyle}">
      <div class="card-body" style="padding:10px 14px;display:flex;flex-direction:column;gap:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <strong style="font-size:0.92rem;color:var(--brand-navy);">🪜 樓層步驟進度指標</strong>
            <span class="pill pill-dark mono">總進度 ${avgPct.toFixed(1)}% (${preLight.length} 區)</span>
            <div style="width:110px;height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden;">
              <div style="width:${Math.min(100, avgPct).toFixed(1)}%;height:100%;background:linear-gradient(90deg,#0f766e,#16a34a);"></div>
            </div>
          </div>
          <div class="chips-row">
            <button type="button" class="pill pill-red" data-fsm-light="red" style="cursor:pointer;${ui.light === 'red' ? 'outline:2px solid var(--status-red);' : ''}">🔴 ${lightCounts.red}</button>
            <button type="button" class="pill pill-amber" data-fsm-light="amber" style="cursor:pointer;${ui.light === 'amber' ? 'outline:2px solid var(--status-amber);' : ''}">🟡 ${lightCounts.amber}</button>
            <button type="button" class="pill pill-green" data-fsm-light="green" style="cursor:pointer;${ui.light === 'green' ? 'outline:2px solid var(--status-green);' : ''}">🟢 ${lightCounts.green}</button>
            <button type="button" class="pill pill-gray" data-fsm-light="gray" style="cursor:pointer;${ui.light === 'gray' ? 'outline:2px solid var(--text-muted);' : ''}">⚪ ${lightCounts.gray}</button>
          </div>
        </div>
        <div class="chips-row scroll-strip" style="font-size:0.74rem;gap:6px;">
          ${TRADE_DEFS.map((t) => `
            <span class="pill pill-gray mono" style="background:#f8fafc;">${escapeHtml(t.label)}達標：<strong>${tradeDoneCounts[t.key]}/${preLight.length}</strong></span>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:10px;">
      <div class="card-body" style="padding:10px 14px;display:flex;flex-direction:column;gap:8px;">
        <div class="filter-row" style="gap:8px;">
          <select id="fsm-flt-floor" class="select" style="min-width:120px;">
            <option value="ALL">全部樓層 (27層)</option>
            ${BOARD_FLOORS.map((fl) => `<option value="${escapeHtml(fl)}" ${ui.floor === fl ? 'selected' : ''}>${escapeHtml(fl)}</option>`).join('')}
          </select>
          <select id="fsm-flt-area" class="select" style="min-width:130px;">
            <option value="ALL">全部小區域 (6區)</option>
            ${areasList.map((ar) => `<option value="${escapeHtml(ar)}" ${ui.area === ar ? 'selected' : ''}>${escapeHtml(ar)}</option>`).join('')}
          </select>
          <input id="fsm-search" class="input" style="min-width:170px;flex:1;" placeholder="搜尋樓層、區域、日期、備註..." value="${escapeHtml(ui.search)}" />
          <button type="button" class="btn btn-sm btn-primary" id="btn-fsm-export">📊 匯出精美排班步驟表 (.xlsx)</button>
        </div>

        <div class="chips-row" style="font-size:0.78rem;gap:10px;">
          <span style="font-weight:700;color:var(--text-secondary);">指定顯示／匯出項目：</span>
          ${TRADE_DEFS.map((t) => `
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" data-fsm-col="${t.key}" ${ui.cols[t.key] ? 'checked' : ''} /> ${escapeHtml(t.label)}
            </label>
          `).join('')}
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-fsm-col="step" ${ui.cols.step ? 'checked' : ''} /> 步驟指標
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-fsm-col="note" ${ui.cols.note ? 'checked' : ''} /> 備註
          </label>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="table-scroll-wrap" style="max-height:600px;border:none;">
        <table class="data-table" style="font-size:0.76rem;">
          <thead style="position:sticky;top:0;z-index:3;background:#0f172a;color:#fff;">
            <tr>
              <th style="position:sticky;left:0;z-index:4;background:#0f172a;color:#fff;min-width:56px;">樓層</th>
              <th style="position:sticky;left:56px;z-index:4;background:#1e293b;color:#fff;min-width:110px;">小區域</th>
              ${activeTrades.map((t) => `<th style="text-align:center;min-width:104px;background:#1e293b;color:#fff;">${escapeHtml(t.label)}</th>`).join('')}
              ${ui.cols.step ? '<th style="min-width:185px;background:#0f172a;color:#fff;">目前狀態 &amp; 步驟指標</th>' : ''}
              ${ui.cols.note ? '<th style="min-width:160px;background:#1e293b;color:#fff;">備註</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${sortedRows.length ? sortedRows.map((r) => {
              const isNewFloor = r['樓層'] !== lastFloor;
              lastFloor = r['樓層'];
              const stepIdx = getBoardStepIndex(r['目前現況']);
              const detail = getStatusLightDetail(r['目前現況'], r);
              const borderTop = isNewFloor ? 'border-top:2px solid #94a3b8;' : '';
              return `
                <tr data-fsm-row="${escapeHtml(`${r['樓層']}|${r['分區']}|${r['區域']}`)}" style="cursor:pointer;${borderTop}">
                  <td class="mono" style="position:sticky;left:0;z-index:2;background:#f1f5f9;font-weight:800;${borderTop}">${isNewFloor ? escapeHtml(r['樓層']) : ''}</td>
                  <td style="position:sticky;left:56px;z-index:2;background:#fff;font-weight:700;${borderTop}">
                    <span style="font-size:0.7rem;color:var(--text-muted);">${escapeHtml(r['分區'])}·</span>${escapeHtml(r['區域'])}
                  </td>
                  ${activeTrades.map((t) => {
                    const st = getTradeStageState(r, stepIdx, t);
                    const dt = r[t.field] || '—';
                    return `
                      <td style="text-align:center;background:${st.bg};color:${st.fg};padding:5px 4px;${borderTop}">
                        <div class="mono" style="font-weight:700;font-size:0.72rem;">${escapeHtml(dt)}</div>
                        <div style="font-size:0.68rem;font-weight:800;">${st.label}</div>
                      </td>
                    `;
                  }).join('')}
                  ${ui.cols.step ? `
                    <td style="${borderTop}">
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        ${renderStepIndicatorBar(stepIdx)}
                        <span class="pill ${getLightBadgeClass(detail.light)}" style="font-size:0.7rem;padding:2px 7px;" title="${escapeHtml(detail.reason)}">${escapeHtml(r['目前現況'] || '未設定')}</span>
                      </div>
                    </td>
                  ` : ''}
                  ${ui.cols.note ? `<td style="font-size:0.72rem;color:var(--text-secondary);${borderTop}">${escapeHtml(r['備註'] || '—')}</td>` : ''}
                </tr>
              `;
            }).join('') : `<tr><td colspan="${2 + activeTrades.length + (ui.cols.step ? 1 : 0) + (ui.cols.note ? 1 : 0)}" style="text-align:center;padding:28px;color:var(--text-muted);">無符合篩選條件的樓層小區域</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;

  hostEl.querySelectorAll('[data-fsm-light]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.light = ui.light === btn.dataset.fsmLight ? 'ALL' : btn.dataset.fsmLight;
      renderFloorStepMatrixTab(hostEl, state, onEditRow);
    });
  });

  document.getElementById('fsm-flt-floor')?.addEventListener('change', (e) => {
    ui.floor = e.target.value;
    renderFloorStepMatrixTab(hostEl, state, onEditRow);
  });
  document.getElementById('fsm-flt-area')?.addEventListener('change', (e) => {
    ui.area = e.target.value;
    renderFloorStepMatrixTab(hostEl, state, onEditRow);
  });
  document.getElementById('fsm-search')?.addEventListener('input', (e) => {
    ui.search = e.target.value.trim();
    renderFloorStepMatrixTab(hostEl, state, onEditRow);
  });
  hostEl.querySelectorAll('[data-fsm-col]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      ui.cols[cb.dataset.fsmCol] = e.target.checked;
      renderFloorStepMatrixTab(hostEl, state, onEditRow);
    });
  });

  hostEl.querySelectorAll('[data-fsm-row]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const [fl, zn, ar] = tr.dataset.fsmRow.split('|');
      const row = (state.boardRows || []).find((r) => r['樓層'] === fl && r['分區'] === zn && r['區域'] === ar);
      if (row && onEditRow) onEditRow(row);
    });
  });

  document.getElementById('btn-fsm-export')?.addEventListener('click', () => {
    const header = ['樓層', '分區', '小區域'];
    activeTrades.forEach((t) => {
      header.push(`${t.label}_時間`, `${t.label}_狀態`);
    });
    if (ui.cols.step) header.push('目前現況', '步驟進度指標', '完成百分比', '紅黃綠燈', '燈號判斷說明');
    if (ui.cols.note) header.push('備註', '更新時間', '更新者');

    const dataRows = sortedRows.map((r) => {
      const stepIdx = getBoardStepIndex(r['目前現況']);
      const pct = Math.max(0, Math.round(((stepIdx + 1) / BOARD_STATUS_OPTIONS.length) * 100));
      const detail = getStatusLightDetail(r['目前現況'], r);
      const lightLabel = detail.light === 'red' ? '🔴 紅燈' : (detail.light === 'amber' ? '🟡 黃燈' : (detail.light === 'green' ? '🟢 綠燈' : '⚪ 灰燈'));
      const out = [r['樓層'], r['分區'], r['區域']];
      activeTrades.forEach((t) => {
        const st = getTradeStageState(r, stepIdx, t);
        out.push(r[t.field] || '', st.label);
      });
      if (ui.cols.step) {
        out.push(r['目前現況'] || '未設定', `${Math.max(0, stepIdx + 1)}/${BOARD_STATUS_OPTIONS.length}`, `${pct}%`, lightLabel, detail.reason);
      }
      if (ui.cols.note) {
        out.push(r['備註'] || '', r['更新時間'] || '', r['更新者'] || '');
      }
      return out;
    });

    const summaryRows = [
      ['YKE 工程助理 — 樓層步驟進度排班統計摘要', `匯出日期：${todayIso()}`],
      ['篩選樓層', ui.floor, '篩選小區域', ui.area, '總平均進度', `${avgPct.toFixed(1)}%`],
      [],
      ['工項名稱', '已達標區域數', '總區域數', '達標率'],
      ...TRADE_DEFS.map((t) => [
        t.label,
        tradeDoneCounts[t.key],
        preLight.length,
        preLight.length ? `${((tradeDoneCounts[t.key] / preLight.length) * 100).toFixed(1)}%` : '0%'
      ]),
      [],
      ['紅黃綠燈統計', '數量'],
      ['🔴 紅燈 (逾期/異常)', lightCounts.red],
      ['🟡 黃燈 (進行中/查驗)', lightCounts.amber],
      ['🟢 綠燈 (已完成)', lightCounts.green],
      ['⚪ 灰燈 (未到期/待進場)', lightCounts.gray]
    ];

    exportWorkbook(
      [
        { name: '樓層步驟進度總表', rows: [header, ...dataRows] },
        { name: '各工項統計摘要', rows: summaryRows }
      ],
      `YKE_台北富邦_樓層步驟排班進度表_${todayIso()}.xlsx`
    );
  });
}
